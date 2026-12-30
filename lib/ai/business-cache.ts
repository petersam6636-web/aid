import "server-only";

/**
 * Bounded per-owner in-memory short-TTL cache for read-only BuzAid AI tool results.
 * Strictly isolated by userId + projectId so owners can never read another business's data.
 * Automatically invalidated whenever a business write action is confirmed.
 */

const MAX_CACHE_ENTRIES = 200;

const TOOL_CACHE_TTL_MS: Record<string, number> = {
  get_sales_summary: 15_000,
  compare_sales_periods: 20_000,
  get_ledger_summary: 15_000,
  get_queue_activity: 10_000,
  get_outstanding_debts: 15_000,
  get_debt_payments_summary: 20_000,
  get_services_and_popularity: 60_000,
  get_business_profile: 120_000,
  get_business_overview: 15_000,
  run_business_analytics: 20_000,
  search_customers: 10_000,
  get_business_engagement: 15_000,
};

type CacheEntry = {
  ownerScope: string;
  expiresAt: number;
  output: Record<string, unknown>;
};

const resultCache = new Map<string, CacheEntry>();

function buildOwnerScope(userId: string, projectId: string): string {
  return `${userId}:${projectId}`;
}

function stableStringifyArgs(args: Record<string, unknown>): string {
  const keys = Object.keys(args).sort();
  const normalized: Record<string, unknown> = {};
  for (const key of keys) {
    const value = args[key];
    if (value !== undefined && value !== null && value !== "") {
      normalized[key] = value;
    }
  }
  return JSON.stringify(normalized);
}

export function getCachedToolOutput(
  userId: string,
  projectId: string,
  toolName: string,
  args: Record<string, unknown>,
  nowMs = Date.now(),
): Record<string, unknown> | null {
  const ttl = TOOL_CACHE_TTL_MS[toolName];
  if (!ttl) return null;

  const ownerScope = buildOwnerScope(userId, projectId);
  const key = `${ownerScope}|${toolName}|${stableStringifyArgs(args)}`;
  const entry = resultCache.get(key);
  if (!entry) return null;

  if (entry.expiresAt <= nowMs) {
    resultCache.delete(key);
    return null;
  }

  // Refresh LRU ordering
  resultCache.delete(key);
  resultCache.set(key, entry);
  return entry.output;
}

export function setCachedToolOutput(
  userId: string,
  projectId: string,
  toolName: string,
  args: Record<string, unknown>,
  output: Record<string, unknown>,
  nowMs = Date.now(),
): void {
  const ttl = TOOL_CACHE_TTL_MS[toolName];
  if (!ttl) return;

  const ownerScope = buildOwnerScope(userId, projectId);
  const key = `${ownerScope}|${toolName}|${stableStringifyArgs(args)}`;

  if (resultCache.size >= MAX_CACHE_ENTRIES && !resultCache.has(key)) {
    const oldestKey = resultCache.keys().next().value;
    if (oldestKey) resultCache.delete(oldestKey);
  }

  resultCache.set(key, {
    ownerScope,
    expiresAt: nowMs + ttl,
    output,
  });
}

export function invalidateBusinessAiCache(userId: string, projectId: string): void {
  const targetScope = buildOwnerScope(userId, projectId);
  for (const [key, entry] of resultCache.entries()) {
    if (entry.ownerScope === targetScope) {
      resultCache.delete(key);
    }
  }
}

/**
 * Strips null, undefined, false-only truncation flags, and empty arrays to reduce
 * prompt token count and accelerate Gemini TTFT ("Preparing your answer...").
 */
export function compactValueForPrompt(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (Array.isArray(value)) {
    const cleaned = value
      .map((item) => compactValueForPrompt(item))
      .filter((item) => item !== undefined);
    return cleaned.length > 0 ? cleaned : undefined;
  }
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      if (k === "datasetTruncated" && v === false) continue;
      if (k === "recordsTruncated" && v === false) continue;
      if (k === "activeCustomersTruncated" && v === false) continue;
      if (k === "customerMatchesTruncated" && v === false) continue;
      if (k === "note" && typeof v === "string" && v.startsWith("In BuzAid,")) continue;
      const compacted = compactValueForPrompt(v);
      if (compacted !== undefined) {
        out[k] = compacted;
      }
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return value;
}

export function compactJsonForPrompt(output: Record<string, unknown>): string {
  const compacted = compactValueForPrompt(output);
  return JSON.stringify(compacted ?? {});
}
