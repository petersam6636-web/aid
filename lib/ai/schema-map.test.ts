import assert from "node:assert/strict";
import test from "node:test";
import {
  buildSchemaAwarenessPromptBlock,
  extractConversationContext,
  formatDeveloperInfoResponse,
  inspectDatabaseCapabilities,
  isComplexAnalyticalQuestion,
  isDeveloperInfoQuestion,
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

test("isDeveloperInfoQuestion matches developer queries without intercepting business records", () => {
  assert.equal(isDeveloperInfoQuestion("Who created BuzAid?"), true);
  assert.equal(isDeveloperInfoQuestion("Who built you?"), true);
  assert.equal(isDeveloperInfoQuestion("Who is the designer of this app?"), true);
  assert.equal(isDeveloperInfoQuestion("Tell me about the developer"), true);
  assert.equal(isDeveloperInfoQuestion("Who is Solomon Arthur?"), true);
  assert.equal(isDeveloperInfoQuestion("your creator"), true);
  assert.equal(isDeveloperInfoQuestion("Who made the last sale?"), false);
  assert.equal(isDeveloperInfoQuestion("Who created this debt?"), false);
  assert.equal(isDeveloperInfoQuestion("Who owes me money?"), false);
  assert.equal(isDeveloperInfoQuestion("How much did I make yesterday?"), false);

  const response = formatDeveloperInfoResponse();
  assert.ok(response.includes("Solomon Arthur"));
  assert.ok(response.includes("Mount Zion Methodist School"));
  assert.ok(response.includes("DevCraft"));
});

