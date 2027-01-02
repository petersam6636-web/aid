import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSearchCacheKey,
  mergeUniqueById,
  shouldAutoSwitchToFast,
  shouldRunBackgroundAi,
} from "./client-strategy";

test("shouldRunBackgroundAi skips short, empty, disabled, and direct keyword hits", () => {
  assert.equal(
    shouldRunBackgroundAi({
      aiEnabled: false,
      query: "my phone battery is damaged",
      fastTotal: 0,
      isNaturalLanguage: true,
    }),
    false,
  );
  assert.equal(
    shouldRunBackgroundAi({
      aiEnabled: true,
      query: "hi",
      fastTotal: 0,
      isNaturalLanguage: false,
    }),
    false,
  );
  assert.equal(
    shouldRunBackgroundAi({
      aiEnabled: true,
      query: "barber",
      fastTotal: 3,
      isNaturalLanguage: false,
    }),
    false,
  );
});

test("shouldRunBackgroundAi runs for natural-language queries or zero fast results", () => {
  assert.equal(
    shouldRunBackgroundAi({
      aiEnabled: true,
      query: "my phone battery is damaged",
      fastTotal: 2,
      isNaturalLanguage: true,
    }),
    true,
  );
  assert.equal(
    shouldRunBackgroundAi({
      aiEnabled: true,
      query: "screen crack fix",
      fastTotal: 0,
      isNaturalLanguage: false,
    }),
    true,
  );
});

test("buildSearchCacheKey normalizes case, whitespace, and coordinate precision", () => {
  const a = buildSearchCacheKey({
    mode: "fast",
    query: "  Hair Cut ",
    category: "Salon",
    latitude: 5.603712,
    longitude: -0.186964,
    offset: 0,
  });
  const b = buildSearchCacheKey({
    mode: "fast",
    query: "hair cut",
    category: "Salon",
    latitude: 5.603799,
    longitude: -0.186911,
    offset: 0,
  });
  assert.equal(a, b);
});

test("shouldAutoSwitchToFast switches only on service-level fallback reasons", () => {
  assert.equal(shouldAutoSwitchToFast(true, "quota"), true);
  assert.equal(shouldAutoSwitchToFast(true, "timeout"), true);
  assert.equal(shouldAutoSwitchToFast(true, "invalid_response"), false);
  assert.equal(shouldAutoSwitchToFast(false, "quota"), false);
});

test("mergeUniqueById preserves order and deduplicates items by id", () => {
  const merged = mergeUniqueById(
    [{ id: "1", name: "A" }, { id: "2", name: "B" }],
    [{ id: "2", name: "B-dup" }, { id: "3", name: "C" }],
  );
  assert.deepEqual(merged, [
    { id: "1", name: "A" },
    { id: "2", name: "B" },
    { id: "3", name: "C" },
  ]);
});
