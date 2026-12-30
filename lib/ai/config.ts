export const ALLOWED_AI_MODELS = [
  {
    id: "gemini-helium",
    label: "Fast & Balanced",
    description: "Fast, accurate daily business insights and tool calling (default)",
  },
  {
    id: "gemini-3.5-flash-lite",
    label: "Ultra Fast",
    description: "Lowest latency and lightest bandwidth for quick questions",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Deep Reasoning",
    description: "Stronger multi-step reasoning for deeper performance reviews",
  },
] as const;

export type AllowedAiModel = (typeof ALLOWED_AI_MODELS)[number]["id"];

export type AiResponseStyle = "concise" | "balanced" | "detailed";

export type AiSettings = {
  enabled: boolean;
  model: AllowedAiModel;
  responseStyle: AiResponseStyle;
  saveHistory: boolean;
  customerMessageMonitoring: boolean;
};

export const DEFAULT_AI_MODEL: AllowedAiModel = "gemini-helium";

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: true,
  model: DEFAULT_AI_MODEL,
  responseStyle: "balanced",
  saveHistory: true,
  customerMessageMonitoring: false,
};

export const BUZAID_AI_WELCOME_MESSAGE =
  "Hello! I'm BuzAid ai, your business assistant. I can help you understand your sales, manage your queues, review customer debts and analyse your business performance. What would you like to know?";

export const SUGGESTED_AI_QUESTIONS = [
  {
    label: "Analyse my sales",
    prompt: "Analyse my sales for this month and compare with last month.",
  },
  {
    label: "Check outstanding debts",
    prompt: "Show me my outstanding debts and which customers owe me money.",
  },
  {
    label: "View today's queue activity",
    prompt: "How many customers joined my queues today and who is currently waiting?",
  },
  {
    label: "Summarise my business",
    prompt: "Give me a clear summary of my business performance this week.",
  },
] as const;

export type AiExecutedToolMeta = {
  name: string;
  label: string;
  status: "ok" | "error";
};

export type AiPendingActionType =
  | "record_sale"
  | "record_ledger_entry"
  | "record_debt_payment"
  | "send_customer_reply"
  | "update_business_profile";

export type AiPendingActionPayload =
  | {
      actionType: "record_sale";
      amount: number;
      description: string | null;
      serviceMode: string | null;
    }
  | {
      actionType: "record_ledger_entry";
      entryType: "income" | "expense" | "capital";
      amount: number;
      description: string | null;
      serviceMode: string | null;
    }
  | {
      actionType: "record_debt_payment";
      debtId: string;
      customerName: string;
      currentBalance: number;
      amount: number;
      paymentMethod: string | null;
      note: string | null;
    }
  | {
      actionType: "send_customer_reply";
      conversationId: string;
      customerId: string | null;
      customerName: string;
      replyText: string;
    }
  | {
      actionType: "update_business_profile";
      updates: {
        business_name?: string;
        category?: string;
        description?: string | null;
        country?: string | null;
        city?: string | null;
        town?: string | null;
        village?: string | null;
        suburb?: string | null;
        working_hours?: Record<string, unknown> | null;
      };
    };

export type AiPendingAction = {
  id: string;
  title: string;
  summary: string;
  details: Array<{ label: string; value: string }>;
  token: string;
  expiresAt: string;
  payload: AiPendingActionPayload;
  status: "pending" | "confirmed" | "cancelled" | "failed";
  resultMessage?: string;
};

export type AiLimitResetSource = "retry_after" | "cooldown" | "daily_pacific";

export type AiDebugErrorInfo = {
  category?: string;
  httpStatus?: number | null;
  errorName?: string;
  errorCode?: string | null;
  causeName?: string | null;
  causeCode?: string | null;
  message?: string;
  requestId?: string;
  keySlot?: string;
  model?: string;
};

export type AiChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  toolsUsed?: AiExecutedToolMeta[];
  pendingActions?: AiPendingAction[];
  error?: boolean;
  errorKind?: "error" | "timeout" | "interrupted" | "limit";
  resetAt?: string;
  resetSource?: AiLimitResetSource;
  limitCategory?: "quota" | "rate_limit";
  sharedQuotaSuspected?: boolean;
  debugError?: AiDebugErrorInfo;
  retryPrompt?: string;
};

export type AiStatusResponse = {
  configured: boolean;
  defaultModel: AllowedAiModel;
  supportedModels: typeof ALLOWED_AI_MODELS;
  businessName: string;
  hasSupabaseConfig: boolean;
};

export function isAllowedAiModel(value: unknown): value is AllowedAiModel {
  return (
    typeof value === "string" &&
    ALLOWED_AI_MODELS.some((entry) => entry.id === value)
  );
}

export function normalizeAiModel(value: unknown): AllowedAiModel {
  if (isAllowedAiModel(value)) return value;
  return DEFAULT_AI_MODEL;
}

export function isAiResponseStyle(value: unknown): value is AiResponseStyle {
  return value === "concise" || value === "balanced" || value === "detailed";
}

export function normalizeAiSettings(raw: unknown): AiSettings {
  if (typeof raw !== "object" || raw === null) {
    return { ...DEFAULT_AI_SETTINGS };
  }
  const record = raw as Record<string, unknown>;
  return {
    enabled:
      typeof record.enabled === "boolean"
        ? record.enabled
        : DEFAULT_AI_SETTINGS.enabled,
    model: normalizeAiModel(record.model),
    responseStyle: isAiResponseStyle(record.responseStyle)
      ? record.responseStyle
      : DEFAULT_AI_SETTINGS.responseStyle,
    saveHistory:
      typeof record.saveHistory === "boolean"
        ? record.saveHistory
        : DEFAULT_AI_SETTINGS.saveHistory,
    customerMessageMonitoring:
      typeof record.customerMessageMonitoring === "boolean"
        ? record.customerMessageMonitoring
        : DEFAULT_AI_SETTINGS.customerMessageMonitoring,
  };
}

export function getAiSettingsStorageKey(userId: string, projectId: string): string {
  return `buzaid:ai-settings:${userId}:${projectId}`;
}

export function getAiHistoryStorageKey(userId: string, projectId: string): string {
  return `buzaid:ai-history:${userId}:${projectId}`;
}

export function getAiToolLabel(name: string): string {
  switch (name) {
    case "get_sales_summary":
      return "Checked sales summary";
    case "compare_sales_periods":
      return "Compared sales periods";
    case "get_ledger_summary":
      return "Checked financial ledger";
    case "get_outstanding_debts":
      return "Reviewed outstanding debts";
    case "get_debt_payments_summary":
      return "Checked debt repayments";
    case "get_queue_activity":
      return "Checked queue activity";
    case "get_services_and_popularity":
      return "Analysed services & demand";
    case "get_business_profile":
      return "Loaded business profile";
    case "get_business_overview":
      return "Compiled business summary";
    case "run_business_analytics":
      return "Ran business analytics";
    case "inspect_database_capabilities":
      return "Checked available business data";
    case "propose_record_sale":
      return "Prepared sale confirmation";
    case "propose_record_ledger_entry":
      return "Prepared ledger confirmation";
    case "propose_record_debt_payment":
      return "Prepared debt payment confirmation";
    case "get_customer_messages_overview":
      return "Checked customer messages";
    case "get_customer_conversation":
      return "Read customer conversation";
    case "propose_customer_reply":
      return "Prepared customer reply draft";
    case "search_customers":
      return "Searched customer records";
    case "get_business_engagement":
      return "Checked saved count & operations";
    case "propose_update_business_profile":
      return "Prepared business profile update";
    default:
      return "Checked business data";
  }
}

export function readStoredAiSettings(userId: string, projectId: string): AiSettings {
  if (typeof window === "undefined" || !userId || !projectId) {
    return { ...DEFAULT_AI_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(getAiSettingsStorageKey(userId, projectId));
    if (!raw) return { ...DEFAULT_AI_SETTINGS };
    return normalizeAiSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_AI_SETTINGS };
  }
}

export function writeStoredAiSettings(
  userId: string,
  projectId: string,
  settings: AiSettings,
): void {
  if (typeof window === "undefined" || !userId || !projectId) return;
  try {
    window.localStorage.setItem(
      getAiSettingsStorageKey(userId, projectId),
      JSON.stringify(settings),
    );
    window.dispatchEvent(
      new CustomEvent("buzaid:ai-settings-updated", { detail: settings }),
    );
  } catch {
    // Ignore storage quota errors on low-storage devices.
  }
}

export function readStoredAiHistory(
  userId: string,
  projectId: string,
): AiChatMessage[] {
  if (typeof window === "undefined" || !userId || !projectId) return [];
  try {
    const raw = window.localStorage.getItem(getAiHistoryStorageKey(userId, projectId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is AiChatMessage =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as AiChatMessage).id === "string" &&
          ((item as AiChatMessage).role === "user" ||
            (item as AiChatMessage).role === "assistant") &&
          typeof (item as AiChatMessage).content === "string" &&
          typeof (item as AiChatMessage).createdAt === "string",
      )
      .slice(-60);
  } catch {
    return [];
  }
}

export function writeStoredAiHistory(
  userId: string,
  projectId: string,
  messages: AiChatMessage[],
): void {
  if (typeof window === "undefined" || !userId || !projectId) return;
  try {
    const trimmed = messages.slice(-60).map((msg) => ({
      ...msg,
      // Do not persist expired signed action tokens for pending items across reloads as executable
      pendingActions: msg.pendingActions?.map((action) =>
        action.status === "pending"
          ? { ...action, token: "" }
          : action,
      ),
    }));
    window.localStorage.setItem(
      getAiHistoryStorageKey(userId, projectId),
      JSON.stringify(trimmed),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

export function clearStoredAiHistory(userId: string, projectId: string): void {
  if (typeof window === "undefined" || !userId || !projectId) return;
  try {
    window.localStorage.removeItem(getAiHistoryStorageKey(userId, projectId));
  } catch {
    // Ignore storage errors.
  }
}

export function savePendingCustomerReplyDraft(
  conversationId: string,
  draft: string,
): void {
  if (typeof window === "undefined" || !conversationId || !draft.trim()) return;
  try {
    window.sessionStorage.setItem(
      `buzaid:ai-reply-draft:${conversationId}`,
      draft.trim().slice(0, 4000),
    );
  } catch {
    // Ignore storage errors.
  }
}

export function consumePendingCustomerReplyDraft(
  conversationId: string,
): string | null {
  if (typeof window === "undefined" || !conversationId) return null;
  const key = `buzaid:ai-reply-draft:${conversationId}`;
  try {
    const value = window.sessionStorage.getItem(key);
    if (!value) return null;
    window.sessionStorage.removeItem(key);
    return value.trim() || null;
  } catch {
    return null;
  }
}

export function isAlertDismissed(userId: string, projectId: string, messageId: string): boolean {
  if (typeof window === "undefined" || !userId || !projectId || !messageId) return false;
  try {
    const raw = window.localStorage.getItem(
      `buzaid:ai-dismissed-alerts:${userId}:${projectId}`,
    );
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.includes(messageId);
  } catch {
    return false;
  }
}

export function markAlertDismissed(userId: string, projectId: string, messageId: string): void {
  if (typeof window === "undefined" || !userId || !projectId || !messageId) return;
  const key = `buzaid:ai-dismissed-alerts:${userId}:${projectId}`;
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    const list: string[] = Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
    if (!list.includes(messageId)) {
      list.push(messageId);
    }
    window.localStorage.setItem(key, JSON.stringify(list.slice(-150)));
  } catch {
    // Ignore storage errors.
  }
}

