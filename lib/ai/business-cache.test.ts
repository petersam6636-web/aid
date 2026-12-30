import assert from "node:assert/strict";
import test from "node:test";
import {
  compactJsonForPrompt,
  getCachedToolOutput,
  invalidateBusinessAiCache,
  setCachedToolOutput,
} from "./business-cache";

test("business cache isolates entries strictly per userId + projectId", () => {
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
  const now = 3_000_000;
  setCachedToolOutput("owner-1", "proj-1", "propose_record_sale", { amount: 100 }, { ok: true }, now);
  assert.equal(
    getCachedToolOutput("owner-1", "proj-1", "propose_record_sale", { amount: 100 }, now + 10),
    null,
  );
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
