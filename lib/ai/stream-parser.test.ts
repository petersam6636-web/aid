import assert from "node:assert/strict";
import test from "node:test";
import { InteractionsStreamAccumulator } from "./stream-parser";

const callbacks = {
  onError: (rawError: unknown, fallbackMessage: string) =>
    new Error(
      typeof rawError === "string"
        ? rawError
        : rawError instanceof Error
          ? rawError.message
          : fallbackMessage,
    ),
  onBadStatus: (status: string) => new Error(`Bad status: ${status}`),
};

test("step.start + arguments_delta chunks + step.stop (no .step) + partial interaction.completed assembles exact function_call", () => {
  const acc = new InteractionsStreamAccumulator();

  acc.consume(
    {
      event_type: "step.start",
      index: 0,
      step: {
        type: "function_call",
        id: "call_abc",
        name: "get_queue_activity",
      },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 0,
      delta: {
        type: "arguments_delta",
        arguments: '{"customer_name":"Ama ',
      },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 0,
      delta: {
        type: "arguments_delta",
        arguments: 'Osei","period":"all_time"}',
      },
    },
    callbacks,
  );
  // v3 StepStop intentionally has NO `.step` property
  acc.consume({ event_type: "step.stop", index: 0 }, callbacks);
  // Partial interaction.completed without steps array must preserve tracked call
  acc.consume(
    {
      event_type: "interaction.completed",
      interaction: { id: "int_1", status: "completed" },
    },
    callbacks,
  );

  const result = acc.finalize();
  assert.equal(result.sawCompletedEvent, true);
  assert.equal(result.malformedToolArgsCount, 0);
  assert.equal(result.toolCalls.length, 1);
  assert.deepEqual(result.toolCalls[0], {
    id: "call_abc",
    name: "get_queue_activity",
    arguments: { customer_name: "Ama Osei", period: "all_time" },
  });
});

test("thought_signature attaches strictly to thoughtSteps and never onto function_call", () => {
  const acc = new InteractionsStreamAccumulator();

  acc.consume(
    {
      event_type: "step.start",
      index: 0,
      step: { type: "thought" },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 0,
      delta: { type: "thought_signature", signature: "sig_xyz_123" },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 0,
      delta: { type: "thought_summary", content: { type: "text", text: "Checking queues" } },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.start",
      index: 1,
      step: {
        type: "function_call",
        id: "call_1",
        name: "get_sales_summary",
        arguments: { period: "today" },
      },
    },
    callbacks,
  );
  // interaction.completed repeats the same thought signature -> must deduplicate
  acc.consume(
    {
      event_type: "interaction.completed",
      interaction: {
        status: "completed",
        steps: [
          { type: "thought", signature: "sig_xyz_123" },
          {
            type: "function_call",
            id: "call_1",
            name: "get_sales_summary",
            arguments: { period: "today" },
          },
        ],
      },
    },
    callbacks,
  );

  const result = acc.finalize();
  assert.equal(result.thoughtSteps.length, 1);
  assert.equal(result.thoughtSteps[0].signature, "sig_xyz_123");
  assert.ok(Array.isArray(result.thoughtSteps[0].summary));
  assert.equal(result.toolCalls.length, 1);
  assert.equal("signature" in result.toolCalls[0], false);
});

test("step.delta text and interaction.completed model_output do not duplicate text", () => {
  const acc = new InteractionsStreamAccumulator();

  const d1 = acc.consume(
    { event_type: "step.delta", index: 0, delta: { type: "text", text: "Today's sales " } },
    callbacks,
  );
  const d2 = acc.consume(
    { event_type: "step.delta", index: 0, delta: { type: "text", text: "are GH₵150.00." } },
    callbacks,
  );
  acc.consume(
    {
      event_type: "interaction.completed",
      interaction: {
        status: "completed",
        steps: [
          {
            type: "model_output",
            content: [{ type: "text", text: "Today's sales are GH₵150.00." }],
          },
        ],
      },
    },
    callbacks,
  );

  assert.equal(d1, "Today's sales ");
  assert.equal(d2, "are GH₵150.00.");
  const result = acc.finalize();
  assert.equal(result.roundText, "Today's sales are GH₵150.00.");
  assert.equal(result.fallbackOutputText, "Today's sales are GH₵150.00.");
});

test("malformed tool arguments increment malformedToolArgsCount while empty {} does not", () => {
  const acc = new InteractionsStreamAccumulator();

  acc.consume(
    {
      event_type: "step.start",
      index: 0,
      step: { type: "function_call", id: "c1", name: "get_business_profile" },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 0,
      delta: { type: "arguments_delta", arguments: "{ }" },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.start",
      index: 1,
      step: { type: "function_call", id: "c2", name: "get_sales_summary" },
    },
    callbacks,
  );
  acc.consume(
    {
      event_type: "step.delta",
      index: 1,
      delta: { type: "arguments_delta", arguments: '{"period":"today"' },
    },
    callbacks,
  );

  const result = acc.finalize();
  assert.equal(result.toolCalls.length, 2);
  assert.equal(result.malformedToolArgsCount, 1);
  assert.deepEqual(result.toolCalls[0].arguments, {});
  assert.deepEqual(result.toolCalls[1].arguments, {});
});

test("provider error events and failed completion status throw via callbacks", () => {
  const acc = new InteractionsStreamAccumulator();

  assert.throws(
    () =>
      acc.consume(
        { event_type: "error", error: "upstream stream error" },
        callbacks,
      ),
    /upstream stream error/,
  );

  assert.throws(
    () =>
      acc.consume(
        {
          event_type: "interaction.completed",
          interaction: { status: "failed" },
        },
        callbacks,
      ),
    /Bad status: failed/,
  );
});
