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
  selectRelevantTools,
} from "@/lib/ai/tools";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";
import {
  extractConversationContext,
  isComplexAnalyticalQuestion,
} from "@/lib/ai/schema-map";
import { planBusinessQuery } from "@/lib/ai/intent-planner";
import { tryAnswerCreatorQuestionLocally } from "@/lib/ai/creator-profile";
import {
  InteractionsStreamAccumulator,
  type InteractionStreamEvent,
} from "@/lib/ai/stream-parser";
import {
  compactJsonForPrompt,
  mapWithConcurrencyLimit,
} from "@/lib/ai/business-cache";
import {
  compactConversationHistory,
  sanitizeUserText,
} from "@/lib/ai/validation";

/**
 * BuzAid ChatPage API route — powered by Gemini (@google/genai Interactions API).
 *
 * Key allocation guarantee:
 * - Strictly uses KEY 1 (GERMINI_API_KEY) ONLY for ChatPage testing.
 * - Never touches KEY 2 or KEY 3 (KEY 3 is reserved exclusively for AI Search).
 */

export const maxDuration = 120;

function readTimeoutEnv(
  envName: string,
  fallbackMs: number,
  minMs: number,
  maxMs: number,
): number {
  const raw = process.env[envName];
  if (!raw) return fallbackMs;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallbackMs;
  return Math.min(Math.max(parsed, minMs), maxMs);
}

const MAX_TOOL_ROUNDS = 6;
const ROUND_TIMEOUT_MS = readTimeoutEnv(
  "BUZAID_AI_ROUND_TIMEOUT_MS",
  60_000,
  15_000,
  120_000,
);
const TOOL_TIMEOUT_MS = readTimeoutEnv(
  "BUZAID_AI_TOOL_TIMEOUT_MS",
  30_000,
  5_000,
  60_000,
);
const REQUEST_DEADLINE_MS = readTimeoutEnv(
  "BUZAID_AI_REQUEST_DEADLINE_MS",
  120_000,
  30_000,
  240_000,
);
const HEARTBEAT_INTERVAL_MS = 8_000;
const TEXT_ENCODER = new TextEncoder();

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

function clampThinkingLevelForModel(
  model: AllowedAiModel,
  level: "minimal" | "low" | "medium",
): "minimal" | "low" | "medium" {
  if (model === "gemini-3.5-flash-lite") {
    return "minimal";
  }
  // gemini-4-hydrogen rejects "minimal" with 400
  if (model === "gemini-4-hydrogen" && level === "minimal") {
    return "low";
  }
  return level;
}

function resolveThinkingLevel(
  model: AllowedAiModel,
  message: string,
  round: number,
  plannedLevel?: "minimal" | "low" | "medium",
): "minimal" | "low" | "medium" {
  if (plannedLevel && round === 0) {
    return clampThinkingLevelForModel(model, plannedLevel);
  }
  if (model === "gemini-3.5-flash-lite") {
    return "minimal";
  }
  const complex = isComplexAnalyticalQuestion(message);
  if (model === "gemini-4-hydrogen") {
    if (round > 0 && !complex) return "low";
    return complex ? "medium" : "low";
  }
  // gemini-helium: use minimal for greetings, simple direct lookups, and non-complex tool formatting rounds
  if (isSimpleGreetingOrAck(message)) return "minimal";
  if (round > 0) return complex ? "low" : "minimal";
  return complex ? "medium" : "low";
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
  const combined: Array<{ role: "user" | "assistant"; content: string }> = [];
  for (const turn of recentTurns) {
    const text = turn.content.trim();
    if (!text) continue;
    // Never start conversation history with an orphan model_output turn
    if (combined.length === 0 && turn.role !== "user") continue;
    const prev = combined[combined.length - 1];
    if (prev && prev.role === turn.role) {
      prev.content = `${prev.content}\n\n${text}`;
    } else {
      combined.push({ role: turn.role, content: text });
    }
  }

  const trimmedCurrent = currentMessage.trim();
  if (trimmedCurrent) {
    const prev = combined[combined.length - 1];
    if (prev && prev.role === "user") {
      prev.content = `${prev.content}\n\n${trimmedCurrent}`;
    } else {
      combined.push({ role: "user", content: trimmedCurrent });
    }
  }

  return combined.map((turn) => ({
    type: turn.role === "user" ? "user_input" : "model_output",
    content: [{ type: "text", text: turn.content }],
  }));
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

  const { recentTurns, earlierSummary } = compactConversationHistory(record.history);
  const model = normalizeAiModel(record.model);
  const responseStyle: AiResponseStyle = isAiResponseStyle(record.responseStyle)
    ? record.responseStyle
    : "balanced";

  const planStart = Date.now();
  const queryPlan = planBusinessQuery(message, {
    hasHistory: recentTurns.length > 0,
    now: new Date(),
  });
  const planMs = Math.max(0, Date.now() - planStart);

  // Instant local answer for standalone confirmed creator profile questions (0 Gemini calls, works even if quota exhausted)
  const localCreatorAnswer =
    queryPlan.intent === "creator_identity"
      ? tryAnswerCreatorQuestionLocally(message)
      : null;

  if (localCreatorAnswer) {
    const totalMs = Math.max(0, Date.now() - requestStart);
    const localServerTiming = [`auth;dur=${authMs}`, `plan;dur=${planMs}`].join(", ");
    const localStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          sseEvent("status", {
            label: queryPlan.statusLabel,
            requestId,
          }),
        );
        controller.enqueue(sseEvent("delta", { text: localCreatorAnswer }));
        controller.enqueue(
          sseEvent("done", {
            content: localCreatorAnswer,
            toolsUsed: [],
            pendingActions: [],
            model,
            requestId,
            metrics: {
              authMs,
              planMs,
              settingsMs: 0,
              prefetchMs: 0,
              providerMs: 0,
              ttftMs: totalMs,
              toolMs: 0,
              totalMs,
              rounds: 0,
              intent: queryPlan.intent,
              singlePass: true,
              directLocal: true,
              streamed: true,
            },
          }),
        );
        controller.close();
      },
    });
    console.info("[BuzaidAI] chat_complete", {
      requestId,
      provider: "local",
      status: "ok",
      intent: queryPlan.intent,
      directLocal: true,
      singlePass: true,
      rounds: 0,
      authMs,
      planMs,
      totalMs,
    });
    return new Response(localStream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Request-Id": requestId,
        "Server-Timing": localServerTiming,
      },
    });
  }

  // Strictly check ONLY ChatPage primary key (KEY 1) — never KEY 2 or KEY 3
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
          "BuzAid AI is temporarily unavailable right now. Please try again later.",
        category: "not_configured",
        errorKind: "error",
        retryable: false,
        requestId,
      },
      { status: 503 },
    );
  }

  const userName =
    auth.context.role.user_name?.trim() ||
    auth.context.user.email?.split("@")[0] ||
    "Owner";
  const conversationContext = extractConversationContext(recentTurns);

  // Stateless multi-turn input steps (compatible with store: false)
  const inputSteps = buildInitialInputSteps(recentTurns, message);
  const deadlineAtMs = requestStart + REQUEST_DEADLINE_MS;

  const serverTimingHeader = [
    `auth;dur=${authMs}`,
    `plan;dur=${planMs}`,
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
      let settingsMs = 0;
      let prefetchMs = 0;
      let roundsExecuted = 0;
      let usedSinglePass = false;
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
        // Flush immediate progress status before any DB or Gemini round trip
        safeEnqueue(
          sseEvent("status", {
            label: queryPlan.statusLabel,
            requestId,
          }),
        );

        const requestCache = createToolRequestCache();

        // Run settings lookup only when the full tool-calling loop needs inbox monitoring permissions
        const settingsStart = Date.now();
        const shouldPrefetch =
          queryPlan.singlePassPrefetch && queryPlan.plannedTools.length > 0;
        const needsMonitoringSetting =
          queryPlan.requiresDatabase && !shouldPrefetch;
        const prefetchStart = shouldPrefetch ? Date.now() : 0;

        const [serverMonitoring, prefetchedResults] = await Promise.all([
          needsMonitoringSetting
            ? getServerCustomerMessageMonitoring(auth.context).then((res) => {
                settingsMs = Math.max(0, Date.now() - settingsStart);
                return res;
              })
            : Promise.resolve({
                persistedInDatabase: false,
                customerMessageMonitoring: false,
              }),
          shouldPrefetch
            ? mapWithConcurrencyLimit(
                queryPlan.plannedTools,
                4,
                async (planned) => {
                  const label = getAiToolLabel(planned.name);
                  const result = await executeBuzaidTool(
                    planned.name,
                    planned.arguments,
                    auth.context,
                    requestCache,
                    {
                      customerMessageMonitoring: false,
                      timeoutMs: TOOL_TIMEOUT_MS,
                      signal: requestController.signal,
                      requestId,
                    },
                  );
                  return { planned, label, result };
                },
              )
            : Promise.resolve([]),
        ]);

        if (shouldPrefetch) {
          prefetchMs = Math.max(0, Date.now() - prefetchStart);
          totalToolMs += prefetchMs;
        }

        if (clientDisconnected) {
          finalStatus = "client_disconnected";
          return;
        }

        const customerMessageMonitoring = needsMonitoringSetting
          ? serverMonitoring.persistedInDatabase
            ? serverMonitoring.customerMessageMonitoring
            : record.customerMessageMonitoring === true
          : false;

        let prefetchedContext: string | null = null;
        if (prefetchedResults.length > 0) {
          usedSinglePass = true;
          const contextBlocks: string[] = [];
          for (const { planned, label, result } of prefetchedResults) {
            const toolMeta: AiExecutedToolMeta = {
              name: planned.name,
              label,
              status: result.status,
            };
            toolsUsed.push(toolMeta);
            safeEnqueue(sseEvent("tool", toolMeta));
            contextBlocks.push(
              `[${planned.name} status=${result.status}]\n${compactJsonForPrompt(result.output)}`,
            );
          }
          prefetchedContext = contextBlocks.join("\n\n");
          safeEnqueue(
            sseEvent("status", {
              label: "Preparing your answer…",
              requestId,
            }),
          );
        }

        const skipToolsForRound =
          !queryPlan.requiresDatabase || usedSinglePass;
        const tools = skipToolsForRound
          ? undefined
          : selectRelevantTools(message, { customerMessageMonitoring });

        const includeCreatorProfile =
          queryPlan.intent === "creator_identity" ||
          queryPlan.intent === "greeting_or_general";

        const systemInstruction = buildSystemInstruction({
          project: auth.context.project,
          userName,
          responseStyle,
          conversationContext,
          earlierSummary,
          customerMessageMonitoring,
          prefetchedContext,
          answerDirective: queryPlan.answerDirective,
          compactMode: skipToolsForRound,
          includeFeatureGuide: queryPlan.intent === "app_help",
          includeCreatorProfile,
          now: new Date(),
        });

        const maxRounds = skipToolsForRound ? 1 : MAX_TOOL_ROUNDS;

        for (let round = 0; round < maxRounds; round += 1) {
          if (clientDisconnected) break;
          roundsExecuted = round + 1;

          let emittedTextThisRound = false;
          let streamedRoundText = false;
          const thinkingLevel = resolveThinkingLevel(
            model,
            message,
            round,
            queryPlan.thinkingLevel,
          );

          const { value: roundResult, meta } = await runWithChatGerminiFailover({
            feature: "business_chat",
            timeoutMs: ROUND_TIMEOUT_MS,
            deadlineAtMs,
            signal: requestController.signal,
            canFailover: () => !streamedRoundText && !streamedAnyText,
            onAttemptEvent: (evt) => {
              lastKeyUsed = evt.keyId || lastKeyUsed;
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
              const accumulator = new InteractionsStreamAccumulator();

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
                accumulatedText += chunk;
                safeEnqueue(sseEvent("delta", { text: chunk }));
              };

              try {
                const interactionStream = await client.interactions.create(
                  {
                    model,
                    input: inputSteps as never,
                    system_instruction: systemInstruction,
                    ...(tools && tools.length > 0 ? { tools: tools as never } : {}),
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
                  const deltaText = accumulator.consume(rawEvent, {
                    onError: toUpstreamError,
                    onBadStatus: (status) =>
                      createStreamError(
                        `Stream ended with interaction status: ${status}`,
                      ),
                  });
                  if (deltaText) {
                    emitDelta(deltaText);
                  }
                }
              } catch (err) {
                if (streamedRoundText && err && typeof err === "object") {
                  (err as { __afterFirstToken?: boolean }).__afterFirstToken = true;
                }
                throw err;
              }

              const finalized = accumulator.finalize();

              // Some proxies may deliver complete model_output text only on interaction.completed
              if (!finalized.roundText && finalized.fallbackOutputText.trim()) {
                emitDelta(finalized.fallbackOutputText);
              }

              if (finalized.malformedToolArgsCount > 0) {
                console.warn("[BuzaidAI] malformed_tool_args", {
                  requestId,
                  round: round + 1,
                  count: finalized.malformedToolArgsCount,
                });
              }

              if (
                !clientDisconnected &&
                !finalized.sawCompletedEvent &&
                !finalized.roundText &&
                !finalized.fallbackOutputText.trim() &&
                finalized.toolCalls.length === 0
              ) {
                throw createStreamError(
                  "Incomplete stream: Gemini stream ended before sending output or completion event.",
                );
              }

              return finalized;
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

          // Preserve thought steps (with signatures) BEFORE function_call steps, per v3 schema
          for (const thought of roundResult.thoughtSteps) {
            inputSteps.push(thought);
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
          const executed = await mapWithConcurrencyLimit(
            roundResult.toolCalls,
            4,
            async (call) => {
              const label = getAiToolLabel(call.name);
              const result = await executeBuzaidTool(
                call.name,
                call.arguments,
                auth.context,
                requestCache,
                {
                  customerMessageMonitoring,
                  timeoutMs: TOOL_TIMEOUT_MS,
                  signal: requestController.signal,
                  requestId,
                },
              );
              return { call, label, result };
            },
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
              result: compactJsonForPrompt(result.output),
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
              planMs,
              settingsMs,
              prefetchMs,
              providerMs: totalProviderMs,
              ttftMs: ttftMs ?? totalMs,
              toolMs: totalToolMs,
              totalMs,
              rounds: roundsExecuted,
              intent: queryPlan.intent,
              singlePass: usedSinglePass,
              streamed: streamedAnyText,
            },
          }),
        );
      } catch (error) {
        if (clientDisconnected) {
          finalStatus = "client_disconnected";
          return;
        }

        const safeDetails =
          error instanceof GerminiPoolError && error.diagnosticDetails
            ? error.diagnosticDetails
            : getSafeGerminiErrorDetails(error);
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

        const managerSafeMessage =
          mapped.category === "not_configured" || mapped.category === "auth_key"
            ? "BuzAid AI is temporarily unavailable right now. Please try again later."
            : mapped.category === "quota"
              ? "BuzAid AI has reached its usage limit right now. Please check back after the reset time below."
              : mapped.category === "rate_limit"
                ? "BuzAid AI is busy right now. Please wait a moment and try again after the reset time below."
                : mapped.message;

        safeEnqueue(
          sseEvent("error", {
            message: managerSafeMessage,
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
          }),
        );
      } finally {
        clearInterval(heartbeatTimer);
        request.signal.removeEventListener("abort", onClientAbort);

        console.info("[BuzaidAI] chat_complete", {
          requestId,
          provider: "gemini",
          status: finalStatus,
          intent: queryPlan.intent,
          singlePass: usedSinglePass,
          rounds: roundsExecuted,
          authMs,
          planMs,
          settingsMs,
          prefetchMs,
          providerMs: totalProviderMs,
          toolMs: totalToolMs,
          toolCount: toolsUsed.length,
          ttftMs,
          totalMs: Math.max(0, Date.now() - requestStart),
          roundTimeoutMs: ROUND_TIMEOUT_MS,
          toolTimeoutMs: TOOL_TIMEOUT_MS,
          deadlineMs: REQUEST_DEADLINE_MS,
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
