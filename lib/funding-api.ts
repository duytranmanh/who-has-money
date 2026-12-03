/**
 * @fileoverview Serves saved funding data and explicit refresh requests.
 * Logs safe API boundary failures while the collector records page and persistence stages.
 */
import { randomUUID } from "node:crypto";
import { logger } from "./logger";
import { fundingErrorDetails } from "./funding-diagnostics";
import { collectFunding, type FundingCollectionResult } from "./funding-collector";
import { createFundingStorage } from "./funding-storage";

const headers = { "Cache-Control": "no-store" };
const messages: Record<FundingCollectionResult["status"], string> = {
  complete: "Funding data refreshed. Coverage complete.",
  partial: "Refresh incomplete. Keeping the previous complete snapshot.",
  failed: "Refresh failed. Keeping any previously saved data.",
  already_collected: "Today's funding data has already been collected.",
  busy: "A refresh is already running. Reload saved data shortly.",
  cooldown: "Refresh is paused. Try again after the saved cooldown.",
  budget_exhausted: "Today's refresh budget is exhausted. Try again tomorrow (UTC).",
};

function failure(message: string): Response {
  return Response.json({ error: message }, { status: 500, headers });
}

// Page loads only read local data; they never initiate collection or require an API key.
export function fundingRead(): Response {
  const requestId = randomUUID();
  try {
    const snapshot = createFundingStorage().readLatestSnapshot();
    logger.info("funding.read_completed", { requestId, companyCount: snapshot?.companies.length ?? 0,
      snapshotAvailable: snapshot !== null });
    return Response.json({ companies: snapshot?.companies ?? [], snapshot: snapshot ? {
      fetchedAt: snapshot.fetchedAt, windowStart: snapshot.windowStart,
      windowEnd: snapshot.windowEnd, coverage: snapshot.coverage,
    } : null }, { headers });
  } catch (error) {
    logger.error("funding.read_failed", { requestId, ...fundingErrorDetails(error) });
    return failure("Could not read saved funding data.");
  }
}

// Only explicit POST requests spend quota. Collector outcomes remain distinct from storage failures.
export async function fundingRefresh(): Promise<Response> {
  const refreshId = randomUUID();
  let stage = "collection";
  try {
    const result = await collectFunding({ refreshId });
    stage = "read_state";
    const state = createFundingStorage().readState();
    return Response.json({ status: result.status, message: messages[result.status],
      attemptCoverage: result.snapshot?.coverage ?? null,
      nextAllowedAttemptAt: state?.nextAllowedAttemptAt ?? null,
    }, { status: result.status === "failed" ? 502 : 200, headers });
  } catch (error) {
    logger.error("funding.api_failed", { refreshId, stage, ...fundingErrorDetails(error) });
    return failure("Could not refresh funding data. Check API key configuration and local storage.");
  }
}
