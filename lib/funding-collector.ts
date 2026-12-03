/**
 * @fileoverview Collects funding pages while preserving quota and complete snapshots.
 * Emits correlated diagnostics through logger; funding-storage owns atomic persistence.
 */
import { randomUUID } from "node:crypto";
import { logger } from "./logger";
import { fundingErrorDetails } from "./funding-diagnostics";
import { createFundingStorage } from "./funding-storage";
import { DAILY_CALL_LIMIT, fundingCompanyInWindow, fundingStateForDay, fundingWindow,
  nextFundingDay, parseFundingPage, type FundingCompany, type FundingSnapshot } from "./funding";

type Store = ReturnType<typeof createFundingStorage>;
type Options = { store?: Store; fetch?: typeof fetch; now?: () => Date; apiKey?: string; refreshId?: string };
export type FundingCollectionResult = { status: "complete" | "partial" | "failed" | "already_collected" |
  "busy" | "cooldown" | "budget_exhausted"; snapshot?: FundingSnapshot };

function retryAfter(response: Response, now: Date): string {
  const header = response.headers.get("Retry-After");
  const reset = Number(response.headers.get("X-RateLimit-Reset"));
  const until = header ? (/^\d+$/.test(header) ? now.getTime() + Number(header) * 1000 : Date.parse(header)) : NaN;
  return new Date(Math.max(now.getTime() + 60_000,
    Number.isFinite(until) ? until : reset > 0 ? reset * 1000 : Date.parse(nextFundingDay(now)))).toISOString();
}

// Orchestration owns the refresh boundary; storage supplies locking and atomic files.
// Retries require a later invocation, never a sleeping loop or background timer.
export async function collectFunding(options: Options = {}): Promise<FundingCollectionResult> {
  // 1. Acquire the collection lock and check saved progress, cooldown, and budget.
  // 2. Fetch and filter pages, persisting each attempted call before sending it.
  // 3. Save coverage and collected companies, then release the lock on every exit.
  const refreshId = options.refreshId ?? randomUUID();
  const begin = Date.now();
  let stage = "create_storage";
  let release: (() => void) | null = null;
  const finish = (result: FundingCollectionResult) => {
    logger.info("funding.refresh_completed", { refreshId, durationMs: Date.now() - begin,
      status: result.status, companyCount: result.snapshot?.companies.length });
    return result;
  };
  logger.info("funding.refresh_started", { refreshId });
  try {
    const store = options.store ?? createFundingStorage();
    const request = options.fetch ?? fetch;
    const clock = options.now ?? (() => new Date());
    stage = "acquire_lock";
    release = store.acquireLock();
    if (!release) return finish({ status: "busy" });
    const started = clock();
    stage = "read_state";
    let state = fundingStateForDay(store.readState(), started);
    stage = "read_complete_snapshot";
    const existing = store.readCompleteSnapshot(state.budgetDate);
    if (existing) {
      stage = "save_snapshot";
      store.saveSnapshot(existing);
      logger.info("funding.snapshot_saved", { refreshId, coverage: existing.coverage, companyCount: existing.companies.length });
      return finish({ status: "already_collected", snapshot: existing });
    }
    if (state.nextAllowedAttemptAt && Date.parse(state.nextAllowedAttemptAt) > started.getTime()) {
      logger.info("funding.refresh_skipped", { refreshId, reason: "cooldown", nextAllowedAttemptAt: state.nextAllowedAttemptAt });
      return finish({ status: "cooldown" });
    }
    if (state.callsAttempted >= DAILY_CALL_LIMIT) return finish({ status: "budget_exhausted" });
    stage = "configuration";
    const apiKey = options.apiKey ?? process.env.RECENT_FUNDING_API_KEY;
    if (!apiKey) throw new Error("RecentFunding API key is not configured.");

    const window = fundingWindow(started);
    const companies = new Map<string, FundingCompany>();
    let offset = 0;
    let complete = false;
    let failed = false;
    let pages = 0;
    while (state.callsAttempted < DAILY_CALL_LIMIT) {
      state = { ...state, callsAttempted: state.callsAttempted + 1 };
      stage = "save_budget";
      store.saveState(state);
      const pageStarted = Date.now();
      logger.info("funding.page_started", { refreshId, offset, callsAttempted: state.callsAttempted });
      stage = "fetch";
      let networkFailure = false;
      let response: Response;
      try {
        response = await request(`https://recentfunding.com/api/v1/companies?sort=announced&limit=1000&offset=${offset}`, {
          headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json", "User-Agent": "who-has-money/0.1" },
          cache: "no-store", signal: AbortSignal.timeout(10_000),
        });
      } catch (error) {
        networkFailure = true;
        logger.warn("funding.page_failed", { refreshId, offset, failure: "network",
          durationMs: Date.now() - pageStarted, ...fundingErrorDetails(error) });
        // Preserve the existing transient-failure cooldown policy for transport failures.
        response = new Response(null, { status: 503 });
      }
      if (!response.ok) {
        if (!networkFailure) logger.warn("funding.page_failed", { refreshId, offset, failure: "http",
          status: response.status, durationMs: Date.now() - pageStarted });
        const transient = response.status >= 500;
        const failures = (state.transientFailures ?? 0) + (transient ? 1 : 0);
        state = { ...state, transientFailures: failures, nextAllowedAttemptAt:
          response.status === 429 ? retryAfter(response, clock()) : transient && failures === 1
            ? new Date(clock().getTime() + 15 * 60_000).toISOString() : nextFundingDay(clock()) };
        stage = "save_cooldown";
        store.saveState(state);
        logger.info("funding.cooldown_saved", { refreshId, nextAllowedAttemptAt: state.nextAllowedAttemptAt });
        failed = true;
        break;
      }
      let page;
      let parseStage = "decode";
      try {
        const body = await response.json();
        parseStage = "validate";
        page = parseFundingPage(body, offset);
      } catch (error) {
        logger.warn("funding.page_failed", { refreshId, offset, failure: parseStage,
          status: response.status, durationMs: Date.now() - pageStarted, ...fundingErrorDetails(error) });
        stage = "save_cooldown";
        const nextAllowedAttemptAt = nextFundingDay(clock());
        store.saveState({ ...state, nextAllowedAttemptAt });
        logger.info("funding.cooldown_saved", { refreshId, nextAllowedAttemptAt });
        failed = true;
        break;
      }
      pages++;
      for (const company of page.companies) {
        if (fundingCompanyInWindow(company, window) && !companies.has(company.slug)) companies.set(company.slug, company);
      }
      logger.info("funding.page_completed", { refreshId, offset, status: response.status,
        durationMs: Date.now() - pageStarted, receivedCount: page.companies.length,
        collectedCount: companies.size, nextOffset: page.next_offset });
      // The upstream announced sort places unknown dates last. Any older known date
      // proves the lower boundary was reached, even when that company is non-US.
      complete = page.next_offset === null || page.companies.some(company =>
        typeof company.announced_at === "string" && Date.parse(company.announced_at) < Date.parse(window.windowStart));
      if (complete) break;
      offset = page.next_offset!;
    }
    if (!pages) return finish({ status: failed ? "failed" : "partial" });
    const snapshot: FundingSnapshot = { fetchedAt: started.toISOString(), ...window,
      coverage: complete ? "complete" : "partial", companies: [...companies.values()] };
    stage = "save_snapshot";
    store.saveSnapshot(snapshot);
    logger.info("funding.snapshot_saved", { refreshId, coverage: snapshot.coverage, companyCount: snapshot.companies.length });
    return finish({ status: snapshot.coverage, snapshot });
  } catch (error) {
    logger.error("funding.refresh_failed", { refreshId, stage, durationMs: Date.now() - begin, ...fundingErrorDetails(error) });
    throw error;
  } finally {
    try { release?.(); }
    catch (error) {
      logger.error("funding.refresh_failed", { refreshId, stage: "release_lock", ...fundingErrorDetails(error) });
      throw error;
    }
  }
}
