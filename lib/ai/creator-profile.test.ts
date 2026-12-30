import assert from "node:assert/strict";
import test from "node:test";
import {
  buildCreatorKnowledgePromptBlock,
  isCreatorIdentityQuestion,
  tryAnswerCreatorQuestionLocally,
} from "./creator-profile";
import { planBusinessQuery } from "./intent-planner";

test("creator identity detector matches all verification questions and varied natural phrasings", () => {
  const questions = [
    // Exact verification questions
    "Who created BuzAid?",
    "Who is Solomon Arthur?",
    "What school did the developer attend?",
    "Where did the developer attend school?",
    "Where is the creator from?",
    "Where is the developer from?",
    "Is Solomon Arthur from Yamoransa?",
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
    "Tell me about his educational background.",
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

test("tryAnswerCreatorQuestionLocally returns exact confirmed answers and never calls Yamoransa his hometown", () => {
  assert.equal(
    tryAnswerCreatorQuestionLocally("Who created BuzAid?"),
    "BuzAid was created and developed by Solomon Arthur, a software developer who attended Mount Zion Methodist School in Yamoransa, Central Region, Ghana.",
  );
  assert.equal(
    tryAnswerCreatorQuestionLocally("Who is Solomon Arthur?"),
    "Solomon Arthur is a software developer who attended basic school at Mount Zion Methodist School, located in Yamoransa in Ghana's Central Region.",
  );
  assert.equal(
    tryAnswerCreatorQuestionLocally("Where did the developer attend school?"),
    "He attended Mount Zion Methodist School in Yamoransa, Central Region, Ghana.",
  );
  assert.equal(
    tryAnswerCreatorQuestionLocally("Where is the developer from?"),
    "His hometown or place of origin has not been confirmed in my available information.",
  );
  assert.equal(
    tryAnswerCreatorQuestionLocally("What is the developer's vision?"),
    "Solomon Arthur is interested in identifying everyday challenges and building practical digital solutions that make life easier for individuals, businesses and communities.",
  );

  const yamoransaCheck = tryAnswerCreatorQuestionLocally("Is Solomon Arthur from Yamoransa?");
  assert.ok(yamoransaCheck);
  assert.ok(yamoransaCheck.includes("Mount Zion Methodist School"));
  assert.ok(yamoransaCheck.includes("not been confirmed"));

  // Complex/compound/multi-question prompts fall through to Gemini (null)
  assert.equal(
    tryAnswerCreatorQuestionLocally("Who created BuzAid? And what is his full vision for the next ten years?"),
    null,
  );
  assert.equal(
    tryAnswerCreatorQuestionLocally("Tell me everything about Solomon Arthur and compare his projects."),
    null,
  );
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

test("buildCreatorKnowledgePromptBlock contains corrected Yamoransa-as-school facts and zero tech-stack leaks", () => {
  const block = buildCreatorKnowledgePromptBlock();
  assert.ok(block.includes("Solomon Arthur"));
  assert.ok(block.includes("Mount Zion Methodist School"));
  assert.ok(block.includes("Yamoransa, Central Region, Ghana"));
  assert.ok(block.includes("NOT confirmed"));
  assert.ok(block.includes("Do NOT say Solomon Arthur comes from Yamoransa"));
  assert.equal(block.includes("from Yamoransa, Ghana"), false);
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
