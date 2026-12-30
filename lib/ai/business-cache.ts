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
  get_ledger_summary: 12_000,
  get_queue_activity: 8_000,
  get_outstanding_debts: 12_000,
  get_debt_payments_summary: 20_000,
  get_services_and_popularity: 60_000,
  get_business_profile: 120_000,
  get_business_overview: 12_000,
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
const inFlightCache = new Map<string, Promise<Record<string, unknown> | null>>();
const scopeGeneration = new Map<string, number>();

let cacheHits = 0;
let cacheMisses = 0;
let cacheCoalesced = 0;

function buildOwnerScope(userId: string, projectId: string): string {
  return `${userId}:${projectId}`;
}

function getScopeGeneration(ownerScope: string): number {
  return scopeGeneration.get(ownerScope) ?? 0;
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

function buildCacheKey(
  userId: string,
  projectId: string,
  toolName: string,
  args: Record<string, unknown>,
): { ownerScope: string; key: string } {
  const ownerScope = buildOwnerScope(userId, projectId);
  return {
    ownerScope,
    key: `${ownerScope}|${toolName}|${stableStringifyArgs(args)}`,
  };
}

function pruneExpiredEntries(nowMs: number): void {
  for (const [k, entry] of resultCache.entries()) {
    if (entry.expiresAt <= nowMs) {
      resultCache.delete(k);
    }
  }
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

  const { key } = buildCacheKey(userId, projectId, toolName, args);
  const entry = resultCache.get(key);
  if (!entry) {
    cacheMisses += 1;
    return null;
  }

  if (entry.expiresAt <= nowMs) {
    resultCache.delete(key);
    cacheMisses += 1;
    return null;
  }

  // Refresh LRU ordering
  resultCache.delete(key);
  resultCache.set(key, entry);
  cacheHits += 1;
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

  const { ownerScope, key } = buildCacheKey(userId, projectId, toolName, args);

  if (resultCache.size >= MAX_CACHE_ENTRIES && !resultCache.has(key)) {
    pruneExpiredEntries(nowMs);
    if (resultCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = resultCache.keys().next().value;
      if (oldestKey) resultCache.delete(oldestKey);
    }
  }

  resultCache.set(key, {
    ownerScope,
    expiresAt: nowMs + ttl,
    output,
  });
}

/**
 * Stampede-safe owner-scoped read-through cache helper.
 * Coalesces simultaneous identical read-only lookups onto one fetch and uses a
 * per-scope generation counter so an in-flight read started before a mutation
 * can never repopulate stale data after invalidation.
 */
export async function getOrFetchCachedToolOutput<
  T extends { status: "ok" | "error"; output: Record<string, unknown> },
>(params: {
  userId: string;
  projectId: string;
  toolName: string;
  args: Record<string, unknown>;
  fetcher: () => Promise<T>;
  nowMs?: number;
}): Promise<{ result: T; cacheStatus: "hit" | "coalesced" | "miss" }> {
  const ttl = TOOL_CACHE_TTL_MS[params.toolName];
  if (!ttl) {
    return { result: await params.fetcher(), cacheStatus: "miss" };
  }

  const nowMs = params.nowMs ?? Date.now();
  const cached = getCachedToolOutput(
    params.userId,
    params.projectId,
    params.toolName,
    params.args,
    nowMs,
  );
  if (cached) {
    return {
      result: { status: "ok", output: cached } as T,
      cacheStatus: "hit",
    };
  }

  const { ownerScope, key } = buildCacheKey(
    params.userId,
    params.projectId,
    params.toolName,
    params.args,
  );
  const existingPromise = inFlightCache.get(key);
  if (existingPromise) {
    cacheCoalesced += 1;
    const sharedOutput = await existingPromise;
    if (sharedOutput) {
      return {
        result: { status: "ok", output: sharedOutput } as T,
        cacheStatus: "coalesced",
      };
    }
    // Underlying shared call errored or was invalidated; run caller's own fresh fetch
    return { result: await params.fetcher(), cacheStatus: "miss" };
  }

  const startGeneration = getScopeGeneration(ownerScope);
  let resolveShared!: (value: Record<string, unknown> | null) => void;
  const sharedPromise = new Promise<Record<string, unknown> | null>((resolve) => {
    resolveShared = resolve;
  });
  inFlightCache.set(key, sharedPromise);

  try {
    const result = await params.fetcher();
    const stillFreshScope = getScopeGeneration(ownerScope) === startGeneration;
    if (
      stillFreshScope &&
      result.status === "ok" &&
      result.output.datasetTruncated !== true &&
      result.output.timedOut !== true
    ) {
      setCachedToolOutput(
        params.userId,
        params.projectId,
        params.toolName,
        params.args,
        result.output,
        Date.now(),
      );
      resolveShared(result.output);
    } else {
      resolveShared(null);
    }
    return { result, cacheStatus: "miss" };
  } catch (err) {
    resolveShared(null);
    throw err;
  } finally {
    if (inFlightCache.get(key) === sharedPromise) {
      inFlightCache.delete(key);
    }
  }
}

export function invalidateBusinessAiCache(userId: string, projectId: string): void {
  const targetScope = buildOwnerScope(userId, projectId);
  scopeGeneration.set(targetScope, getScopeGeneration(targetScope) + 1);
  if (scopeGeneration.size > MAX_CACHE_ENTRIES * 2) {
    const oldestScope = scopeGeneration.keys().next().value;
    if (oldestScope) scopeGeneration.delete(oldestScope);
  }
  for (const [key, entry] of resultCache.entries()) {
    if (entry.ownerScope === targetScope) {
      resultCache.delete(key);
    }
  }
  const scopePrefix = `${targetScope}|`;
  for (const key of inFlightCache.keys()) {
    if (key.startsWith(scopePrefix)) {
      inFlightCache.delete(key);
    }
  }
}

export function getBusinessCacheStats() {
  return {
    entries: resultCache.size,
    inFlight: inFlightCache.size,
    hits: cacheHits,
    misses: cacheMisses,
    coalesced: cacheCoalesced,
  };
}

export function resetBusinessCacheForTests(): void {
  resultCache.clear();
  inFlightCache.clear();
  scopeGeneration.clear();
  cacheHits = 0;
  cacheMisses = 0;
  cacheCoalesced = 0;
}

/**
 * Runs independent async operations concurrently with a bounded concurrency cap
 * so multi-source reports and chunked DB lookups stay fast without saturating
 * Supabase connection pools.
 */
export async function mapWithConcurrencyLimit<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.min(Math.floor(limit), items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runners = Array.from({ length: concurrency }, async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  });

  await Promise.all(runners);
  return results;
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
