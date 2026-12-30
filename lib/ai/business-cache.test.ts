import assert from "node:assert/strict";
import test from "node:test";
import {
  compactJsonForPrompt,
  getBusinessCacheStats,
  getCachedToolOutput,
  getOrFetchCachedToolOutput,
  invalidateBusinessAiCache,
  mapWithConcurrencyLimit,
  resetBusinessCacheForTests,
  setCachedToolOutput,
} from "./business-cache";

test("business cache isolates entries strictly per userId + projectId", () => {
  resetBusinessCacheForTests();
  const now = 1_000_000;
  setCachedToolOutput(
    "owner-a",
    "biz-1",
    "get_sales_summary",
    { period: "today" },
    { totalSales: 500 },
    now,
  );

  // Key order shouldn't matter for the same owner
  assert.deepEqual(
    getCachedToolOutput(
      "owner-a",
      "biz-1",
      "get_sales_summary",
      { period: "today", include_comparison: undefined },
      now + 5_000,
    ),
    { totalSales: 500 },
  );

  // Different owner or project MUST NOT read cached value
  assert.equal(
    getCachedToolOutput("owner-b", "biz-1", "get_sales_summary", { period: "today" }, now + 1_000),
    null,
  );
  assert.equal(
    getCachedToolOutput("owner-a", "biz-2", "get_sales_summary", { period: "today" }, now + 1_000),
    null,
  );

  // Expires strictly after TTL (15s for get_sales_summary)
  assert.equal(
    getCachedToolOutput("owner-a", "biz-1", "get_sales_summary", { period: "today" }, now + 15_001),
    null,
  );
});

test("invalidateBusinessAiCache clears only the targeted business scope", () => {
  resetBusinessCacheForTests();
  const now = 2_000_000;
  setCachedToolOutput("owner-1", "proj-1", "get_sales_summary", { period: "today" }, { total: 10 }, now);
  setCachedToolOutput("owner-1", "proj-1", "get_outstanding_debts", {}, { totalDebt: 50 }, now);
  setCachedToolOutput("owner-2", "proj-2", "get_sales_summary", { period: "today" }, { total: 99 }, now);

  invalidateBusinessAiCache("owner-1", "proj-1");

  assert.equal(getCachedToolOutput("owner-1", "proj-1", "get_sales_summary", { period: "today" }, now + 100), null);
  assert.equal(getCachedToolOutput("owner-1", "proj-1", "get_outstanding_debts", {}, now + 100), null);
  assert.deepEqual(getCachedToolOutput("owner-2", "proj-2", "get_sales_summary", { period: "today" }, now + 100), {
    total: 99,
  });
});

test("business cache ignores non-cacheable proposal tools", () => {
  resetBusinessCacheForTests();
  const now = 3_000_000;
  setCachedToolOutput("owner-1", "proj-1", "propose_record_sale", { amount: 100 }, { ok: true }, now);
  assert.equal(
    getCachedToolOutput("owner-1", "proj-1", "propose_record_sale", { amount: 100 }, now + 10),
    null,
  );
});

test("getOrFetchCachedToolOutput coalesces concurrent identical reads onto 1 fetch", async () => {
  resetBusinessCacheForTests();
  let fetchCalls = 0;

  const calls = Array.from({ length: 5 }, () =>
    getOrFetchCachedToolOutput({
      userId: "owner-c",
      projectId: "proj-c",
      toolName: "get_sales_summary",
      args: { period: "today" },
      fetcher: async () => {
        fetchCalls += 1;
        await new Promise((r) => setTimeout(r, 25));
        return { status: "ok" as const, output: { totalSales: 777 } };
      },
    }),
  );

  const results = await Promise.all(calls);
  assert.equal(fetchCalls, 1);
  assert.equal(results.filter((r) => r.cacheStatus === "miss").length, 1);
  assert.equal(results.filter((r) => r.cacheStatus === "coalesced").length, 4);
  for (const r of results) {
    assert.deepEqual(r.result.output, { totalSales: 777 });
  }
  const stats = getBusinessCacheStats();
  assert.equal(stats.coalesced, 4);
});

test("getOrFetchCachedToolOutput never caches error, truncated, or timed-out outputs", async () => {
  resetBusinessCacheForTests();

  await getOrFetchCachedToolOutput({
    userId: "owner-d",
    projectId: "proj-d",
    toolName: "get_sales_summary",
    args: { period: "today" },
    fetcher: async () => ({ status: "error" as const, output: { error: "boom" } }),
  });
  assert.equal(getCachedToolOutput("owner-d", "proj-d", "get_sales_summary", { period: "today" }), null);

  await getOrFetchCachedToolOutput({
    userId: "owner-d",
    projectId: "proj-d",
    toolName: "get_sales_summary",
    args: { period: "today" },
    fetcher: async () => ({ status: "ok" as const, output: { totalSales: 10, datasetTruncated: true } }),
  });
  assert.equal(getCachedToolOutput("owner-d", "proj-d", "get_sales_summary", { period: "today" }), null);

  await getOrFetchCachedToolOutput({
    userId: "owner-d",
    projectId: "proj-d",
    toolName: "get_sales_summary",
    args: { period: "today" },
    fetcher: async () => ({ status: "ok" as const, output: { timedOut: true } }),
  });
  assert.equal(getCachedToolOutput("owner-d", "proj-d", "get_sales_summary", { period: "today" }), null);
});

test("scopeGeneration mutation guard prevents pre-mutation in-flight read from writing stale cache", async () => {
  resetBusinessCacheForTests();
  let releaseOldFetch!: () => void;
  const oldFetchGate = new Promise<void>((resolve) => {
    releaseOldFetch = resolve;
  });

  const staleRead = getOrFetchCachedToolOutput({
    userId: "owner-m",
    projectId: "proj-m",
    toolName: "get_sales_summary",
    args: { period: "today" },
    fetcher: async () => {
      await oldFetchGate;
      return { status: "ok" as const, output: { totalSales: 100 } };
    },
  });

  // Simulate confirmed sale mutation invalidating cache while old read is still in flight
  invalidateBusinessAiCache("owner-m", "proj-m");
  releaseOldFetch();
  await staleRead;

  // Stale result must NOT have repopulated cache
  assert.equal(getCachedToolOutput("owner-m", "proj-m", "get_sales_summary", { period: "today" }), null);
});

test("mapWithConcurrencyLimit preserves result order and respects max concurrency", async () => {
  let active = 0;
  let peak = 0;

  const output = await mapWithConcurrencyLimit([10, 20, 30, 40, 50, 60], 2, async (n) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 15));
    active -= 1;
    return n * 2;
  });

  assert.deepEqual(output, [20, 40, 60, 80, 100, 120]);
  assert.ok(peak <= 2, `Expected peak concurrency <= 2, got ${peak}`);
});

test("compactJsonForPrompt strips nulls, empty arrays, false truncation flags, and verbose boilerplate notes", () => {
  const compacted = compactJsonForPrompt({
    totalSales: 250,
    salesCount: 3,
    emptyList: [],
    missing: null,
    datasetTruncated: false,
    recordsTruncated: false,
    activeCustomersTruncated: false,
    note: "In BuzAid, sales are stored in the ledger table.",
    nested: {
      ok: true,
      unused: undefined,
      nothing: null,
      subEmpty: [],
    },
  });

  const parsed = JSON.parse(compacted) as Record<string, unknown>;
  assert.deepEqual(parsed, {
    totalSales: 250,
    salesCount: 3,
    nested: { ok: true },
  });

  // Preserves datasetTruncated: true!
  const withTrunc = JSON.parse(
    compactJsonForPrompt({ totalSales: 100, datasetTruncated: true }),
  ) as Record<string, unknown>;
  assert.equal(withTrunc.datasetTruncated, true);
});
