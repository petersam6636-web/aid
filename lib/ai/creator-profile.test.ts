import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCreatorKnowledgePromptBlock,
  isCreatorIdentityQuestion,
} from "./creator-profile";
import { planBusinessQuery } from "./intent-planner";

test("creator identity detector matches all 7 verification questions and varied natural phrasings", () => {
  const questions = [
    // Exact 7 verification questions
    "Who created BuzAid?",
    "Who is Solomon Arthur?",
    "What school did the developer attend?",
    "Where is the creator from?",
    "What is the developer's vision?",
    "What is the creator interested in?",
    "What other projects is the developer associated with?",
    // Natural variations
    "Who made this?",
    "Who is the brain behind this app?",
    "Who is the founder?",
    "Who created this platform?",
    "Who developed this application?",
    "Who is the developer?",
    "Who is responsible for BuzAid?",
    "Tell me about the person behind BuzAid.",
    "What is Easeway?",
    "What is HouseHub?",
  ];

  for (const question of questions) {
    assert.equal(
      isCreatorIdentityQuestion(question),
      true,
      `Expected creator match for: "${question}"`,
    );
    const plan = planBusinessQuery(question);
    assert.equal(plan.intent, "creator_identity", `Expected creator_identity intent for: "${question}"`);
    assert.equal(plan.requiresDatabase, false);
    assert.equal(plan.plannedTools.length, 0);
    assert.equal(plan.thinkingLevel, "minimal");
  }
});

test("creator identity detector never intercepts normal business queries", () => {
  const businessQueries = [
    "What are my sales today?",
    "How many customers joined today?",
    "Show my sales this week.",
    "Compare today's sales with yesterday.",
    "Who owes my business money?",
    "What services do I offer?",
    "Give me a business report.",
    "Record a sale of 50 GHS",
  ];

  for (const query of businessQueries) {
    assert.equal(
      isCreatorIdentityQuestion(query),
      false,
      `Did not expect creator match for business query: "${query}"`,
    );
  }
});

test("buildCreatorKnowledgePromptBlock contains all confirmed facts and zero tech-stack leaks", () => {
  const block = buildCreatorKnowledgePromptBlock();
  assert.ok(block.includes("Solomon Arthur"));
  assert.ok(block.includes("Mount Zion Methodist School, Yamoransa"));
  assert.ok(block.includes("Yamoransa, Ghana"));
  assert.ok(block.includes("BuzAid"));
  assert.ok(block.includes("Easeway"));
  assert.ok(block.includes("HouseHub"));
  assert.ok(block.includes("many more projects"));
  assert.ok(block.includes("report cards"));
  assert.ok(block.includes("NEVER disclose"));

  const lower = block.toLowerCase();
  for (const forbidden of [
    "next.js",
    "nextjs",
    "react",
    "typescript",
    "tailwind",
    "supabase",
    "postgres",
    "vercel",
    "gemini",
    "germini",
    "grok",
    "node.js",
  ]) {
    assert.equal(
      lower.includes(forbidden),
      false,
      `Creator knowledge block must not include tech stack term: ${forbidden}`,
    );
  }

  assert.ok(block.includes("Facebook friends"));
  assert.ok(block.includes("private personal relationships"));
});
