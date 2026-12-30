/**
 * Pure SSE event accumulator for @google/genai v3+ Interactions API streams.
 *
 * Handles the exact v1/v3 event lifecycle:
 *   interaction.created -> (step.start -> step.delta* -> step.stop)* -> interaction.completed
 *
 * Key correctness guarantees:
 * - Captures `function_call` and `thought` steps on `step.start` (not just `step.stop`,
 *   since v3 `StepStop` has no `.step` field).
 * - Accumulates streamed JSON `arguments_delta` chunks onto the matching `function_call`
 *   step by `index`, parsing safely when complete.
 * - Accumulates `thought_signature` deltas strictly onto `thought` steps (never onto
 *   `function_call`, because v3 `FunctionCallStep` has no `signature` property).
 * - Falls back cleanly to `interaction.completed.interaction.steps` when present, while
 *   never losing steps already captured from `step.start` / `step.delta`.
 */

export type StreamStepLike = {
  type?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  signature?: string;
  summary?: unknown;
  content?: Array<{ type?: string; text?: string }>;
  error?: unknown;
};

export type FunctionCallStep = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type ThoughtStepOut = {
  type: "thought";
  signature?: string;
  summary?: Array<unknown>;
};

export type InteractionStreamEvent = {
  event_type?: string;
  index?: number;
  delta?: {
    type?: string;
    text?: string;
    arguments?: unknown;
    signature?: string;
    id?: string;
    name?: string;
    content?: unknown;
  };
  step?: StreamStepLike;
  interaction?: {
    id?: string;
    status?: string;
    error?: unknown;
    steps?: StreamStepLike[];
  };
  error?: unknown;
};

type TrackedStep = {
  index: number;
  type: string;
  id?: string;
  name?: string;
  argumentsObj?: Record<string, unknown>;
  argumentsRaw: string;
  signature?: string;
  summary?: unknown;
};

export function parseArgumentsObject(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function extractTextFromModelOutputStep(step: StreamStepLike): string {
  if (step.type !== "model_output" || !Array.isArray(step.content)) return "";
  let text = "";
  for (const part of step.content) {
    if (part?.type === "text" && typeof part.text === "string") {
      text += part.text;
    }
  }
  return text;
}

export type StreamAccumulatorResult = {
  sawCompletedEvent: boolean;
  roundText: string;
  fallbackOutputText: string;
  thoughtSteps: ThoughtStepOut[];
  toolCalls: FunctionCallStep[];
  malformedToolArgsCount: number;
};

export class InteractionsStreamAccumulator {
  private readonly stepsByIndex = new Map<number, TrackedStep>();
  private readonly fallbackCallsById = new Map<string, FunctionCallStep>();
  private readonly fallbackThoughtsBySig = new Map<string, ThoughtStepOut>();
  public sawCompletedEvent = false;
  public roundText = "";
  public fallbackOutputText = "";

  private ensureStep(index: number, fallbackType = "unknown"): TrackedStep {
    let entry = this.stepsByIndex.get(index);
    if (!entry) {
      entry = {
        index,
        type: fallbackType,
        argumentsRaw: "",
      };
      this.stepsByIndex.set(index, entry);
    }
    return entry;
  }

  private mergeStepData(target: TrackedStep, step: StreamStepLike): void {
    if (typeof step.type === "string" && step.type) {
      target.type = step.type;
    }
    if (typeof step.id === "string" && step.id.trim()) {
      target.id = step.id.trim();
    }
    if (typeof step.name === "string" && step.name.trim()) {
      target.name = step.name.trim();
    }
    if (typeof step.signature === "string" && step.signature) {
      target.signature = step.signature;
    }
    if (Array.isArray(step.summary) && step.summary.length > 0) {
      target.summary = step.summary;
    }
    if (step.arguments !== undefined && step.arguments !== null) {
      if (typeof step.arguments === "string") {
        if (step.arguments.trim()) {
          target.argumentsRaw = step.arguments;
        }
      } else if (
        typeof step.arguments === "object" &&
        !Array.isArray(step.arguments)
      ) {
        const obj = step.arguments as Record<string, unknown>;
        if (Object.keys(obj).length > 0 || !target.argumentsObj) {
          target.argumentsObj = obj;
        }
      }
    }
  }

  private mergeCompletedCall(step: StreamStepLike): void {
    const name = typeof step.name === "string" ? step.name.trim() : "";
    if (!name) return;
    const id =
      typeof step.id === "string" && step.id.trim()
        ? step.id.trim()
        : `call_${this.fallbackCallsById.size + 1}_${name}`;

    // Check if already tracked by index with matching id
    for (const tracked of this.stepsByIndex.values()) {
      if (tracked.type === "function_call" && (tracked.id === id || (!tracked.id && tracked.name === name))) {
        this.mergeStepData(tracked, step);
        return;
      }
    }

    const existing = this.fallbackCallsById.get(id);
    const parsedArgs = parseArgumentsObject(step.arguments);
    this.fallbackCallsById.set(id, {
      id,
      name,
      arguments:
        Object.keys(parsedArgs).length > 0
          ? parsedArgs
          : (existing?.arguments ?? {}),
    });
  }

  private mergeCompletedThought(step: StreamStepLike): void {
    const signature =
      typeof step.signature === "string" && step.signature
        ? step.signature
        : undefined;
    if (!signature) return;

    // Avoid duplicating a thought already tracked via step.start/step.delta
    for (const tracked of this.stepsByIndex.values()) {
      if (tracked.type === "thought" && tracked.signature === signature) {
        if (Array.isArray(step.summary) && step.summary.length > 0 && !tracked.summary) {
          tracked.summary = step.summary;
        }
        return;
      }
    }

    if (!this.fallbackThoughtsBySig.has(signature)) {
      this.fallbackThoughtsBySig.set(signature, {
        type: "thought",
        signature,
        ...(Array.isArray(step.summary) && step.summary.length > 0
          ? { summary: step.summary }
          : {}),
      });
    }
  }

  /**
   * Processes one SSE event and returns any newly emitted text delta,
   * or throws on provider error payloads.
   */
  public consume(
    rawEvent: InteractionStreamEvent,
    callbacks: {
      onError: (rawError: unknown, fallbackMessage: string) => Error;
      onBadStatus: (status: string) => Error;
    },
  ): string | null {
    if (!rawEvent || typeof rawEvent !== "object") return null;

    const eventType = rawEvent.event_type;

    if (eventType === "error" || rawEvent.error) {
      throw callbacks.onError(
        rawEvent.error,
        "Gemini reported an error during the response stream.",
      );
    }

    if (eventType === "step.start" && rawEvent.step) {
      if (rawEvent.step.error) {
        throw callbacks.onError(
          rawEvent.step.error,
          "A step in the Gemini response failed.",
        );
      }
      const idx =
        typeof rawEvent.index === "number"
          ? rawEvent.index
          : this.stepsByIndex.size;
      const tracked = this.ensureStep(idx, rawEvent.step.type ?? "unknown");
      this.mergeStepData(tracked, rawEvent.step);
      if (rawEvent.step.type === "model_output") {
        const text = extractTextFromModelOutputStep(rawEvent.step);
        if (text) return text;
      }
      return null;
    }

    if (eventType === "step.delta" && rawEvent.delta) {
      const delta = rawEvent.delta;
      const idx = typeof rawEvent.index === "number" ? rawEvent.index : -1;

      if (delta.type === "text" && typeof delta.text === "string") {
        this.roundText += delta.text;
        return delta.text;
      }

      if (delta.type === "arguments_delta" && typeof delta.arguments === "string") {
        const tracked = this.ensureStep(
          idx >= 0 ? idx : Math.max(0, this.stepsByIndex.size - 1),
          "function_call",
        );
        tracked.type = "function_call";
        if (typeof delta.id === "string" && delta.id.trim() && !tracked.id) {
          tracked.id = delta.id.trim();
        }
        if (typeof delta.name === "string" && delta.name.trim() && !tracked.name) {
          tracked.name = delta.name.trim();
        }
        tracked.argumentsRaw += delta.arguments;
        return null;
      }

      if (delta.type === "thought_signature" && typeof delta.signature === "string" && delta.signature) {
        const tracked = this.ensureStep(
          idx >= 0 ? idx : Math.max(0, this.stepsByIndex.size - 1),
          "thought",
        );
        tracked.type = "thought";
        tracked.signature = delta.signature;
        return null;
      }

      if (delta.type === "thought_summary" && delta.content && idx >= 0) {
        const tracked = this.ensureStep(idx, "thought");
        tracked.type = "thought";
        const current = Array.isArray(tracked.summary) ? [...tracked.summary] : [];
        current.push(delta.content);
        tracked.summary = current;
        return null;
      }

      return null;
    }

    // Legacy compatibility: if a proxy attaches `.step` on `step.stop`, capture it safely
    if (eventType === "step.stop" && rawEvent.step) {
      if (rawEvent.step.error) {
        throw callbacks.onError(
          rawEvent.step.error,
          "A step in the Gemini response failed.",
        );
      }
      const idx =
        typeof rawEvent.index === "number"
          ? rawEvent.index
          : this.stepsByIndex.size;
      const tracked = this.ensureStep(idx, rawEvent.step.type ?? "unknown");
      this.mergeStepData(tracked, rawEvent.step);
      return null;
    }

    if (eventType === "interaction.completed" && rawEvent.interaction) {
      this.sawCompletedEvent = true;
      const interaction = rawEvent.interaction;
      const status =
        typeof interaction.status === "string"
          ? interaction.status.toLowerCase()
          : "";

      if (interaction.error) {
        throw callbacks.onError(
          interaction.error,
          "Gemini interaction failed before completing.",
        );
      }
      if (
        status === "failed" ||
        status === "cancelled" ||
        status === "incomplete"
      ) {
        throw callbacks.onBadStatus(status);
      }

      if (Array.isArray(interaction.steps)) {
        for (const step of interaction.steps) {
          if (step.error) {
            throw callbacks.onError(
              step.error,
              "A step in the Gemini interaction failed.",
            );
          }
          if (step.type === "function_call") {
            this.mergeCompletedCall(step);
          } else if (step.type === "thought") {
            this.mergeCompletedThought(step);
          } else if (step.type === "model_output") {
            this.fallbackOutputText += extractTextFromModelOutputStep(step);
          }
        }
      }
    }

    return null;
  }

  public finalize(): StreamAccumulatorResult {
    const orderedSteps = Array.from(this.stepsByIndex.values()).sort(
      (a, b) => a.index - b.index,
    );

    const thoughtSteps: ThoughtStepOut[] = [];
    const seenThoughtSigs = new Set<string>();
    const toolCalls: FunctionCallStep[] = [];
    const seenCallIds = new Set<string>();
    let malformedToolArgsCount = 0;

    for (const step of orderedSteps) {
      if (step.type === "thought" && step.signature) {
        if (!seenThoughtSigs.has(step.signature)) {
          seenThoughtSigs.add(step.signature);
          thoughtSteps.push({
            type: "thought",
            signature: step.signature,
            ...(Array.isArray(step.summary) && step.summary.length > 0
              ? { summary: step.summary }
              : {}),
          });
        }
        continue;
      }

      if (step.type === "function_call" && step.name) {
        const id = step.id || `call_${toolCalls.length + 1}_${step.name}`;
        if (seenCallIds.has(id)) continue;
        seenCallIds.add(id);

        let args: Record<string, unknown> = {};
        if (step.argumentsObj && Object.keys(step.argumentsObj).length > 0) {
          args = step.argumentsObj;
        } else if (step.argumentsRaw.trim()) {
          const parsed = parseArgumentsObject(step.argumentsRaw);
          if (Object.keys(parsed).length === 0) {
            // Check whether raw was genuinely "{}" vs malformed JSON
            const stripped = step.argumentsRaw.replace(/\s+/g, "");
            if (stripped !== "{}") {
              malformedToolArgsCount += 1;
            }
          }
          args = parsed;
        }

        toolCalls.push({ id, name: step.name, arguments: args });
      }
    }

    for (const thought of this.fallbackThoughtsBySig.values()) {
      if (thought.signature && !seenThoughtSigs.has(thought.signature)) {
        seenThoughtSigs.add(thought.signature);
        thoughtSteps.push(thought);
      }
    }

    for (const call of this.fallbackCallsById.values()) {
      if (!seenCallIds.has(call.id)) {
        seenCallIds.add(call.id);
        toolCalls.push(call);
      }
    }

    return {
      sawCompletedEvent: this.sawCompletedEvent,
      roundText: this.roundText,
      fallbackOutputText: this.fallbackOutputText,
      thoughtSteps,
      toolCalls,
      malformedToolArgsCount,
    };
  }
}
