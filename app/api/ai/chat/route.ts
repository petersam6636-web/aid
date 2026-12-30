import { NextResponse } from "next/server";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  getAiToolLabel,
  isAiResponseStyle,
  normalizeAiModel,
  type AiExecutedToolMeta,
  type AiPendingAction,
  type AiResponseStyle,
} from "@/lib/ai/config";
import {
  buildSystemInstruction,
  getDefaultGeminiModel,
  getFriendlyGeminiError,
  hasGeminiConfig,
  recordGerminiStreamTelemetry,
  runWithGerminiFailover,
} from "@/lib/ai/gemini-server";
import {
  createToolRequestCache,
  executeBuzaidTool,
  getBuzaidTools,
} from "@/lib/ai/tools";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";
import {
  extractConversationContext,
  isComplexAnalyticalQuestion,
} from "@/lib/ai/schema-map";
import {
  compactConversationHistory,
  sanitizeUserText,
} from "@/lib/ai/validation";

const MAX_TOOL_ROUNDS = 6;
const TEXT_ENCODER = new TextEncoder();

function sseEvent(event: string, data: unknown): Uint8Array {
  return TEXT_ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

type StreamedStepEntry = {
  index: number;
  step: Record<string, unknown>;
  argsBuffer: string;
  textBuffer: string;
  thoughtSignature: string;
};

function parseFunctionArguments(
  existing: unknown,
  argsBuffer: string,
): Record<string, unknown> {
  const trimmed = argsBuffer.trim();
  if (trimmed) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fall back to existing object from step.start / interaction.completed
    }
  }
  if (existing && typeof existing === "object" && !Array.isArray(existing)) {
    return existing as Record<string, unknown>;
  }
  return {};
}

function finalizeStreamedSteps(
  stepMap: Map<number, StreamedStepEntry>,
  completedSteps: Array<Record<string, unknown>> | null,
): Array<Record<string, unknown>> {
  if (completedSteps && completedSteps.length > 0) {
    const hasUsefulContent = completedSteps.some(
      (s) => s.type === "function_call" || s.type === "thought" || s.type === "model_output",
    );
    if (hasUsefulContent) {
      return completedSteps;
    }
  }

  return Array.from(stepMap.values())
    .sort((a, b) => a.index - b.index)
    .map((entry) => {
      const step = { ...entry.step };
      if (step.type === "function_call") {
        step.arguments = parseFunctionArguments(step.arguments, entry.argsBuffer);
      } else if (step.type === "thought" && entry.thoughtSignature && !step.signature) {
        step.signature = entry.thoughtSignature;
      } else if (step.type === "model_output" && entry.textBuffer) {
        step.content = [{ type: "text", text: entry.textBuffer }];
      }
      return step;
    });
}

function toUpstreamError(rawError: unknown): Error & { status?: number } {
  const record =
    rawError && typeof rawError === "object"
      ? (rawError as Record<string, unknown>)
      : {};
  const msg =
    typeof record.message === "string"
      ? record.message
      : typeof rawError === "string"
        ? rawError
        : "GERMINI upstream stream error";
  const err = new Error(msg) as Error & { status?: number };
  if (typeof record.status === "number") {
    err.status = record.status;
  } else if (typeof record.code === "number") {
    err.status = record.code;
  }
  return err;
}

export async function POST(request: Request) {
  const requestStart = Date.now();

  const authStart = Date.now();
  const auth = await requireBusinessOwner();
  const authMs = Math.max(0, Date.now() - authStart);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please send a valid JSON request." },
      { status: 400 },
    );
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Please send a valid message request." },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const message = sanitizeUserText(record.message, 2000);
  if (!message) {
    return NextResponse.json(
      { error: "Please enter a question or request for BuzAid ai." },
      { status: 400 },
    );
  }

  if (!hasGeminiConfig()) {
    return NextResponse.json(
      {
        error:
          "BuzAid ai is not connected yet because no GERMINI_API_KEY is configured on the server. Add GERMINI_API_KEY (and optional backups GERMINI_API_KEY2–GERMINI_API_KEY7) in your deployment environment variables or Settings > Secrets.",
      },
      { status: 503 },
    );
  }

  const { recentTurns, earlierSummary } = compactConversationHistory(record.history);
  const model = record.model
    ? normalizeAiModel(record.model)
    : getDefaultGeminiModel();
  const responseStyle: AiResponseStyle = isAiResponseStyle(record.responseStyle)
    ? record.responseStyle
    : "balanced";

  const settingsStart = Date.now();
  const serverMonitoring = await getServerCustomerMessageMonitoring(auth.context);
  const settingsMs = Math.max(0, Date.now() - settingsStart);
  const customerMessageMonitoring = serverMonitoring.persistedInDatabase
    ? serverMonitoring.customerMessageMonitoring
    : record.customerMessageMonitoring === true;

  const userName =
    auth.context.role.user_name?.trim() ||
    auth.context.user.email?.split("@")[0] ||
    "Owner";
  const conversationContext = extractConversationContext(recentTurns);
  const needsDeeperReasoning = isComplexAnalyticalQuestion(message);
  const activeTools = getBuzaidTools({ customerMessageMonitoring });
  const systemInstruction = buildSystemInstruction({
    project: auth.context.project,
    userName,
    responseStyle,
    conversationContext,
    earlierSummary,
    customerMessageMonitoring,
  });

  // Build stateless multi-turn input steps (compact recent turns + optional earlier summary)
  type InteractionInputStep = Record<string, unknown>;
  const conversationSteps: InteractionInputStep[] = [
    ...recentTurns.map((turn) =>
      turn.role === "user"
        ? {
            type: "user_input",
            content: [{ type: "text", text: turn.content }],
          }
        : {
            type: "model_output",
            content: [{ type: "text", text: turn.content }],
          },
    ),
    {
      type: "user_input",
      content: [{ type: "text", text: message }],
    },
  ];

  const serverTimingHeader = [
    `auth;dur=${authMs}`,
    `settings;dur=${settingsMs}`,
  ].join(", ");

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const toolsUsed: AiExecutedToolMeta[] = [];
      const pendingActions: AiPendingAction[] = [];
      let clientDisconnected = request.signal.aborted;
      let totalToolMs = 0;
      let ttftMs: number | null = null;
      let lastKeyId: string | null = null;
      let anySwitched = false;
      let streamedAnyText = false;
      let accumulatedText = "";

      const onAbort = () => {
        clientDisconnected = true;
      };
      request.signal.addEventListener("abort", onAbort, { once: true });

      const safeEnqueue = (chunk: Uint8Array): boolean => {
        if (clientDisconnected) return false;
        try {
          controller.enqueue(chunk);
          return true;
        } catch {
          clientDisconnected = true;
          return false;
        }
      };

      try {
        safeEnqueue(
          sseEvent("status", {
            label: "Thinking through your request…",
          }),
        );

        const requestCache = createToolRequestCache();
        const thinkingLevel =
          model === "gemini-3.5-flash-lite"
            ? "minimal"
            : needsDeeperReasoning
              ? "medium"
              : "low";

        for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
          if (clientDisconnected) break;

          let emittedTextThisRound = false;
          let roundText = "";
          let finalizedSteps: Array<Record<string, unknown>> = [];

          // Only wrap opening/reading the stateless model call before text is emitted.
          // Tool/DB side effects ALWAYS execute outside failover so writes never duplicate.
          const { value: roundOutcome, meta } = await runWithGerminiFailover({
            feature: "business_chat",
            timeoutMs: 25_000,
            canFailover: () => !emittedTextThisRound,
            operation: async (client) => {
              const stepMap = new Map<number, StreamedStepEntry>();
              let completedSteps: Array<Record<string, unknown>> | null = null;
              let textThisAttempt = "";
              let localEmitted = false;

              const eventStream = await client.interactions.create({
                model,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                input: conversationSteps as any,
                system_instruction: systemInstruction,
                tools: activeTools,
                generation_config: {
                  thinking_level: thinkingLevel,
                },
                stream: true,
                store: false,
              });

              for await (const rawEvent of eventStream) {
                if (clientDisconnected) break;
                const event = rawEvent as unknown as Record<string, unknown>;
                const eventType = event.event_type;

                if (eventType === "error") {
                  const err = toUpstreamError(event.error);
                  if (localEmitted) {
                    // Already sent tokens to user; signal clean interruption without duplicating.
                    throw Object.assign(err, { __afterFirstToken: true });
                  }
                  throw err;
                }

                if (eventType === "step.start") {
                  const idx = typeof event.index === "number" ? event.index : stepMap.size;
                  const stepObj =
                    event.step && typeof event.step === "object"
                      ? ({ ...(event.step as Record<string, unknown>) })
                      : {};
                  stepMap.set(idx, {
                    index: idx,
                    step: stepObj,
                    argsBuffer: "",
                    textBuffer: "",
                    thoughtSignature:
                      typeof stepObj.signature === "string" ? stepObj.signature : "",
                  });
                  continue;
                }

                if (eventType === "step.delta") {
                  const idx = typeof event.index === "number" ? event.index : 0;
                  const delta =
                    event.delta && typeof event.delta === "object"
                      ? (event.delta as Record<string, unknown>)
                      : null;
                  if (!delta) continue;

                  let entry = stepMap.get(idx);
                  if (!entry) {
                    entry = {
                      index: idx,
                      step: { type: delta.type === "arguments_delta" ? "function_call" : "model_output" },
                      argsBuffer: "",
                      textBuffer: "",
                      thoughtSignature: "",
                    };
                    stepMap.set(idx, entry);
                  }

                  if (delta.type === "text" && typeof delta.text === "string" && delta.text.length > 0) {
                    const prefix =
                      !localEmitted && accumulatedText.length > 0 && !accumulatedText.endsWith("\n")
                        ? "\n\n"
                        : "";
                    const chunk = prefix + delta.text;
                    entry.textBuffer += delta.text;
                    textThisAttempt += chunk;
                    if (ttftMs === null) {
                      ttftMs = Math.max(0, Date.now() - requestStart);
                    }
                    localEmitted = true;
                    emittedTextThisRound = true;
                    streamedAnyText = true;
                    safeEnqueue(sseEvent("delta", { text: chunk }));
                  } else if (
                    delta.type === "arguments_delta" &&
                    typeof delta.arguments === "string"
                  ) {
                    entry.argsBuffer += delta.arguments;
                  } else if (
                    delta.type === "thought_signature" &&
                    typeof delta.signature === "string"
                  ) {
                    entry.thoughtSignature = delta.signature;
                  }
                  continue;
                }

                if (eventType === "interaction.completed") {
                  const interaction =
                    event.interaction && typeof event.interaction === "object"
                      ? (event.interaction as Record<string, unknown>)
                      : null;
                  if (interaction && Array.isArray(interaction.steps)) {
                    completedSteps = interaction.steps as Array<Record<string, unknown>>;
                  }
                }
              }

              return {
                steps: finalizeStreamedSteps(stepMap, completedSteps),
                text: textThisAttempt,
                emittedText: localEmitted,
              };
            },
          });

          lastKeyId = meta.keyId;
          if (meta.switched) anySwitched = true;
          roundText = roundOutcome.text;
          finalizedSteps = roundOutcome.steps;
          if (roundText) {
            accumulatedText += roundText;
          }

          if (clientDisconnected) break;

          const functionCalls = finalizedSteps.filter(
            (step) => step.type === "function_call",
          );

          if (functionCalls.length === 0) {
            // Fallback in case the completed interaction returned output_text without step.delta chunks
            if (!emittedTextThisRound && !accumulatedText) {
              const recoveredText = finalizedSteps
                .filter((s) => s.type === "model_output")
                .flatMap((s) => (Array.isArray(s.content) ? s.content : []))
                .filter(
                  (block): block is { type: string; text: string } =>
                    typeof block === "object" &&
                    block !== null &&
                    (block as Record<string, unknown>).type === "text" &&
                    typeof (block as Record<string, unknown>).text === "string",
                )
                .map((block) => block.text)
                .join("")
                .trim();
              if (recoveredText) {
                accumulatedText = recoveredText;
                if (ttftMs === null) {
                  ttftMs = Math.max(0, Date.now() - requestStart);
                }
                streamedAnyText = true;
                safeEnqueue(sseEvent("delta", { text: recoveredText }));
              }
            }
            break;
          }

          // Preserve all model steps (including thought signatures & tool calls)
          conversationSteps.push(...finalizedSteps);

          if (functionCalls.length === 1) {
            const singleLabel = getAiToolLabel(
              typeof functionCalls[0].name === "string"
                ? functionCalls[0].name
                : "",
            );
            safeEnqueue(sseEvent("status", { label: `${singleLabel}…` }));
          } else {
            safeEnqueue(
              sseEvent("status", {
                label: `Checking ${functionCalls.length} business sources…`,
              }),
            );
          }

          const toolStart = Date.now();
          const executed = await Promise.all(
            functionCalls.map(async (call) => {
              const callId = typeof call.id === "string" ? call.id : "";
              const callName = typeof call.name === "string" ? call.name : "";
              const label = getAiToolLabel(callName);
              const result = await executeBuzaidTool(
                callName,
                call.arguments,
                auth.context,
                requestCache,
                { customerMessageMonitoring },
              );
              return { callId, callName, label, result };
            }),
          );
          totalToolMs += Math.max(0, Date.now() - toolStart);

          const resultSteps: InteractionInputStep[] = [];
          for (const { callId, callName, label, result } of executed) {
            const toolMeta: AiExecutedToolMeta = {
              name: callName,
              label,
              status: result.status,
            };
            toolsUsed.push(toolMeta);
            safeEnqueue(sseEvent("tool", toolMeta));

            if (result.pendingAction) {
              pendingActions.push(result.pendingAction);
              safeEnqueue(sseEvent("pending_action", result.pendingAction));
            }

            resultSteps.push({
              type: "function_result",
              call_id: callId,
              name: callName,
              result: JSON.stringify(result.output),
            });
          }

          conversationSteps.push(...resultSteps);

          safeEnqueue(
            sseEvent("status", {
              label: "Preparing your answer…",
            }),
          );
        }

        if (!clientDisconnected) {
          let finalAnswer = accumulatedText.trim();
          if (!finalAnswer) {
            finalAnswer =
              pendingActions.length > 0
                ? "I have prepared a confirmation card below. Please review the details and click **Confirm & save** to apply this change."
                : "I checked your business data, but I couldn't generate a full answer right now. Please try rephrasing your question.";
            safeEnqueue(sseEvent("delta", { text: finalAnswer }));
          }

          const totalMs = Math.max(0, Date.now() - requestStart);
          // Non-blocking metrics recording in the background
          queueMicrotask(() => {
            recordGerminiStreamTelemetry({
              ttftMs: ttftMs ?? totalMs,
              toolMs: totalToolMs,
              streamed: streamedAnyText,
            });
          });

          safeEnqueue(
            sseEvent("done", {
              content: finalAnswer,
              toolsUsed,
              pendingActions,
              model,
              metrics: {
                authMs,
                settingsMs,
                ttftMs: ttftMs ?? totalMs,
                toolMs: totalToolMs,
                totalMs,
                keyId: lastKeyId,
                switched: anySwitched,
                streamed: streamedAnyText,
              },
            }),
          );
        }
      } catch (error) {
        const mapped = getFriendlyGeminiError(error);
        if (!clientDisconnected) {
          safeEnqueue(
            sseEvent("error", {
              message: mapped.message,
              status: mapped.status,
              partial: streamedAnyText,
            }),
          );
        }
      } finally {
        request.signal.removeEventListener("abort", onAbort);
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      "Server-Timing": serverTimingHeader,
    },
  });
}
