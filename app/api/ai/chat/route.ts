import crypto from "node:crypto";
import { NextResponse } from "next/server";
import type { GoogleGenAI } from "@google/genai";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  getAiToolLabel,
  isAiResponseStyle,
  normalizeAiModel,
  type AiExecutedToolMeta,
  type AiPendingAction,
  type AiResponseStyle,
  type AllowedAiModel,
} from "@/lib/ai/config";
import {
  buildSystemInstruction,
  getSafeGerminiErrorDetails,
  hasChatGeminiConfig,
  mapGeminiError,
  recordGerminiStreamTelemetry,
  runWithChatGerminiFailover,
} from "@/lib/ai/gemini-server";
import { GerminiPoolError } from "@/lib/ai/germini-manager";
import {
  createToolRequestCache,
  executeBuzaidTool,
  getBuzaidTools,
} from "@/lib/ai/tools";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";
import { extractConversationContext } from "@/lib/ai/schema-map";
import {
  compactConversationHistory,
  sanitizeUserText,
} from "@/lib/ai/validation";

/**
 * BuzAid ChatPage API route — powered by Gemini (@google/genai Interactions API).
 *
 * Key allocation guarantee:
 * - Strictly uses KEY 1 (GERMINI_API_KEY) and KEY 2 (GERMINI_API_KEY2) ONLY.
 * - Never touches KEY 3 (GERMINI_API_KEY3), which is reserved exclusively for AI Search.
 */

const MAX_TOOL_ROUNDS = 6;
const ROUND_TIMEOUT_MS = 28_000;
const REQUEST_DEADLINE_MS = 55_000;
const HEARTBEAT_INTERVAL_MS = 8_000;
const TEXT_ENCODER = new TextEncoder();

type StreamStepLike = {
  type?: string;
  id?: string;
  name?: string;
  arguments?: unknown;
  signature?: string;
  content?: Array<{ type?: string; text?: string }>;
  error?: unknown;
};

type FunctionCallStep = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  signature?: string;
};

type InteractionStreamEvent = {
  event_type?: string;
  delta?: {
    type?: string;
    text?: string;
    id?: string;
    name?: string;
    arguments?: unknown;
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

function createRequestId(): string {
  try {
    return crypto.randomUUID().slice(0, 8);
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }
}

function sseEvent(event: string, data: unknown): Uint8Array {
  return TEXT_ENCODER.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function sseHeartbeat(): Uint8Array {
  return TEXT_ENCODER.encode(": keepalive\n\n");
}

function isSimpleGreetingOrAck(message: string): boolean {
  const normalized = message.trim().toLowerCase().replace(/[.!?,]+$/g, "");
  if (normalized.length > 32) return false;
  return /^(hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|ok|okay|yo|how are you)$/.test(
    normalized,
  );
}

function isComplexAnalyticalQuestion(message: string): boolean {
  const lower = message.toLowerCase();
  return /\b(compar|analy|trend|forecast|profit|margin|why|diagnos|recommend|strateg|summary|summarise|summarize|report|breakdown|last month|this month|quarter|year|debt.*payment|worst|best|top|busiest)\b/.test(
    lower,
  );
}

function resolveThinkingLevel(
  model: AllowedAiModel,
  message: string,
): "minimal" | "low" | "medium" {
  if (model === "gemini-3.5-flash-lite") {
    return "minimal";
  }
  if (model === "gemini-4-hydrogen") {
    return isComplexAnalyticalQuestion(message) ? "medium" : "low";
  }
  // gemini-helium
  if (isSimpleGreetingOrAck(message)) return "minimal";
  return isComplexAnalyticalQuestion(message) ? "medium" : "low";
}

function parseArgumentsObject(raw: unknown): Record<string, unknown> {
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

function toUpstreamError(rawError: unknown, fallbackMessage: string): Error {
  if (rawError instanceof Error) return rawError;
  if (rawError && typeof rawError === "object") {
    const rec = rawError as Record<string, unknown>;
    const message =
      typeof rec.message === "string" && rec.message.trim()
        ? rec.message.trim()
        : fallbackMessage;
    const err = new Error(message) as Error & {
      status?: number;
      code?: string | number;
      providerStatus?: string;
    };
    err.name =
      typeof rec.name === "string" && rec.name.trim()
        ? rec.name.trim()
        : "GeminiUpstreamError";

    if (typeof rec.status === "number" && Number.isFinite(rec.status)) {
      err.status = rec.status;
    } else if (typeof rec.status === "string" && rec.status.trim()) {
      err.providerStatus = rec.status.trim();
    }

    if (typeof rec.code === "number" && Number.isFinite(rec.code)) {
      err.code = rec.code;
      if (err.status === undefined && rec.code >= 100 && rec.code <= 599) {
        err.status = rec.code;
      }
    } else if (typeof rec.code === "string" && rec.code.trim()) {
      err.code = rec.code.trim();
    }

    return err;
  }
  return new Error(
    typeof rawError === "string" && rawError.trim()
      ? rawError.trim()
      : fallbackMessage,
  );
}

function createStreamError(message: string): Error {
  const err = new Error(message);
  err.name = "GerminiStreamError";
  return err;
}

function buildInitialInputSteps(
  recentTurns: Array<{ role: "user" | "assistant"; content: string }>,
  currentMessage: string,
): Array<Record<string, unknown>> {
  const steps: Array<Record<string, unknown>> = [];
  for (const turn of recentTurns) {
    if (!turn.content.trim()) continue;
    if (turn.role === "user") {
      steps.push({
        type: "user_input",
        content: [{ type: "text", text: turn.content }],
      });
    } else {
      steps.push({
        type: "model_output",
        content: [{ type: "text", text: turn.content }],
      });
    }
  }
  steps.push({
    type: "user_input",
    content: [{ type: "text", text: currentMessage }],
  });
  return steps;
}

function collectFunctionCallStep(
  target: Map<string, FunctionCallStep>,
  step: StreamStepLike,
): void {
  if (step.type !== "function_call") return;
  const name = typeof step.name === "string" ? step.name.trim() : "";
  if (!name) return;
  const id =
    typeof step.id === "string" && step.id.trim()
      ? step.id.trim()
      : `call_${target.size + 1}_${name}`;
  const existing = target.get(id);
  const parsedArgs = parseArgumentsObject(step.arguments);
  target.set(id, {
    id,
    name,
    arguments:
      Object.keys(parsedArgs).length > 0 ? parsedArgs : (existing?.arguments ?? {}),
    ...(typeof step.signature === "string" && step.signature
      ? { signature: step.signature }
      : existing?.signature
        ? { signature: existing.signature }
        : {}),
  });
}

function extractTextFromModelOutputStep(step: StreamStepLike): string {
  if (step.type !== "model_output" || !Array.isArray(step.content)) return "";
  let text = "";
  for (const part of step.content) {
    if (part?.type === "text" && typeof part.text === "string") {
      text += part.text;
    }
  }
  return text;
}

export async function POST(request: Request) {
  const requestStart = Date.now();
  const requestId = createRequestId();

  console.info("[BuzaidAI] chat_start", { requestId, provider: "gemini" });

  // Authenticate once and parse JSON body in parallel to cut initial latency
  const authStart = Date.now();
  const [auth, rawBodyResult] = await Promise.all([
    requireBusinessOwner(),
    request
      .json()
      .then((value) => ({ ok: true as const, value }))
      .catch(() => ({ ok: false as const })),
  ]);
  const authMs = Math.max(0, Date.now() - authStart);

  if (!auth.ok) {
    console.info("[BuzaidAI] chat_complete", {
      requestId,
      provider: "gemini",
      status: "auth_rejected",
      authMs,
      totalMs: Math.max(0, Date.now() - requestStart),
    });
    return auth.response;
  }

  if (!rawBodyResult.ok) {
    return NextResponse.json(
      { error: "Please send a valid JSON request.", requestId },
      { status: 400 },
    );
  }

  const body = rawBodyResult.value;
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Please send a valid message request.", requestId },
      { status: 400 },
    );
  }

  const record = body as Record<string, unknown>;
  const message = sanitizeUserText(record.message, 2000);
  if (!message) {
    return NextResponse.json(
      { error: "Please enter a question or request for BuzAid ai.", requestId },
      { status: 400 },
    );
  }

  // Strictly check ONLY ChatPage keys (KEY 1 / KEY 2) — never KEY 3 (AI Search)
  if (!hasChatGeminiConfig()) {
    console.warn("[BuzaidAI] chat_complete", {
      requestId,
      provider: "gemini",
      status: "not_configured",
      totalMs: Math.max(0, Date.now() - requestStart),
    });
    return NextResponse.json(
      {
        error:
          "BuzAid ai is not configured yet. Add GERMINI_API_KEY (and optional fallback GERMINI_API_KEY2) in your server environment variables.",
        category: "not_configured",
        errorKind: "error",
        retryable: false,
        requestId,
      },
      { status: 503 },
    );
  }

  const { recentTurns, earlierSummary } = compactConversationHistory(record.history);
  const model = normalizeAiModel(record.model);
  const responseStyle: AiResponseStyle = isAiResponseStyle(record.responseStyle)
    ? record.responseStyle
    : "balanced";
  const thinkingLevel = resolveThinkingLevel(model, message);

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
  const tools = getBuzaidTools({ customerMessageMonitoring });
  const systemInstruction = buildSystemInstruction({
    project: auth.context.project,
    userName,
    responseStyle,
    conversationContext,
    earlierSummary,
    customerMessageMonitoring,
  });

  // Stateless multi-turn input steps (compatible with store: false)
  const inputSteps = buildInitialInputSteps(recentTurns, message);
  const deadlineAtMs = requestStart + REQUEST_DEADLINE_MS;

  const serverTimingHeader = [
    `auth;dur=${authMs}`,
    `settings;dur=${settingsMs}`,
  ].join(", ");

  const requestController = new AbortController();
  let streamClosed = false;

  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      streamClosed = true;
      requestController.abort(new Error("CLIENT_DISCONNECTED"));
    },
    async start(controller) {
      const toolsUsed: AiExecutedToolMeta[] = [];
      const pendingActions: AiPendingAction[] = [];
      let clientDisconnected = request.signal.aborted;
      let totalToolMs = 0;
      let totalProviderMs = 0;
      let ttftMs: number | null = null;
      let streamedAnyText = false;
      let accumulatedText = "";
      let lastKeyUsed = "";
      let finalStatus = "unknown";
      let sharedQuotaSuspected = false;

      const onClientAbort = () => {
        clientDisconnected = true;
        requestController.abort(new Error("CLIENT_DISCONNECTED"));
      };
      request.signal.addEventListener("abort", onClientAbort, { once: true });

      const safeEnqueue = (chunk: Uint8Array): boolean => {
        if (clientDisconnected || streamClosed) return false;
        try {
          controller.enqueue(chunk);
          return true;
        } catch {
          clientDisconnected = true;
          streamClosed = true;
          requestController.abort(new Error("CLIENT_DISCONNECTED"));
          return false;
        }
      };

      const heartbeatTimer = setInterval(() => {
        safeEnqueue(sseHeartbeat());
      }, HEARTBEAT_INTERVAL_MS);

      try {
        safeEnqueue(
          sseEvent("status", {
            label: "Thinking through your request…",
            requestId,
          }),
        );

        const requestCache = createToolRequestCache();

        for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
          if (clientDisconnected) break;

          let emittedTextThisRound = false;
          let streamedRoundText = false;

          const { value: roundResult, meta } = await runWithChatGerminiFailover({
            feature: "business_chat",
            timeoutMs: ROUND_TIMEOUT_MS,
            deadlineAtMs,
            signal: requestController.signal,
            canFailover: () => !streamedRoundText && !streamedAnyText,
            onAttemptEvent: (evt) => {
              if (evt.sharedQuotaSuspected) sharedQuotaSuspected = true;
              if (evt.outcome === "start") {
                console.info("[BuzaidAI] provider_attempt_start", {
                  requestId,
                  provider: "gemini",
                  keyId: evt.keyId,
                  attempt: evt.attempt,
                  model,
                  thinkingLevel,
                  round: round + 1,
                });
              } else if (evt.outcome === "failover" || evt.outcome === "failure" || evt.outcome === "timeout") {
                console.warn("[BuzaidAI] provider_attempt_error", {
                  requestId,
                  provider: "gemini",
                  keyId: evt.keyId,
                  attempt: evt.attempt,
                  outcome: evt.outcome,
                  category: evt.category,
                  httpStatus: evt.httpStatus,
                  errorName: evt.errorName,
                  errorCode: evt.errorCode,
                  diagnosticMessage: evt.diagnosticMessage,
                  sharedQuotaSuspected: evt.sharedQuotaSuspected === true,
                });
              }
            },
            operation: async (client: GoogleGenAI, { signal: attemptSignal }) => {
              const callMap = new Map<string, FunctionCallStep>();
              let sawCompletedEvent = false;
              let roundText = "";
              let fallbackOutputText = "";

              const emitDelta = (deltaText: string) => {
                if (clientDisconnected || streamClosed || !deltaText) return;
                const prefix =
                  !emittedTextThisRound &&
                  accumulatedText.length > 0 &&
                  !accumulatedText.endsWith("\n")
                    ? "\n\n"
                    : "";
                const chunk = prefix + deltaText;
                if (ttftMs === null) {
                  ttftMs = Math.max(0, Date.now() - requestStart);
                }
                emittedTextThisRound = true;
                streamedRoundText = true;
                streamedAnyText = true;
                roundText += deltaText;
                accumulatedText += chunk;
                safeEnqueue(sseEvent("delta", { text: chunk }));
              };

              try {
                const interactionStream = await client.interactions.create(
                  {
                    model,
                    input: inputSteps as never,
                    system_instruction: systemInstruction,
                    tools: tools as never,
                    generation_config: {
                      thinking_level: thinkingLevel,
                    },
                    stream: true,
                    store: false,
                  },
                  { signal: attemptSignal },
                );

                for await (const rawEvent of interactionStream as AsyncIterable<InteractionStreamEvent>) {
                  if (clientDisconnected || attemptSignal.aborted) break;
                  if (!rawEvent || typeof rawEvent !== "object") continue;

                  const eventType = rawEvent.event_type;

                  if (eventType === "error" || rawEvent.error) {
                    throw toUpstreamError(
                      rawEvent.error,
                      "Gemini reported an error during the response stream.",
                    );
                  }

                  if (eventType === "step.delta") {
                    const delta = rawEvent.delta;
                    if (delta?.type === "text" && typeof delta.text === "string") {
                      emitDelta(delta.text);
                    }
                    continue;
                  }

                  if (eventType === "step.stop" && rawEvent.step) {
                    if (rawEvent.step.error) {
                      throw toUpstreamError(
                        rawEvent.step.error,
                        "A step in the Gemini response failed.",
                      );
                    }
                    if (rawEvent.step.type === "function_call") {
                      collectFunctionCallStep(callMap, rawEvent.step);
                    }
                    continue;
                  }

                  if (eventType === "interaction.completed" && rawEvent.interaction) {
                    sawCompletedEvent = true;
                    const interaction = rawEvent.interaction;
                    const status =
                      typeof interaction.status === "string"
                        ? interaction.status.toLowerCase()
                        : "";

                    if (interaction.error) {
                      throw toUpstreamError(
                        interaction.error,
                        "Gemini interaction failed before completing.",
                      );
                    }
                    if (status === "failed" || status === "cancelled" || status === "incomplete") {
                      throw createStreamError(
                        `Stream ended with interaction status: ${status}`,
                      );
                    }

                    if (Array.isArray(interaction.steps)) {
                      for (const step of interaction.steps) {
                        if (step.error) {
                          throw toUpstreamError(
                            step.error,
                            "A step in the Gemini interaction failed.",
                          );
                        }
                        if (step.type === "function_call") {
                          collectFunctionCallStep(callMap, step);
                        } else if (step.type === "model_output") {
                          fallbackOutputText += extractTextFromModelOutputStep(step);
                        }
                      }
                    }
                  }
                }
              } catch (err) {
                if (streamedRoundText && err && typeof err === "object") {
                  (err as { __afterFirstToken?: boolean }).__afterFirstToken = true;
                }
                throw err;
              }

              // Some proxies may deliver complete model_output text only on interaction.completed
              if (!roundText && fallbackOutputText.trim()) {
                emitDelta(fallbackOutputText);
              }

              const toolCalls = Array.from(callMap.values());
              if (!clientDisconnected && !sawCompletedEvent && !roundText && toolCalls.length === 0) {
                throw createStreamError(
                  "Incomplete stream: Gemini stream ended before sending output or completion event.",
                );
              }

              return {
                roundText,
                toolCalls,
              };
            },
          });

          lastKeyUsed = meta.keyId;
          totalProviderMs += meta.latencyMs;

          console.info("[BuzaidAI] provider_attempt_ok", {
            requestId,
            provider: "gemini",
            keyId: meta.keyId,
            model,
            round: round + 1,
            latencyMs: meta.latencyMs,
            switched: meta.switched,
            toolCalls: roundResult.toolCalls.length,
          });

          if (clientDisconnected) break;

          if (roundResult.toolCalls.length === 0) {
            break;
          }

          if (roundResult.roundText.trim()) {
            inputSteps.push({
              type: "model_output",
              content: [{ type: "text", text: roundResult.roundText }],
            });
          }

          for (const call of roundResult.toolCalls) {
            inputSteps.push({
              type: "function_call",
              id: call.id,
              name: call.name,
              arguments: call.arguments,
              ...(call.signature ? { signature: call.signature } : {}),
            });
          }

          if (roundResult.toolCalls.length === 1) {
            const singleLabel = getAiToolLabel(roundResult.toolCalls[0].name);
            safeEnqueue(sseEvent("status", { label: `${singleLabel}…`, requestId }));
          } else {
            safeEnqueue(
              sseEvent("status", {
                label: `Checking ${roundResult.toolCalls.length} business sources…`,
                requestId,
              }),
            );
          }

          const toolStart = Date.now();
          const executed = await Promise.all(
            roundResult.toolCalls.map(async (call) => {
              const label = getAiToolLabel(call.name);
              const result = await executeBuzaidTool(
                call.name,
                call.arguments,
                auth.context,
                requestCache,
                {
                  customerMessageMonitoring,
                  signal: requestController.signal,
                  requestId,
                },
              );
              return { call, label, result };
            }),
          );
          totalToolMs += Math.max(0, Date.now() - toolStart);

          if (clientDisconnected) break;

          for (const { call, label, result } of executed) {
            const toolMeta: AiExecutedToolMeta = {
              name: call.name,
              label,
              status: result.status,
            };
            toolsUsed.push(toolMeta);
            safeEnqueue(sseEvent("tool", toolMeta));

            if (result.pendingAction) {
              pendingActions.push(result.pendingAction);
              safeEnqueue(sseEvent("pending_action", result.pendingAction));
            }

            inputSteps.push({
              type: "function_result",
              call_id: call.id,
              name: call.name,
              result: JSON.stringify(result.output),
            });
          }

          safeEnqueue(
            sseEvent("status", {
              label: "Preparing your answer…",
              requestId,
            }),
          );
        }

        if (clientDisconnected) {
          finalStatus = "client_disconnected";
          return;
        }

        let finalAnswer = accumulatedText.trim();
        if (!finalAnswer) {
          if (pendingActions.length > 0) {
            finalAnswer =
              "I have prepared a confirmation card below. Please review the details and click **Confirm & save** to apply this change.";
            safeEnqueue(sseEvent("delta", { text: finalAnswer }));
          } else {
            finalStatus = "empty_response";
            safeEnqueue(
              sseEvent("error", {
                message:
                  "I checked your business data, but didn't receive a complete answer right now. Please tap Retry to try again.",
                status: 502,
                category: "stream_error",
                errorKind: "error",
                retryable: true,
                partial: false,
                requestId,
              }),
            );
            return;
          }
        }

        finalStatus = "ok";
        const totalMs = Math.max(0, Date.now() - requestStart);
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
            requestId,
            metrics: {
              authMs,
              settingsMs,
              providerMs: totalProviderMs,
              ttftMs: ttftMs ?? totalMs,
              toolMs: totalToolMs,
              totalMs,
              streamed: streamedAnyText,
            },
          }),
        );
      } catch (error) {
        if (clientDisconnected) {
          finalStatus = "client_disconnected";
          return;
        }

        const safeDetails = getSafeGerminiErrorDetails(error);
        const mapped = mapGeminiError(error);
        const poolSharedQuota =
          error instanceof GerminiPoolError && error.sharedQuotaSuspected;
        if (poolSharedQuota) sharedQuotaSuspected = true;

        finalStatus =
          mapped.category === "timeout" ? "timeout" : `error:${mapped.category}`;

        console.error("[BuzaidAI] chat_error", {
          requestId,
          provider: "gemini",
          keyId: lastKeyUsed || undefined,
          model,
          category: mapped.category,
          httpStatus: safeDetails.httpStatus ?? mapped.status,
          errorName: safeDetails.errorName,
          errorCode: safeDetails.errorCode,
          causeName: safeDetails.causeName,
          causeCode: safeDetails.causeCode,
          diagnosticMessage: safeDetails.redactedMessage,
          sharedQuotaSuspected,
          streamed: streamedAnyText,
        });

        const isLimitError =
          mapped.category === "quota" || mapped.category === "rate_limit";

        safeEnqueue(
          sseEvent("error", {
            message: mapped.message,
            status: mapped.status,
            category: mapped.category,
            errorKind: isLimitError
              ? "limit"
              : mapped.category === "timeout"
                ? "timeout"
                : mapped.category === "stream_error" || streamedAnyText
                  ? "interrupted"
                  : "error",
            retryable: mapped.retryable,
            partial: streamedAnyText,
            requestId,
            ...(mapped.resetAt ? { resetAt: mapped.resetAt } : {}),
            ...(mapped.resetSource ? { resetSource: mapped.resetSource } : {}),
            ...(typeof mapped.retryAfterSeconds === "number"
              ? { retryAfterSeconds: mapped.retryAfterSeconds }
              : {}),
            ...(sharedQuotaSuspected ? { sharedQuotaSuspected: true } : {}),
          }),
        );
      } finally {
        clearInterval(heartbeatTimer);
        request.signal.removeEventListener("abort", onClientAbort);

        console.info("[BuzaidAI] chat_complete", {
          requestId,
          provider: "gemini",
          status: finalStatus,
          authMs,
          settingsMs,
          providerMs: totalProviderMs,
          toolMs: totalToolMs,
          toolCount: toolsUsed.length,
          ttftMs,
          totalMs: Math.max(0, Date.now() - requestStart),
          streamed: streamedAnyText,
          ...(sharedQuotaSuspected ? { sharedQuotaSuspected: true } : {}),
        });

        if (!streamClosed) {
          streamClosed = true;
          try {
            controller.close();
          } catch {
            // Stream already closed
          }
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
      "X-Request-Id": requestId,
      "Server-Timing": serverTimingHeader,
    },
  });
}
