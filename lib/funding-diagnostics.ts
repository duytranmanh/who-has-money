/**
 * @fileoverview Selects safe failure metadata for funding collector and API logs.
 * Never includes error messages, request headers, URLs, or response bodies.
 */
import type { LogFields } from "./logger";

// Fetch wraps transport codes in cause; select identifiers without serializing either error.
export function fundingErrorDetails(error: unknown): LogFields {
  const row = error && typeof error === "object" ? error as Record<string, unknown> : {};
  const cause = row.cause && typeof row.cause === "object" ? row.cause as Record<string, unknown> : {};
  const identifier = (value: unknown) => typeof value === "string" && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value) ? value : undefined;
  return { errorName: identifier(row.name) ?? "UnknownError", errorCode: identifier(row.code), causeCode: identifier(cause.code) };
}
