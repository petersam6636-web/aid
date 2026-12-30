import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  getAiToolLabel,
  isAiResponseStyle,
  type AiExecutedToolMeta,
  type AiPendingAction,
  type AiResponseStyle,
} from "@/lib/ai/config";
import { buildSystemInstruction } from "@/lib/ai/prompt";
import {
  GrokProviderError,
  classifyGrokError,
  convertBuzaidToolsToXaiTools,
  extractSafeGrokErrorDetails,
  hasGrokConfig,
  recordGrokStreamTelemetry,
  resolveEffectiveGrokModel,
  streamGrokChatCompletion,
  type BuzaidRawToolDefinition,
  type XaiChatMessage,
} from "@/lib/ai/grok-server";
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
 * BuzAid ChatPage API route — powered strictly by xAI Grok.
 *
 * Separation guarantee:
 * - Never imports gemini-server.ts or germini-manager.ts.
 * - Gemini remains strictly responsible for AI Search (/api/ai/search)
 *   and background inbox alerts (/api/ai/message-alert).
 */

const MAX_TOOL_ROUNDS = 6;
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

function parseToolArguments(rawArgs: string): Record<string, unknown> {
  const trimmed = rawArgs.trim();
  if (!trimmed) return {};
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall back to empty args object so tool validation handles it gracefully
  }
  return {};
}

export async function POST(request: Request) {
  const requestStart = Date.now();
  const requestId = createRequestId();

  console.info("[BuzaidAI] chat_start", { requestId, provider: "xai" });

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
      provider: "xai",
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

  if (!hasGrokConfig()) {
    console.warn("[BuzaidAI] chat_complete", {
      requestId,
      provider: "xai",
      status: "not_configured",
      totalMs: Math.max(0, Date.now() - requestStart),
    });
    return NextResponse.json(
      {
        error:
          "BuzAid ai is not connected yet because XAI_API_KEY is not configured on the server. Add XAI_API_KEY in your deployment environment variables or Settings > Secrets.",
        category: "not_configured",
        errorKind: "error",
        retryable: false,
        requestId,
      },
      { status: 503 },
    );
  }

  const { recentTurns, earlierSummary } = compactConversationHistory(record.history);
  const model = resolveEffectiveGrokModel(record.model);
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
  const activeTools = convertBuzaidToolsToXaiTools(
    getBuzaidTools({ customerMessageMonitoring }) as readonly BuzaidRawToolDefinition[],
  );
  const systemInstruction = buildSystemInstruction({
    project: auth.context.project,
    userName,
    responseStyle,
    conversationContext,
    earlierSummary,
    customerMessageMonitoring,
  });

  // Build stateless OpenAI/xAI-compatible messages list (compact history + optional summary)
  const chatMessages: XaiChatMessage[] = [
    { role: "system", content: systemInstruction },
    ...recentTurns.map((turn): XaiChatMessage => ({
      role: turn.role,
      content: turn.content,
    })),
    { role: "user", content: message },
  ];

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
      let finalStatus = "unknown";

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

          console.info("[BuzaidAI] provider_attempt_start", {
            requestId,
            provider: "xai",
            model,
            round: round + 1,
          });

          const roundResult = await streamGrokChatCompletion({
            model,
            messages: chatMessages,
            tools: activeTools,
            signal: requestController.signal,
            onTextDelta: (deltaText) => {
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
              streamedAnyText = true;
              accumulatedText += chunk;
              safeEnqueue(sseEvent("delta", { text: chunk }));
            },
          });

          totalProviderMs += roundResult.latencyMs;

          console.info("[BuzaidAI] provider_attempt_ok", {
            requestId,
            provider: "xai",
            model: roundResult.model,
            round: round + 1,
            latencyMs: roundResult.latencyMs,
            toolCalls: roundResult.toolCalls.length,
            finishReason: roundResult.finishReason,
          });

          if (clientDisconnected) break;

          if (roundResult.toolCalls.length === 0) {
            break;
          }

          // Preserve assistant turn with tool calls in xAI format
          chatMessages.push({
            role: "assistant",
            content: roundResult.content || null,
            tool_calls: roundResult.toolCalls,
          });

          if (roundResult.toolCalls.length === 1) {
            const singleLabel = getAiToolLabel(roundResult.toolCalls[0].function.name);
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
              const callName = call.function.name;
              const parsedArgs = parseToolArguments(call.function.arguments);
              const label = getAiToolLabel(callName);
              const result = await executeBuzaidTool(
                callName,
                parsedArgs,
                auth.context,
                requestCache,
                {
                  customerMessageMonitoring,
                  signal: requestController.signal,
                  requestId,
                },
              );
              return { callId: call.id, callName, label, result };
            }),
          );
          totalToolMs += Math.max(0, Date.now() - toolStart);

          if (clientDisconnected) break;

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

            chatMessages.push({
              role: "tool",
              tool_call_id: callId,
              content: JSON.stringify(result.output),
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
          recordGrokStreamTelemetry({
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

        const safeDetails =
          error instanceof GrokProviderError
            ? error.details
            : extractSafeGrokErrorDetails(error);
        const mapped = classifyGrokError(error);
        finalStatus =
          mapped.category === "timeout" ? "timeout" : `error:${mapped.category}`;

        console.error("[BuzaidAI] chat_error", {
          requestId,
          provider: "xai",
          model,
          category: mapped.category,
          httpStatus: safeDetails.httpStatus ?? mapped.httpStatus,
          errorName: safeDetails.errorName,
          errorCode: safeDetails.errorCode,
          causeName: safeDetails.causeName,
          causeCode: safeDetails.causeCode,
          diagnosticMessage: safeDetails.redactedMessage,
          streamed: streamedAnyText,
        });

        safeEnqueue(
          sseEvent("error", {
            message: mapped.userMessage,
            status: mapped.httpStatus,
            category: mapped.category,
            errorKind:
              mapped.category === "timeout"
                ? "timeout"
                : mapped.category === "stream_error" || streamedAnyText
                  ? "interrupted"
                  : "error",
            retryable: mapped.retryable,
            partial: streamedAnyText,
            requestId,
          }),
        );
      } finally {
        clearInterval(heartbeatTimer);
        request.signal.removeEventListener("abort", onClientAbort);

        console.info("[BuzaidAI] chat_complete", {
          requestId,
          provider: "xai",
          status: finalStatus,
          authMs,
          settingsMs,
          providerMs: totalProviderMs,
          toolMs: totalToolMs,
          toolCount: toolsUsed.length,
          ttftMs,
          totalMs: Math.max(0, Date.now() - requestStart),
          streamed: streamedAnyText,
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
