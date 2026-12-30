import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSchemaAwarenessPromptBlock,
  extractConversationContext,
  inspectDatabaseCapabilities,
  isComplexAnalyticalQuestion,
} from "./schema-map";

test("inspectDatabaseCapabilities reports real schemas, excludes private fields, and flags known gaps", () => {
  const all = inspectDatabaseCapabilities();
  assert.ok(all.availableSources.length >= 6);
  assert.ok(all.knownLimitations.length >= 5);

  const flatFields = all.availableSources.flatMap((s) => s.availableFields);
  assert.equal(flatFields.includes("pin_hash"), false);
  assert.equal(flatFields.includes("ghana_card_image"), false);

  const serviceGaps = inspectDatabaseCapabilities("service");
  assert.ok(serviceGaps.knownLimitations.some((gap) => gap.topic.toLowerCase().includes("service")));

  const inventoryGaps = inspectDatabaseCapabilities("inventory");
  assert.ok(inventoryGaps.knownLimitations.some((gap) => gap.existsInDatabase === false));
});

test("extractConversationContext resolves recent topic and period for follow-ups", () => {
  const hint = extractConversationContext([
    { role: "user", content: "Compare this month's sales with last month." },
    { role: "assistant", content: "Here is your sales comparison table." },
    { role: "user", content: "Which service contributed the most?" },
  ]);
  assert.equal(hint.lastPeriodHint, "last month");
  assert.equal(hint.lastTopicHint, "services");
});

test("isComplexAnalyticalQuestion separates simple lookups from analytical reasoning", () => {
  assert.equal(isComplexAnalyticalQuestion("How many waiting?"), false);
  assert.equal(isComplexAnalyticalQuestion("How is my business doing?"), true);
  assert.equal(isComplexAnalyticalQuestion("Which days were my busiest?"), true);
  assert.equal(isComplexAnalyticalQuestion("Am I making more money than last week?"), true);
  assert.ok(buildSchemaAwarenessPromptBlock().includes("Revenue = sales + other income"));
});

test("extractConversationContext recognizes weekend and informal manager phrasing", () => {
  const hint = extractConversationContext([
    { role: "user", content: "What happened over the weekend?" },
    { role: "assistant", content: "Here is your weekend summary." },
    { role: "user", content: "How many people came in?" },
  ]);
  assert.equal(hint.lastPeriodHint, "last weekend");
  assert.equal(hint.lastTopicHint, "queues/customers");
});

test("inspectDatabaseCapabilities includes all owner-relevant tables, feature guide, and excludes sensitive fields", () => {
  const all = inspectDatabaseCapabilities();
  assert.equal(all.availableSources.length, 14);
  assert.ok(all.applicationFeatures.length >= 8);

  const areaNames = all.availableSources.map((s) => s.area);
  for (const expected of [
    "Business profile",
    "Sales & financial ledger",
    "Customer debts",
    "Debt repayments",
    "Business services",
    "Service options",
    "Customer queues",
    "Saved businesses (bookmarks)",
    "Queue service approvals",
    "Business queue check-in codes",
    "Business reports & feedback",
    "Customer inbox conversations",
    "Customer inbox messages",
    "User profile & roles",
  ]) {
    assert.ok(areaNames.includes(expected), `Missing table label: ${expected}`);
  }

  const flatFields = all.availableSources.flatMap((s) => s.availableFields);
  for (const forbidden of [
    "pin_hash",
    "ghana_card_image",
    "queue_code",
    "sender_id",
    "photo",
    "user_id",
  ]) {
    assert.equal(
      flatFields.includes(forbidden),
      false,
      `Sensitive field must not be exposed: ${forbidden}`,
    );
  }

  const promptBlock = buildSchemaAwarenessPromptBlock();
  assert.ok(promptBlock.includes("search_customers"));
  assert.ok(promptBlock.includes("propose_update_business_profile"));
  assert.ok(promptBlock.includes("/user/settings"));
});
