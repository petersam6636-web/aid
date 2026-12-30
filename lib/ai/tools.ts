import "server-only";

import crypto from "node:crypto";
import type { AuthorizedBusinessContext } from "./auth";
import {
  analyzeBusiestPeriods,
  analyzeBusinessInsights,
  analyzeServicePerformance,
  compareLedgerPeriods,
  computeDebtBalance,
  computeRecentLedgerComparison,
  formatGhs,
  groupDebtsByDimension,
  groupLedgerByDimension,
  groupQueuesByDimension,
  isTimestampInRange,
  resolveComparisonRange,
  resolveDateRange,
  summarizeBusinessProfile,
  summarizeDebts,
  summarizeLedger,
  summarizeQueues,
  summarizeServices,
  type QueueRowForAi,
} from "./analytics";
import {
  getOrFetchCachedToolOutput,
  mapWithConcurrencyLimit,
} from "./business-cache";
import { inspectDatabaseCapabilities } from "./schema-map";
import type { AiPendingAction } from "./config";
import {
  sanitizeUserText,
  signPendingActionToken,
  validateBusinessProfileUpdateProposal,
  validateCustomerReplyProposal,
  validateDebtPaymentProposal,
  validateLedgerEntryProposal,
  validateSaleProposal,
} from "./validation";

const MAX_LEDGER_ROWS = 1000;
const MAX_QUEUE_ROWS = 1000;
const MAX_DEBT_ROWS = 500;
const MAX_PAYMENT_ROWS = 1000;

export const BUZAID_AI_TOOLS = [
  {
    type: "function" as const,
    name: "get_sales_summary",
    description:
      "Get sales, other income, revenue, expenses, and net cash for a period or custom date range (Ghana GMT/UTC+0). Set include_records=true for recent sales.",
    parameters: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "tomorrow",
            "this_week",
            "last_week",
            "this_weekend",
            "last_weekend",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
          description: "Preset period (Africa/Accra GMT/UTC+0).",
        },
        start_date: {
          type: "string",
          description: "Optional start date (YYYY-MM-DD).",
        },
        end_date: {
          type: "string",
          description: "Optional end date (YYYY-MM-DD).",
        },
        include_records: {
          type: "boolean",
          description: "Include individual recent entries (up to 25).",
        },
        include_comparison: {
          type: "boolean",
          description: "Only set true if the user explicitly asks to also compare against yesterday, this week, or this month.",
        },
        limit: {
          type: "integer",
          description: "Max entries (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "compare_sales_periods",
    description:
      "Compare sales, revenue, expenses, and net cash between two periods (e.g. this_month vs last_month).",
    parameters: {
      type: "object",
      properties: {
        current_period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "this_week",
            "this_weekend",
            "this_month",
            "this_year",
            "last_7_days",
            "last_30_days",
          ],
          description: "Primary period.",
        },
        comparison_period: {
          type: "string",
          enum: [
            "yesterday",
            "last_week",
            "last_weekend",
            "last_month",
            "last_year",
            "last_7_days",
            "last_30_days",
          ],
          description: "Earlier period to compare against.",
        },
      },
      required: ["current_period", "comparison_period"],
    },
  },
  {
    type: "function" as const,
    name: "get_ledger_summary",
    description:
      "Get financial ledger summary and individual entries filtered by entry_type (sale, income, expense, capital, debt) and period.",
    parameters: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "this_week",
            "last_week",
            "this_weekend",
            "last_weekend",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
        },
        start_date: { type: "string", description: "Optional YYYY-MM-DD start date." },
        end_date: { type: "string", description: "Optional YYYY-MM-DD end date." },
        entry_type: {
          type: "string",
          enum: ["sale", "income", "expense", "capital", "debt"],
          description: "Optional type filter.",
        },
        limit: {
          type: "integer",
          description: "Max entries (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_outstanding_debts",
    description:
      "Get customer debts and total remaining balances. Supports status_filter and customer search_name.",
    parameters: {
      type: "object",
      properties: {
        status_filter: {
          type: "string",
          enum: ["outstanding", "all", "pending", "partially_paid", "paid"],
          description: "Defaults to 'outstanding' (balance > 0).",
        },
        search_name: {
          type: "string",
          description: "Optional customer name filter.",
        },
        limit: {
          type: "integer",
          description: "Max debt records (1-30).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_debt_payments_summary",
    description:
      "Get debt repayment history, optionally filtered by customer_name or period (GMT/UTC+0).",
    parameters: {
      type: "object",
      properties: {
        customer_name: {
          type: "string",
          description: "Optional customer name filter.",
        },
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "this_week",
            "last_week",
            "this_month",
            "last_month",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
        },
        limit: {
          type: "integer",
          description: "Max repayments (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_queue_activity",
    description:
      "Get live waiting/called counts, queue activity (joined, served, cancelled), active waiting list, or find a specific customer's queue status/position by customer_name, phone_number, or service_name.",
    parameters: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "tomorrow",
            "this_week",
            "last_week",
            "this_weekend",
            "last_weekend",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
        },
        start_date: {
          type: "string",
          description: "Optional start date (YYYY-MM-DD).",
        },
        end_date: {
          type: "string",
          description: "Optional end date (YYYY-MM-DD).",
        },
        include_waiting_list: {
          type: "boolean",
          description: "List currently waiting/called customers in queue order.",
        },
        include_comparison: {
          type: "boolean",
          description: "Only set true if the user explicitly asks to compare today, yesterday, this week, and this month.",
        },
        customer_name: {
          type: "string",
          description: "Optional customer name to find across active, served, and cancelled queues.",
        },
        phone_number: {
          type: "string",
          description: "Optional phone number to match in queue records.",
        },
        service_name: {
          type: "string",
          description: "Optional service name filter.",
        },
        limit: {
          type: "integer",
          description: "Max records to return (1-30).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_services_and_popularity",
    description:
      "Get all business services (and optional sub-service variants/prices) with queue demand, waiting counts, and served counts.",
    parameters: {
      type: "object",
      properties: {
        include_sub_services: {
          type: "boolean",
          description: "Include sub-service options and prices.",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_business_profile",
    description:
      "Get business name, category, location, description, and working hours.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    type: "function" as const,
    name: "get_business_overview",
    description:
      "Compile a full snapshot of sales/finance, debts, live queues, top service, and business profile for a period (defaults to this_week).",
    parameters: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "this_week",
            "last_week",
            "this_weekend",
            "last_weekend",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
            "last_7_days",
            "last_30_days",
          ],
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "run_business_analytics",
    description:
      "Reusable read-only cross-table analytics engine. Use this whenever a question needs reasoning across tables, rankings, groupings, busiest days/hours, service performance/estimated revenue, payment method breakdown for debt repayments, debt overdue status breakdown, or executive business insights (with period comparison).",
    parameters: {
      type: "object",
      properties: {
        analysis_type: {
          type: "string",
          enum: [
            "business_insights",
            "busiest_periods",
            "service_performance",
            "group_ledger",
            "group_queues",
            "group_debts",
          ],
          description:
            "Choose 'business_insights' for 'How is my business doing?' / 'What should I pay attention to?', 'busiest_periods' for busiest days/hours, 'service_performance' for best/highest-earning/most-demanded services, or group_* for flexible aggregations.",
        },
        period: {
          type: "string",
          enum: [
            "today",
            "yesterday",
            "this_week",
            "last_week",
            "this_weekend",
            "last_weekend",
            "this_month",
            "last_month",
            "this_year",
            "last_year",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
          description: "Primary period (Africa/Accra GMT/UTC+0). Defaults to this_month.",
        },
        start_date: {
          type: "string",
          description: "Optional custom start date in YYYY-MM-DD format.",
        },
        end_date: {
          type: "string",
          description: "Optional custom end date in YYYY-MM-DD format.",
        },
        compare_period: {
          type: "string",
          enum: [
            "yesterday",
            "last_week",
            "last_month",
            "last_7_days",
            "last_30_days",
          ],
          description: "Optional comparison period for business_insights.",
        },
        group_by: {
          type: "string",
          enum: [
            "day",
            "weekday",
            "hour",
            "type",
            "service_mode",
            "service",
            "status",
            "mode",
            "payment_method",
            "overdue",
          ],
          description: "Grouping dimension for group_ledger, group_queues, or group_debts.",
        },
        entry_type: {
          type: "string",
          enum: ["sale", "income", "expense", "capital", "debt"],
          description: "Optional ledger entry type filter for group_ledger.",
        },
        search_text: {
          type: "string",
          description: "Optional keyword filter on transaction description for group_ledger.",
        },
        limit: {
          type: "integer",
          description: "Maximum grouped rows to return (1-31).",
        },
      },
      required: ["analysis_type"],
    },
  },
  {
    type: "function" as const,
    name: "inspect_database_capabilities",
    description:
      "Inspect what business data, calculation rules, relationships, and limitations exist in BuzAid. Call this when asked a novel question that may depend on missing fields (such as stock/inventory, unit costs/profit, staff metrics, exact per-service revenue, or payment methods on regular sales) or when explaining how BuzAid calculates a metric.",
    parameters: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          description: "Optional keyword such as 'profit', 'service', 'inventory', 'debt', 'payment', or 'queue'.",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "propose_record_sale",
    description:
      "Prepare a confirmation card for recording a new sale in business_ledger (GHS). NEVER executes immediately — the owner must click Confirm. Call this whenever the owner asks to record/add/log a sale.",
    parameters: {
      type: "object",
      properties: {
        amount: {
          type: "number",
          description: "Sale amount in Ghana Cedis (GH₵), strictly greater than 0.",
        },
        description: {
          type: "string",
          description: "Short description of what was sold (optional).",
        },
        service_mode: {
          type: "string",
          description: "Optional service mode, e.g. in_person.",
        },
      },
      required: ["amount"],
    },
  },
  {
    type: "function" as const,
    name: "propose_record_ledger_entry",
    description:
      "Prepare a confirmation card for recording an income, expense, or capital entry in business_ledger (GHS). NEVER executes immediately — the owner must click Confirm.",
    parameters: {
      type: "object",
      properties: {
        type: {
          type: "string",
          enum: ["income", "expense", "capital"],
          description: "Type of ledger transaction.",
        },
        amount: {
          type: "number",
          description: "Amount in Ghana Cedis (GH₵), strictly greater than 0.",
        },
        description: {
          type: "string",
          description: "Short description of the transaction.",
        },
      },
      required: ["type", "amount"],
    },
  },
  {
    type: "function" as const,
    name: "propose_record_debt_payment",
    description:
      "Prepare a confirmation card for recording a repayment against an existing open debt in business_debts. Automatically resolves the debt record by debt_id or customer_name. NEVER executes immediately — the owner must click Confirm.",
    parameters: {
      type: "object",
      properties: {
        debt_id: {
          type: "string",
          description: "Exact debt ID from get_outstanding_debts, if known.",
        },
        customer_name: {
          type: "string",
          description: "Customer or lender name to look up in open debts.",
        },
        amount: {
          type: "number",
          description: "Payment amount in Ghana Cedis (GH₵), greater than 0 and <= remaining balance.",
        },
        payment_method: {
          type: "string",
          description: "Optional payment method such as Cash or Mobile Money.",
        },
        note: {
          type: "string",
          description: "Optional note for the repayment.",
        },
      },
      required: ["amount"],
    },
  },
  {
    type: "function" as const,
    name: "search_customers",
    description:
      "Search customers belonging to this business by name or phone number across queues, debts, repayments, and (only when AI Customer Message Monitoring is enabled) inbox conversations. Returns safe business activity only (never private documents, PINs, or queue codes).",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Customer name or phone number (or partial phone digits) to search for.",
        },
        limit: {
          type: "integer",
          description: "Maximum matched customers to return per category (1-20).",
        },
      },
      required: ["query"],
    },
  },
  {
    type: "function" as const,
    name: "get_business_engagement",
    description:
      "Get aggregate customer engagement & feedback counts for this business: total saved/bookmarked counts, queue service approval request counts by status (pending/approved/declined), QR check-in code count (never raw codes), and issue report counts/summaries by status (never reporter identities).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    type: "function" as const,
    name: "propose_update_business_profile",
    description:
      "Prepare a confirmation card for updating this business's profile details (name, category, description, location, or working hours). NEVER writes immediately — the owner must click Confirm & save.",
    parameters: {
      type: "object",
      properties: {
        business_name: {
          type: "string",
          description: "Updated business name (optional).",
        },
        category: {
          type: "string",
          description: "Updated business category (optional).",
        },
        description: {
          type: "string",
          description: "Updated short business description (optional).",
        },
        country: { type: "string", description: "Updated country (optional)." },
        city: { type: "string", description: "Updated city (optional)." },
        town: { type: "string", description: "Updated town (optional)." },
        village: { type: "string", description: "Updated village (optional)." },
        suburb: { type: "string", description: "Updated suburb (optional)." },
        working_hours: {
          type: "object",
          description:
            "Updated working hours keyed by lowercase day name (monday through sunday). Each day object has is_open (boolean), open (HH:MM), and close (HH:MM).",
          properties: {
            monday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            tuesday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            wednesday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            thursday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            friday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            saturday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
            sunday: {
              type: "object",
              properties: {
                is_open: { type: "boolean" },
                open: { type: "string" },
                close: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
];

export const CUSTOMER_MESSAGE_TOOLS = [
  {
    type: "function" as const,
    name: "get_customer_messages_overview",
    description:
      "Retrieve customer conversations belonging to this business (NEVER marks messages as read). Identifies unread messages, conversations awaiting a business reply, repeated follow-ups, complaints, and priority hints. Only available when AI Customer Message Monitoring is enabled.",
    parameters: {
      type: "object",
      properties: {
        filter: {
          type: "string",
          enum: ["all", "unread", "unanswered", "high_priority", "complaints"],
          description: "Filter conversations (defaults to 'all').",
        },
        limit: {
          type: "integer",
          description: "Maximum conversations to return (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_customer_conversation",
    description:
      "Read the recent messages of a specific customer conversation belonging to this business by conversation_id or customer_name so you can summarize it or prepare an accurate reply grounded in real business services and opening hours. NEVER marks messages as read.",
    parameters: {
      type: "object",
      properties: {
        conversation_id: {
          type: "string",
          description: "Exact conversation ID from get_customer_messages_overview.",
        },
        customer_name: {
          type: "string",
          description: "Customer display name to search for.",
        },
        limit: {
          type: "integer",
          description: "Maximum recent messages to include (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "propose_customer_reply",
    description:
      "Prepare a draft reply confirmation card for a customer conversation. NEVER sends immediately — the business owner must explicitly review, edit in Inbox if desired, reject, or click Confirm & send.",
    parameters: {
      type: "object",
      properties: {
        conversation_id: {
          type: "string",
          description: "Exact conversation ID belonging to this business.",
        },
        customer_name: {
          type: "string",
          description: "Customer name for display on the draft card.",
        },
        reply_text: {
          type: "string",
          description: "Polite, accurate reply grounded in real business prices, services, and hours.",
        },
      },
      required: ["conversation_id", "reply_text"],
    },
  },
];

export function getBuzaidTools(options?: {
  customerMessageMonitoring?: boolean;
}) {
  if (options?.customerMessageMonitoring) {
    return [...BUZAID_AI_TOOLS, ...CUSTOMER_MESSAGE_TOOLS];
  }
  return BUZAID_AI_TOOLS;
}

const TOOL_BY_NAME = new Map<string, (typeof BUZAID_AI_TOOLS)[number] | (typeof CUSTOMER_MESSAGE_TOOLS)[number]>([
  ...BUZAID_AI_TOOLS.map((t) => [t.name, t] as const),
  ...CUSTOMER_MESSAGE_TOOLS.map((t) => [t.name, t] as const),
]);

/**
 * Selects only the tools relevant to the user's request to trim prompt token
 * overhead on full-loop Gemini calls while preserving all capabilities whenever
 * intent is broad, compound, or ambiguous.
 */
export function selectRelevantTools(
  rawMessage: string,
  options?: { customerMessageMonitoring?: boolean },
) {
  const monitoring = Boolean(options?.customerMessageMonitoring);
  const fullList = getBuzaidTools({ customerMessageMonitoring: monitoring });
  const lower = rawMessage.trim().toLowerCase();
  if (!lower) return fullList;

  const pick = (names: readonly string[]) => {
    const out: Array<(typeof BUZAID_AI_TOOLS)[number] | (typeof CUSTOMER_MESSAGE_TOOLS)[number]> = [];
    for (const name of names) {
      const tool = TOOL_BY_NAME.get(name);
      if (!tool) continue;
      if (
        !monitoring &&
        (name === "get_customer_messages_overview" ||
          name === "get_customer_conversation" ||
          name === "propose_customer_reply")
      ) {
        continue;
      }
      out.push(tool);
    }
    return out.length > 0 ? out : fullList;
  };

  const isWriteSale = /\b(record|add|log|enter|save|insert)\b.*\b(sale|sold|expense|income|capital|transaction|ledger)\b/.test(lower);
  const isDebtPayment = /\b(pay\s+(?:off|for|toward)|repay|record.*payment|log.*payment)\b/.test(lower) && /\b(debt|owe|owed|balance|loan)\b/.test(lower);
  const isProfileUpdate = /\b(update|edit|change|set)\b.*\b(business\s+(?:name|description|category|location|address|profile)|working\s+hours|opening\s+hours|closing\s+time)\b/.test(lower);
  const isInboxOnly =
    /\b(inbox|unread|complaint|customer\s+message|messages?\s+from|follow[\s-]?up|awaiting\s+reply|reply\s+to|draft\s+(?:a\s+)?reply)\b/.test(lower) &&
    !/\b(sales?|sold|revenue|expenses?|debts?|owes?|queues?|report|overview)\b/.test(lower);
  const isCustomerLookup =
    (/\d{6,}/.test(rawMessage) || /\b(where\s+is|position\s+(?:of|for)|status\s+(?:of|for)|find\s+customer|lookup|search\s+for)\b/.test(lower)) &&
    !/\b(record|add|log|update|edit|delete|report|overview)\b/.test(lower);
  const isCapabilityGap =
    /\b(inventory|stock|quantity|unit\s+cost|cogs|true\s+profit|net\s+profit|gross\s+profit|staff|employee)\b/.test(lower) &&
    !/\b(record|add|log|update|edit|delete)\b/.test(lower);

  if (isProfileUpdate) {
    return pick(["get_business_profile", "propose_update_business_profile"]);
  }
  if (isDebtPayment) {
    return pick([
      "get_outstanding_debts",
      "get_debt_payments_summary",
      "search_customers",
      "propose_record_debt_payment",
    ]);
  }
  if (isWriteSale) {
    return pick([
      "propose_record_sale",
      "propose_record_ledger_entry",
      "get_sales_summary",
      "get_services_and_popularity",
    ]);
  }
  if (isInboxOnly && monitoring) {
    return pick([
      "get_customer_messages_overview",
      "get_customer_conversation",
      "propose_customer_reply",
      "get_services_and_popularity",
      "get_business_profile",
      "search_customers",
    ]);
  }
  if (isCustomerLookup) {
    return pick([
      "search_customers",
      "get_queue_activity",
      "get_outstanding_debts",
      "get_debt_payments_summary",
      ...(monitoring ? ["get_customer_messages_overview", "get_customer_conversation"] : []),
    ]);
  }
  if (isCapabilityGap) {
    return pick([
      "inspect_database_capabilities",
      "get_sales_summary",
      "get_ledger_summary",
      "get_services_and_popularity",
      "run_business_analytics",
    ]);
  }

  return fullList;
}

export type ToolExecutionResult = {
  output: Record<string, unknown>;
  status: "ok" | "error";
  pendingAction?: AiPendingAction;
};

type LedgerFetchResult = {
  rows: Array<{
    id: string;
    type: "sale" | "income" | "expense" | "debt" | "capital";
    amount: number;
    description: string | null;
    service_mode: string | null;
    created_at: string;
  }>;
  truncated: boolean;
};

type DebtRowSummary = {
  id: string;
  full_name: string;
  phone_number: string | null;
  amount: number;
  amount_paid: number;
  balance: number;
  description: string | null;
  due_date: string | null;
  status: "pending" | "partially_paid" | "paid";
  created_at: string;
  paid_at: string | null;
};

type DebtPaymentRowSummary = {
  id: string;
  debt_id: string;
  amount: number;
  payment_method: string | null;
  note: string | null;
  created_at: string;
};

type QueueRowSummary = QueueRowForAi;

type ServiceRowSummary = {
  id: string;
  service_name: string;
  category: string;
  description: string | null;
  price: number | null;
  created_at: string;
};

type ServiceSubRowSummary = {
  id: string;
  service_id: string;
  name: string;
  price: number | null;
};

type ConversationMemberRow = {
  conversation_id: string;
  user_id: string;
  project_id: string;
};

const IN_QUERY_CHUNK_SIZE = 60;

function chunkArray<T>(items: readonly T[], chunkSize = IN_QUERY_CHUNK_SIZE): T[][] {
  if (items.length <= chunkSize) return items.length > 0 ? [Array.from(items)] : [];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

type CachedLedgerRange = {
  startIso: string | null;
  endIso: string | null;
  entryType: string | null;
  promise: Promise<LedgerFetchResult>;
};

export type ToolRequestCache = {
  ledger: Map<string, Promise<LedgerFetchResult>>;
  ledgerRanges: CachedLedgerRange[];
  debts: Promise<DebtRowSummary[]> | null;
  payments: Promise<{ rows: DebtPaymentRowSummary[]; unavailable: boolean }> | null;
  queues: Promise<{ rows: QueueRowSummary[]; truncated: boolean }> | null;
  services: Promise<ServiceRowSummary[]> | null;
  serviceSubs: Promise<{ rows: ServiceSubRowSummary[]; unavailable: boolean }> | null;
  conversationMembers: Promise<ConversationMemberRow[]> | null;
  roleNames: Map<string, string>;
};

export function createToolRequestCache(): ToolRequestCache {
  return {
    ledger: new Map(),
    ledgerRanges: [],
    debts: null,
    payments: null,
    queues: null,
    services: null,
    serviceSubs: null,
    conversationMembers: null,
    roleNames: new Map(),
  };
}

async function fetchConversationMembersCached(
  ctx: AuthorizedBusinessContext,
  cache?: ToolRequestCache,
): Promise<ConversationMemberRow[]> {
  if (cache?.conversationMembers) {
    return cache.conversationMembers;
  }
  const promise = (async () => {
    const { data, error } = await ctx.supabase
      .from("conversation_members")
      .select("conversation_id, user_id, project_id")
      .eq("project_id", ctx.project.id)
      .limit(300);
    if (error) throw error;
    return (data ?? []).filter(
      (row) => row.conversation_id && row.conversation_id !== "announcement",
    ) as ConversationMemberRow[];
  })();
  if (cache) cache.conversationMembers = promise;
  return promise;
}

async function fetchRoleNamesCached(
  ctx: AuthorizedBusinessContext,
  userIds: string[],
  cache?: ToolRequestCache,
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  const missingIds = cache
    ? uniqueIds.filter((id) => !cache.roleNames.has(id))
    : uniqueIds;

  const result = new Map<string, string>();
  if (cache) {
    for (const id of uniqueIds) {
      const existing = cache.roleNames.get(id);
      if (existing) result.set(id, existing);
    }
  }

  if (missingIds.length === 0) {
    return result;
  }

  const { data } = await ctx.supabase
    .from("roles")
    .select("user_id, user_name")
    .in("user_id", missingIds);

  for (const id of missingIds) {
    if (cache && !cache.roleNames.has(id)) {
      cache.roleNames.set(id, "");
    }
  }

  for (const row of data ?? []) {
    const name = row.user_name?.trim() ?? "";
    if (name) {
      result.set(row.user_id, name);
      cache?.roleNames.set(row.user_id, name);
    }
  }
  return result;
}

async function fetchServicesCached(
  ctx: AuthorizedBusinessContext,
  cache?: ToolRequestCache,
): Promise<ServiceRowSummary[]> {
  let servicesPromise = cache?.services ?? null;
  if (!servicesPromise) {
    servicesPromise = (async () => {
      const { data, error } = await ctx.supabase
        .from("services")
        .select("id, service_name, category, description, price, created_at")
        .eq("project_id", ctx.project.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as ServiceRowSummary[];
    })();
    if (cache) cache.services = servicesPromise;
  }
  return servicesPromise;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asBoolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function asInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" ? Math.floor(value) : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(num, min), max);
}

async function fetchLedgerRows(
  ctx: AuthorizedBusinessContext,
  options?: { startIso?: string | null; endIso?: string | null; entryType?: string | null },
  cache?: ToolRequestCache,
): Promise<LedgerFetchResult> {
  const reqStart = options?.startIso ?? null;
  const reqEnd = options?.endIso ?? null;
  const reqType = options?.entryType ?? null;
  const cacheKey = `${reqType ?? "*"}|${reqStart ?? ""}|${reqEnd ?? ""}`;
  if (cache) {
    const existing = cache.ledger.get(cacheKey);
    if (existing) return existing;

    // Reuse any wider already-cached non-truncated query covering [reqStart, reqEnd]
    const covering = cache.ledgerRanges.find((entry) => {
      if (entry.entryType !== null && entry.entryType !== reqType) return false;
      const startCovers =
        entry.startIso === null || (reqStart !== null && entry.startIso <= reqStart);
      const endCovers =
        entry.endIso === null || (reqEnd !== null && entry.endIso >= reqEnd);
      return startCovers && endCovers;
    });
    if (covering) {
      const coveredResult = await covering.promise;
      if (!coveredResult.truncated) {
        return {
          rows: coveredResult.rows.filter((row) => {
            if (reqType && row.type !== reqType) return false;
            if (reqStart && row.created_at < reqStart) return false;
            if (reqEnd && row.created_at > reqEnd) return false;
            return true;
          }),
          truncated: false,
        };
      }
    }
  }

  const promise = (async () => {
    let query = ctx.supabase
      .from("business_ledger")
      .select("id, type, amount, description, service_mode, created_at")
      .eq("project_id", ctx.project.id)
      .order("created_at", { ascending: false })
      .limit(MAX_LEDGER_ROWS);

    if (reqType) {
      query = query.eq(
        "type",
        reqType as "sale" | "income" | "expense" | "debt" | "capital",
      );
    }
    if (reqStart) {
      query = query.gte("created_at", reqStart);
    }
    if (reqEnd) {
      query = query.lte("created_at", reqEnd);
    }

    const { data, error } = await query;
    if (error) throw error;
    return {
      rows: (data ?? []) as LedgerFetchResult["rows"],
      truncated: (data?.length ?? 0) >= MAX_LEDGER_ROWS,
    };
  })();

  if (cache) {
    cache.ledger.set(cacheKey, promise);
    cache.ledgerRanges.push({
      startIso: reqStart,
      endIso: reqEnd,
      entryType: reqType,
      promise,
    });
  }
  return promise;
}

async function fetchDebtsAndPayments(
  ctx: AuthorizedBusinessContext,
  options?: { includePayments?: boolean },
  cache?: ToolRequestCache,
): Promise<{
  debts: DebtRowSummary[];
  payments: DebtPaymentRowSummary[];
  paymentsUnavailable?: boolean;
}> {
  const includePayments = options?.includePayments ?? true;

  let debtsPromise = cache?.debts ?? null;
  if (!debtsPromise) {
    debtsPromise = (async () => {
      const { data: debts, error: debtsError } = await ctx.supabase
        .from("business_debts")
        .select(
          "id, full_name, phone_number, amount, amount_paid, balance, description, due_date, status, created_at, paid_at",
        )
        .eq("project_id", ctx.project.id)
        .order("created_at", { ascending: false })
        .limit(MAX_DEBT_ROWS);

      if (debtsError) throw debtsError;
      return (debts ?? []) as DebtRowSummary[];
    })();
    if (cache) cache.debts = debtsPromise;
  }

  const debtRows = await debtsPromise;
  if (!includePayments || debtRows.length === 0) {
    return { debts: debtRows, payments: [] };
  }

  let paymentsPromise = cache?.payments ?? null;
  if (!paymentsPromise) {
    const idChunks = chunkArray(debtRows.map((d) => d.id));
    paymentsPromise = (async () => {
      try {
        const chunkResults = await mapWithConcurrencyLimit(
          idChunks,
          4,
          async (chunk) => {
            const { data: payments, error: paymentsError } = await ctx.supabase
              .from("debt_payments")
              .select("id, debt_id, amount, payment_method, note, created_at")
              .in("debt_id", chunk)
              .order("created_at", { ascending: false })
              .limit(MAX_PAYMENT_ROWS);
            if (paymentsError) throw paymentsError;
            return (payments ?? []) as DebtPaymentRowSummary[];
          },
        );
        const merged = chunkResults
          .flat()
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, MAX_PAYMENT_ROWS);
        return { rows: merged, unavailable: false };
      } catch (err) {
        const e = err as { code?: unknown; name?: unknown } | null;
        console.warn("[BuzaidAI] Secondary debt_payments fetch failed", {
          errorName: typeof e?.name === "string" ? e.name : "Error",
          errorCode:
            typeof e?.code === "string" || typeof e?.code === "number"
              ? String(e.code)
              : undefined,
        });
        return { rows: [], unavailable: true };
      }
    })();
    if (cache) cache.payments = paymentsPromise;
  }

  const paymentResult = await paymentsPromise;
  return {
    debts: debtRows,
    payments: paymentResult.rows,
    ...(paymentResult.unavailable ? { paymentsUnavailable: true } : {}),
  };
}

async function fetchQueuesAndServices(
  ctx: AuthorizedBusinessContext,
  options?: { includeSubServices?: boolean },
  cache?: ToolRequestCache,
): Promise<{
  queues: QueueRowSummary[];
  services: ServiceRowSummary[];
  serviceSubs: ServiceSubRowSummary[];
  queuesTruncated: boolean;
  subServicesUnavailable?: boolean;
}> {
  const includeSubServices = options?.includeSubServices ?? true;

  let queuesPromise = cache?.queues ?? null;
  if (!queuesPromise) {
    queuesPromise = (async () => {
      const { data, error } = await ctx.supabase
        .from("service_queues")
        .select(
          "id, name, phone_number, service_id, served, served_at, created_at, cancelled, cancelled_at, called_at, userMode",
        )
        .eq("project_id", ctx.project.id)
        .order("created_at", { ascending: false })
        .limit(MAX_QUEUE_ROWS);
      if (error) throw error;
      const rows = (data ?? []) as QueueRowSummary[];
      return { rows, truncated: rows.length >= MAX_QUEUE_ROWS };
    })();
    if (cache) cache.queues = queuesPromise;
  }

  let servicesPromise = cache?.services ?? null;
  if (!servicesPromise) {
    servicesPromise = (async () => {
      const { data, error } = await ctx.supabase
        .from("services")
        .select("id, service_name, category, description, price, created_at")
        .eq("project_id", ctx.project.id)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return (data ?? []) as ServiceRowSummary[];
    })();
    if (cache) cache.services = servicesPromise;
  }

  const [queuesResult, services] = await Promise.all([
    queuesPromise,
    servicesPromise,
  ]);

  let serviceSubs: ServiceSubRowSummary[] = [];
  let subServicesUnavailable = false;
  if (includeSubServices && services.length > 0) {
    let subsPromise = cache?.serviceSubs ?? null;
    if (!subsPromise) {
      const serviceIdChunks = chunkArray(services.map((s) => s.id));
      subsPromise = (async () => {
        try {
          const chunkResults = await mapWithConcurrencyLimit(
            serviceIdChunks,
            4,
            async (chunk) => {
              const { data, error } = await ctx.supabase
                .from("service_sub")
                .select("id, service_id, name, price")
                .in("service_id", chunk)
                .limit(300);
              if (error) throw error;
              return (data ?? []) as ServiceSubRowSummary[];
            },
          );
          return { rows: chunkResults.flat(), unavailable: false };
        } catch (err) {
          const e = err as { code?: unknown; name?: unknown } | null;
          console.warn("[BuzaidAI] Secondary service_sub fetch failed", {
            errorName: typeof e?.name === "string" ? e.name : "Error",
            errorCode:
              typeof e?.code === "string" || typeof e?.code === "number"
                ? String(e.code)
                : undefined,
          });
          return { rows: [], unavailable: true };
        }
      })();
      if (cache) cache.serviceSubs = subsPromise;
    }
    const subResult = await subsPromise;
    serviceSubs = subResult.rows;
    subServicesUnavailable = subResult.unavailable;
  }

  return {
    queues: queuesResult.rows,
    services,
    serviceSubs,
    queuesTruncated: queuesResult.truncated,
    ...(subServicesUnavailable ? { subServicesUnavailable: true } : {}),
  };
}

/**
 * Executes parallel database-side exact HEAD count queries on service_queues
 * so simple count questions ("How many customers joined today?") return exact
 * metrics without downloading hundreds of queue rows over the network.
 */
async function fetchQueueCountsForRange(
  ctx: AuthorizedBusinessContext,
  range: ReturnType<typeof resolveDateRange>,
) {
  const projectId = ctx.project.id;

  const buildJoinedQuery = () => {
    let q = ctx.supabase
      .from("service_queues")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId);
    if (range.startIso) q = q.gte("created_at", range.startIso);
    if (range.endIso) q = q.lte("created_at", range.endIso);
    return q;
  };

  const buildServedQuery = () => {
    let q = ctx.supabase
      .from("service_queues")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("served", true);
    if (range.startIso) q = q.gte("served_at", range.startIso);
    if (range.endIso) q = q.lte("served_at", range.endIso);
    return q;
  };

  const buildCancelledQuery = () => {
    let q = ctx.supabase
      .from("service_queues")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("cancelled", true);
    if (range.startIso) q = q.gte("cancelled_at", range.startIso);
    if (range.endIso) q = q.lte("cancelled_at", range.endIso);
    return q;
  };

  const buildActiveWaitingQuery = () =>
    ctx.supabase
      .from("service_queues")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("served", false)
      .eq("cancelled", false)
      .is("called_at", null);

  const buildActiveCalledQuery = () =>
    ctx.supabase
      .from("service_queues")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("served", false)
      .eq("cancelled", false)
      .not("called_at", "is", null);

  const [joinedRes, servedRes, cancelledRes, waitingRes, calledRes] =
    await Promise.all([
      buildJoinedQuery(),
      buildServedQuery(),
      buildCancelledQuery(),
      buildActiveWaitingQuery(),
      buildActiveCalledQuery(),
    ]);

  const firstError =
    joinedRes.error ||
    servedRes.error ||
    cancelledRes.error ||
    waitingRes.error ||
    calledRes.error;
  if (firstError) throw firstError;

  const waitingCount = waitingRes.count ?? 0;
  const calledCount = calledRes.count ?? 0;

  return {
    period: range.label,
    aggregation: "database_exact_count",
    liveQueue: {
      totalActive: waitingCount + calledCount,
      waitingCount,
      calledCount,
    },
    periodActivity: {
      joinedCount: joinedRes.count ?? 0,
      servedCount: servedRes.count ?? 0,
      cancelledCount: cancelledRes.count ?? 0,
    },
  };
}

export async function executeBuzaidTool(
  toolName: string,
  rawArgs: unknown,
  ctx: AuthorizedBusinessContext,
  cache?: ToolRequestCache,
  options?: {
    customerMessageMonitoring?: boolean;
    timeoutMs?: number;
    signal?: AbortSignal;
    requestId?: string;
  },
): Promise<ToolExecutionResult> {
  const startedAt = Date.now();
  const timeoutMs =
    typeof options?.timeoutMs === "number" && options.timeoutMs > 0
      ? options.timeoutMs
      : 0;
  const reqTag = options?.requestId ?? "n/a";
  const cacheableArgs =
    !toolName.startsWith("propose_") &&
    rawArgs &&
    typeof rawArgs === "object" &&
    !Array.isArray(rawArgs)
      ? (rawArgs as Record<string, unknown>)
      : !toolName.startsWith("propose_") && rawArgs == null
        ? {}
        : null;

  const runWithTimeout = async (): Promise<ToolExecutionResult> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const corePromise = executeBuzaidToolCore(
      toolName,
      rawArgs,
      ctx,
      cache,
      options,
    );
    // Guard against unhandled rejections if abort/timeout wins the race
    corePromise.catch(() => {});

    const controlPromise = new Promise<ToolExecutionResult>((resolve) => {
      if (options?.signal?.aborted) {
        resolve({
          status: "error",
          output: { error: "Request was cancelled before checking business records." },
        });
        return;
      }
      onAbort = () => {
        resolve({
          status: "error",
          output: { error: "Request was cancelled before checking business records." },
        });
      };
      options?.signal?.addEventListener("abort", onAbort, { once: true });

      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          console.warn("[BuzaidAI] Tool timeout", {
            requestId: reqTag,
            tool: toolName,
            timeoutMs,
          });
          resolve({
            status: "error",
            output: {
              error:
                "Checking those business records took too long right now. Please try again in a moment.",
              timedOut: true,
            },
          });
        }, timeoutMs);
      }
    });

    try {
      return await Promise.race([corePromise, controlPromise]);
    } finally {
      if (timer) clearTimeout(timer);
      if (onAbort) options?.signal?.removeEventListener("abort", onAbort);
    }
  };

  if (cacheableArgs && !options?.signal?.aborted) {
    const { result, cacheStatus } = await getOrFetchCachedToolOutput({
      userId: ctx.user.id,
      projectId: ctx.project.id,
      toolName,
      args: cacheableArgs,
      fetcher: runWithTimeout,
    });
    const durationMs = Math.max(0, Date.now() - startedAt);
    if (cacheStatus === "hit" || cacheStatus === "coalesced") {
      console.info(
        cacheStatus === "hit"
          ? "[BuzaidAI] Tool cache hit"
          : "[BuzaidAI] Tool request coalesced",
        {
          requestId: reqTag,
          tool: toolName,
          durationMs,
        },
      );
    } else {
      console.info("[BuzaidAI] Tool finished", {
        requestId: reqTag,
        tool: toolName,
        status: result.status,
        durationMs,
      });
    }
    return result;
  }

  const result = await runWithTimeout();
  const durationMs = Math.max(0, Date.now() - startedAt);
  console.info("[BuzaidAI] Tool finished", {
    requestId: reqTag,
    tool: toolName,
    status: result.status,
    durationMs,
  });
  return result;
}

async function executeBuzaidToolCore(
  toolName: string,
  rawArgs: unknown,
  ctx: AuthorizedBusinessContext,
  cache?: ToolRequestCache,
  options?: { customerMessageMonitoring?: boolean },
): Promise<ToolExecutionResult> {
  const args = asObject(rawArgs);
  const monitoringEnabled = options?.customerMessageMonitoring === true;

  try {
    switch (toolName) {
      case "get_sales_summary": {
        const now = new Date();
        const startDateArg = asString(args.start_date);
        const endDateArg = asString(args.end_date);
        const periodArg = asString(args.period) ?? "today";
        const range = resolveDateRange({
          period: periodArg,
          startDate: startDateArg,
          endDate: endDateArg,
          now,
        });
        const includeRecentComparison =
          asBoolean(args.include_comparison, false) &&
          !startDateArg &&
          !endDateArg &&
          (range.period === "today" ||
            range.period === "yesterday" ||
            range.period === "this_week");
        let fetchStartIso = range.startIso;
        let fetchEndIso = range.endIso;
        if (includeRecentComparison) {
          const yRange = resolveDateRange({ period: "yesterday", now });
          const wRange = resolveDateRange({ period: "this_week", now });
          const mRange = resolveDateRange({ period: "this_month", now });
          const candidates = [range.startIso, yRange.startIso, wRange.startIso, mRange.startIso]
            .filter((v): v is string => Boolean(v));
          fetchStartIso = candidates.sort()[0] ?? range.startIso;
          fetchEndIso = resolveDateRange({ period: "today", now }).endIso;
        }
        const { rows, truncated } = await fetchLedgerRows(
          ctx,
          {
            startIso: fetchStartIso,
            endIso: fetchEndIso,
          },
          cache,
        );
        const summary = summarizeLedger(rows, range, {
          includeRecords: asBoolean(args.include_records, false),
          recordLimit: asInt(args.limit, 15, 1, 25),
        });
        return {
          status: "ok",
          output: {
            ...summary,
            ...(includeRecentComparison
              ? { recentComparison: computeRecentLedgerComparison(rows, now) }
              : {}),
            datasetTruncated: truncated,
          },
        };
      }

      case "compare_sales_periods": {
        const currentRange = resolveDateRange({
          period: asString(args.current_period) ?? "this_month",
        });
        const comparisonRange = resolveDateRange({
          period: asString(args.comparison_period) ?? "last_month",
        });
        const earliestIso =
          currentRange.startIso && comparisonRange.startIso
            ? currentRange.startIso < comparisonRange.startIso
              ? currentRange.startIso
              : comparisonRange.startIso
            : null;
        const latestIso =
          currentRange.endIso && comparisonRange.endIso
            ? currentRange.endIso > comparisonRange.endIso
              ? currentRange.endIso
              : comparisonRange.endIso
            : null;
        const { rows, truncated } = await fetchLedgerRows(
          ctx,
          {
            startIso: earliestIso,
            endIso: latestIso,
          },
          cache,
        );
        return {
          status: "ok",
          output: {
            ...compareLedgerPeriods(rows, currentRange, comparisonRange),
            datasetTruncated: truncated,
          },
        };
      }

      case "get_ledger_summary": {
        const range = resolveDateRange({
          period: asString(args.period) ?? "this_month",
          startDate: asString(args.start_date),
          endDate: asString(args.end_date),
        });
        const entryType = asString(args.entry_type);
        const allowedType =
          entryType === "sale" ||
          entryType === "income" ||
          entryType === "expense" ||
          entryType === "capital" ||
          entryType === "debt"
            ? entryType
            : null;
        const { rows, truncated } = await fetchLedgerRows(
          ctx,
          {
            startIso: range.startIso,
            endIso: range.endIso,
            entryType: allowedType,
          },
          cache,
        );
        return {
          status: "ok",
          output: {
            ...summarizeLedger(rows, range, {
              includeRecords: true,
              recordLimit: asInt(args.limit, 15, 1, 25),
              entryType: allowedType,
            }),
            datasetTruncated: truncated,
          },
        };
      }

      case "get_outstanding_debts": {
        const statusRaw = asString(args.status_filter) ?? "outstanding";
        const statusFilter =
          statusRaw === "all" ||
          statusRaw === "pending" ||
          statusRaw === "partially_paid" ||
          statusRaw === "paid"
            ? statusRaw
            : "outstanding";
        const { debts, payments, paymentsUnavailable } =
          await fetchDebtsAndPayments(ctx, { includePayments: true }, cache);
        return {
          status: "ok",
          output: {
            ...summarizeDebts(debts, payments, {
              statusFilter,
              searchName: asString(args.search_name),
              limit: asInt(args.limit, 20, 1, 30),
            }),
            ...(paymentsUnavailable
              ? {
                  paymentsUnavailable: true,
                  warning:
                    "Debt balances loaded, but repayment history could not be fetched right now.",
                }
              : {}),
          },
        };
      }

      case "get_debt_payments_summary": {
        const range = resolveDateRange({
          period: asString(args.period) ?? "all_time",
        });
        const nameFilter = asString(args.customer_name)?.toLowerCase() ?? "";
        const limit = asInt(args.limit, 15, 1, 25);
        const { debts, payments, paymentsUnavailable } =
          await fetchDebtsAndPayments(ctx, { includePayments: true }, cache);
        if (paymentsUnavailable) {
          return {
            status: "error",
            output: {
              error:
                "Debt repayment history could not be loaded right now. Please try again.",
              retryable: true,
            },
          };
        }
        const debtById = new Map(debts.map((d) => [d.id, d]));

        const matchingPayments = payments.filter((payment) => {
          const debt = debtById.get(payment.debt_id);
          if (!debt) return false;
          if (nameFilter && !debt.full_name.toLowerCase().includes(nameFilter)) {
            return false;
          }
          if (!isTimestampInRange(payment.created_at, range)) {
            return false;
          }
          return true;
        });

        const totalCollected = matchingPayments.reduce(
          (sum, p) => sum + (Number(p.amount) || 0),
          0,
        );

        return {
          status: "ok",
          output: {
            period: range.label,
            currency: "GHS",
            paymentCount: matchingPayments.length,
            totalCollected: Math.round(totalCollected * 100) / 100,
            payments: matchingPayments.slice(0, limit).map((p) => ({
              id: p.id,
              customerName: debtById.get(p.debt_id)?.full_name ?? "Customer",
              amount: Number(p.amount),
              paymentMethod: p.payment_method,
              note: p.note,
              createdAt: p.created_at,
            })),
            recordsTruncated: matchingPayments.length > limit,
          },
        };
      }

      case "get_queue_activity": {
        const now = new Date();
        const customerName = asString(args.customer_name);
        const phoneNumber = asString(args.phone_number);
        const serviceName = asString(args.service_name);
        const includeWaitingList = asBoolean(args.include_waiting_list, true);
        const includeComparison = asBoolean(args.include_comparison, false);
        const range = resolveDateRange({
          period:
            asString(args.period) ??
            (customerName || phoneNumber ? "all_time" : "today"),
          startDate: asString(args.start_date),
          endDate: asString(args.end_date),
          now,
        });

        // Fast path: exact DB-side count queries when no waiting list, filter, or multi-period breakdown is requested
        if (
          !includeWaitingList &&
          !includeComparison &&
          !customerName &&
          !phoneNumber &&
          !serviceName &&
          !cache?.queues
        ) {
          const counts = await fetchQueueCountsForRange(ctx, range);
          return {
            status: "ok",
            output: {
              ...counts,
              datasetTruncated: false,
            },
          };
        }

        const { queues, services, queuesTruncated } =
          await fetchQueuesAndServices(
            ctx,
            { includeSubServices: false },
            cache,
          );
        return {
          status: "ok",
          output: {
            ...summarizeQueues(queues, services, range, {
              includeWaitingList,
              includeRecentComparison: includeComparison,
              limit: asInt(args.limit, 20, 1, 30),
              customerName,
              phoneNumber,
              serviceName,
              now,
            }),
            datasetTruncated: queuesTruncated,
          },
        };
      }

      case "get_services_and_popularity": {
        const { queues, services, serviceSubs, subServicesUnavailable } =
          await fetchQueuesAndServices(
            ctx,
            { includeSubServices: asBoolean(args.include_sub_services, true) },
            cache,
          );
        return {
          status: "ok",
          output: {
            ...summarizeServices(
              services,
              serviceSubs,
              queues,
              asBoolean(args.include_sub_services, true),
            ),
            ...(subServicesUnavailable
              ? {
                  subServicesUnavailable: true,
                  warning:
                    "Services loaded, but sub-service option prices could not be fetched right now.",
                }
              : {}),
          },
        };
      }

      case "get_business_profile": {
        return {
          status: "ok",
          output: summarizeBusinessProfile(ctx.project),
        };
      }

      case "get_business_overview": {
        const range = resolveDateRange({
          period: asString(args.period) ?? "this_week",
        });
        const [ledgerRes, debtRes, queueRes] = await Promise.all([
          fetchLedgerRows(
            ctx,
            {
              startIso: range.startIso,
              endIso: range.endIso,
            },
            cache,
          ),
          fetchDebtsAndPayments(ctx, { includePayments: true }, cache),
          fetchQueuesAndServices(ctx, { includeSubServices: false }, cache),
        ]);
        const finance = summarizeLedger(ledgerRes.rows, range, {
          includeRecords: false,
        });
        const debts = summarizeDebts(debtRes.debts, debtRes.payments, {
          statusFilter: "outstanding",
          limit: 5,
        });
        const queues = summarizeQueues(queueRes.queues, queueRes.services, range, {
          includeWaitingList: false,
        });
        const services = summarizeServices(
          queueRes.services,
          queueRes.serviceSubs,
          queueRes.queues,
          false,
        );
        return {
          status: "ok",
          output: {
            business: summarizeBusinessProfile(ctx.project),
            period: range.label,
            finance,
            debts: debts.summary,
            topDebtors: debts.records,
            queues,
            services: {
              totalServices: services.totalServices,
              mostPopularService: services.mostPopularService,
              topThree: services.services.slice(0, 3),
            },
          },
        };
      }

      case "run_business_analytics": {
        const analysisType = asString(args.analysis_type) ?? "business_insights";
        const defaultPeriod =
          analysisType === "business_insights" ||
          analysisType === "busiest_periods" ||
          analysisType === "service_performance"
            ? "this_month"
            : "this_month";
        const range = resolveDateRange({
          period: asString(args.period) ?? defaultPeriod,
          startDate: asString(args.start_date),
          endDate: asString(args.end_date),
        });
        const limit = asInt(args.limit, 15, 1, 31);

        if (analysisType === "busiest_periods") {
          const [ledgerRes, queueRes] = await Promise.all([
            fetchLedgerRows(
              ctx,
              { startIso: range.startIso, endIso: range.endIso, entryType: "sale" },
              cache,
            ),
            fetchQueuesAndServices(ctx, { includeSubServices: false }, cache),
          ]);
          return {
            status: "ok",
            output: {
              ...analyzeBusiestPeriods(ledgerRes.rows, queueRes.queues, range),
              datasetTruncated: ledgerRes.truncated || queueRes.queuesTruncated,
            },
          };
        }

        if (analysisType === "service_performance") {
          const [ledgerRes, queueRes] = await Promise.all([
            fetchLedgerRows(
              ctx,
              { startIso: range.startIso, endIso: range.endIso, entryType: "sale" },
              cache,
            ),
            fetchQueuesAndServices(ctx, { includeSubServices: true }, cache),
          ]);
          return {
            status: "ok",
            output: {
              ...analyzeServicePerformance(
                queueRes.services,
                queueRes.serviceSubs,
                queueRes.queues,
                ledgerRes.rows,
                range,
              ),
              datasetTruncated: ledgerRes.truncated || queueRes.queuesTruncated,
            },
          };
        }

        if (analysisType === "group_ledger") {
          const groupRaw = asString(args.group_by) ?? "day";
          const groupBy =
            groupRaw === "weekday" ||
            groupRaw === "hour" ||
            groupRaw === "type" ||
            groupRaw === "service_mode"
              ? groupRaw
              : "day";
          const entryRaw = asString(args.entry_type);
          const entryType =
            entryRaw === "sale" ||
            entryRaw === "income" ||
            entryRaw === "expense" ||
            entryRaw === "capital" ||
            entryRaw === "debt"
              ? entryRaw
              : null;
          const ledgerRes = await fetchLedgerRows(
            ctx,
            {
              startIso: range.startIso,
              endIso: range.endIso,
              entryType,
            },
            cache,
          );
          return {
            status: "ok",
            output: {
              ...groupLedgerByDimension(ledgerRes.rows, range, groupBy, {
                entryType,
                searchText: asString(args.search_text),
                limit,
              }),
              datasetTruncated: ledgerRes.truncated,
            },
          };
        }

        if (analysisType === "group_queues") {
          const groupRaw = asString(args.group_by) ?? "day";
          const groupBy =
            groupRaw === "weekday" ||
            groupRaw === "hour" ||
            groupRaw === "service" ||
            groupRaw === "status" ||
            groupRaw === "mode"
              ? groupRaw
              : "day";
          const queueRes = await fetchQueuesAndServices(
            ctx,
            { includeSubServices: false },
            cache,
          );
          return {
            status: "ok",
            output: {
              ...groupQueuesByDimension(
                queueRes.queues,
                queueRes.services,
                range,
                groupBy,
                { limit },
              ),
              datasetTruncated: queueRes.queuesTruncated,
            },
          };
        }

        if (analysisType === "group_debts") {
          const groupRaw = asString(args.group_by) ?? "status";
          const groupBy =
            groupRaw === "payment_method" || groupRaw === "overdue"
              ? groupRaw
              : "status";
          const debtRes = await fetchDebtsAndPayments(
            ctx,
            { includePayments: groupBy === "payment_method" },
            cache,
          );
          return {
            status: "ok",
            output: groupDebtsByDimension(
              debtRes.debts,
              debtRes.payments,
              groupBy,
            ),
          };
        }

        // Default: business_insights combining finance, comparison, debts, queues, busiest days, and services
        const compareRaw = asString(args.compare_period);
        const previousRange = compareRaw
          ? resolveDateRange({ period: compareRaw })
          : resolveComparisonRange(range);
        const earliestIso =
          range.startIso && previousRange.startIso
            ? range.startIso < previousRange.startIso
              ? range.startIso
              : previousRange.startIso
            : null;
        const latestIso =
          range.endIso && previousRange.endIso
            ? range.endIso > previousRange.endIso
              ? range.endIso
              : previousRange.endIso
            : null;

        const [ledgerRes, debtRes, queueRes] = await Promise.all([
          fetchLedgerRows(ctx, { startIso: earliestIso, endIso: latestIso }, cache),
          fetchDebtsAndPayments(ctx, { includePayments: true }, cache),
          fetchQueuesAndServices(ctx, { includeSubServices: false }, cache),
        ]);

        return {
          status: "ok",
          output: {
            business: summarizeBusinessProfile(ctx.project),
            ...analyzeBusinessInsights(
              ledgerRes.rows,
              debtRes.debts,
              debtRes.payments,
              queueRes.queues,
              queueRes.services,
              range,
              previousRange,
            ),
            datasetTruncated: ledgerRes.truncated || queueRes.queuesTruncated,
          },
        };
      }

      case "inspect_database_capabilities": {
        return {
          status: "ok",
          output: inspectDatabaseCapabilities(asString(args.topic)),
        };
      }

      case "propose_record_sale": {
        const validation = validateSaleProposal({
          amount: args.amount,
          description: args.description,
          service_mode: args.service_mode,
        });
        if (!validation.ok) {
          return { status: "error", output: { error: validation.error } };
        }
        const actionId = crypto.randomUUID();
        const { token, expiresAt } = signPendingActionToken({
          actionId,
          userId: ctx.user.id,
          projectId: ctx.project.id,
          payload: validation.payload,
        });
        const salePayload = validation.payload;
        if (salePayload.actionType !== "record_sale") {
          return { status: "error", output: { error: "Invalid sale proposal." } };
        }
        const pendingAction: AiPendingAction = {
          id: actionId,
          title: `Record sale of ${formatGhs(salePayload.amount)}`,
          summary: "Review and confirm to save this sale to your business ledger for today.",
          details: [
            { label: "Business", value: ctx.project.business_name },
            { label: "Entry type", value: "Sale" },
            { label: "Amount", value: formatGhs(salePayload.amount) },
            {
              label: "Description",
              value: salePayload.description ?? "Recorded via BuzAid AI",
            },
          ],
          token,
          expiresAt,
          payload: salePayload,
          status: "pending",
        };
        return {
          status: "ok",
          pendingAction,
          output: {
            requiresConfirmation: true,
            message:
              `Prepared a confirmation card to record a sale of ${formatGhs(salePayload.amount)}. Tell the owner it is NOT saved yet and ask them to click "Confirm & save" on the confirmation card.`,
          },
        };
      }

      case "propose_record_ledger_entry": {
        const validation = validateLedgerEntryProposal({
          type: args.type,
          amount: args.amount,
          description: args.description,
        });
        if (!validation.ok) {
          return { status: "error", output: { error: validation.error } };
        }
        const payload = validation.payload;
        if (payload.actionType !== "record_ledger_entry") {
          return { status: "error", output: { error: "Invalid ledger proposal." } };
        }
        const actionId = crypto.randomUUID();
        const { token, expiresAt } = signPendingActionToken({
          actionId,
          userId: ctx.user.id,
          projectId: ctx.project.id,
          payload,
        });
        const typeLabel =
          payload.entryType.charAt(0).toUpperCase() + payload.entryType.slice(1);
        const pendingAction: AiPendingAction = {
          id: actionId,
          title: `Record ${payload.entryType} of ${formatGhs(payload.amount)}`,
          summary: `Review and confirm to add this ${payload.entryType} record to your ledger.`,
          details: [
            { label: "Business", value: ctx.project.business_name },
            { label: "Entry type", value: typeLabel },
            { label: "Amount", value: formatGhs(payload.amount) },
            {
              label: "Description",
              value: payload.description ?? `${typeLabel} recorded via BuzAid AI`,
            },
          ],
          token,
          expiresAt,
          payload,
          status: "pending",
        };
        return {
          status: "ok",
          pendingAction,
          output: {
            requiresConfirmation: true,
            message:
              `Prepared a confirmation card to record an ${payload.entryType} of ${formatGhs(payload.amount)}. Remind the owner that nothing is saved until they click "Confirm & save".`,
          },
        };
      }

      case "propose_record_debt_payment": {
        const debtId = asString(args.debt_id);
        const customerName = sanitizeUserText(args.customer_name, 120);
        const { debts } = await fetchDebtsAndPayments(
          ctx,
          { includePayments: false },
          cache,
        );
        const openDebts = debts.filter((d) => computeDebtBalance(d) > 0);

        const matches = debtId
          ? openDebts.filter((d) => d.id === debtId)
          : customerName
            ? openDebts.filter((d) =>
                d.full_name.toLowerCase().includes(customerName.toLowerCase()),
              )
            : [];

        if (matches.length === 0) {
          return {
            status: "error",
            output: {
              error: customerName
                ? `No open debt was found matching "${customerName}".`
                : "Please specify which customer or debt record the payment is for.",
              openDebts: openDebts.slice(0, 8).map((d) => ({
                id: d.id,
                fullName: d.full_name,
                remainingBalance: computeDebtBalance(d),
              })),
            },
          };
        }

        if (matches.length > 1) {
          return {
            status: "error",
            output: {
              error: "Multiple open debts matched that name. Please clarify which one to apply the payment to.",
              matches: matches.slice(0, 8).map((d) => ({
                id: d.id,
                fullName: d.full_name,
                remainingBalance: computeDebtBalance(d),
                dueDate: d.due_date,
              })),
            },
          };
        }

        const targetDebt = matches[0];
        const currentBalance = computeDebtBalance(targetDebt);
        const validation = validateDebtPaymentProposal({
          debtId: targetDebt.id,
          customerName: targetDebt.full_name,
          currentBalance,
          amount: args.amount,
          payment_method: args.payment_method,
          note: args.note,
        });

        if (!validation.ok) {
          return { status: "error", output: { error: validation.error } };
        }

        const payload = validation.payload;
        if (payload.actionType !== "record_debt_payment") {
          return { status: "error", output: { error: "Invalid debt payment proposal." } };
        }
        const actionId = crypto.randomUUID();
        const { token, expiresAt } = signPendingActionToken({
          actionId,
          userId: ctx.user.id,
          projectId: ctx.project.id,
          payload,
        });
        const newBalance = Math.max(0, Math.round((currentBalance - payload.amount) * 100) / 100);
        const pendingAction: AiPendingAction = {
          id: actionId,
          title: `Record debt payment of ${formatGhs(payload.amount)}`,
          summary: `Apply repayment for ${payload.customerName}. Nothing is saved until confirmed.`,
          details: [
            { label: "Customer", value: payload.customerName },
            { label: "Payment amount", value: formatGhs(payload.amount) },
            { label: "Current balance", value: formatGhs(currentBalance) },
            { label: "Balance after payment", value: formatGhs(newBalance) },
            ...(payload.paymentMethod
              ? [{ label: "Payment method", value: payload.paymentMethod }]
              : []),
            ...(payload.note ? [{ label: "Note", value: payload.note }] : []),
          ],
          token,
          expiresAt,
          payload,
          status: "pending",
        };
        return {
          status: "ok",
          pendingAction,
          output: {
            requiresConfirmation: true,
            message:
              `Prepared a confirmation card for a ${formatGhs(payload.amount)} debt payment from ${payload.customerName} (remaining balance would become ${formatGhs(newBalance)}). Remind the owner to click "Confirm & save" to execute it.`,
          },
        };
      }

      case "get_customer_messages_overview": {
        if (!monitoringEnabled) {
          return {
            status: "error",
            output: {
              error:
                "AI Customer Message Monitoring is disabled. Enable it in Settings before checking customer messages.",
            },
          };
        }

        const filter = asString(args.filter) ?? "all";
        const limit = asInt(args.limit, 15, 1, 25);

        const members = await fetchConversationMembersCached(ctx, cache);
        const ownerConversationIds = new Set(
          members
            .filter((row) => row.user_id === ctx.user.id)
            .map((row) => row.conversation_id),
        );

        const customerByConversation = new Map<string, string>();
        for (const row of members) {
          if (
            ownerConversationIds.has(row.conversation_id) &&
            row.user_id !== ctx.user.id
          ) {
            customerByConversation.set(row.conversation_id, row.user_id);
          }
        }

        const conversationIds = Array.from(ownerConversationIds);
        if (conversationIds.length === 0) {
          return {
            status: "ok",
            output: {
              totalConversations: 0,
              unreadConversations: 0,
              unansweredConversations: 0,
              conversations: [],
            },
          };
        }

        const customerIds = Array.from(
          new Set(Array.from(customerByConversation.values())),
        );

        const convIdChunks = chunkArray(conversationIds);
        const [messagesChunks, nameByUserId] = await Promise.all([
          mapWithConcurrencyLimit(convIdChunks, 4, async (chunk) => {
            const res = await ctx.supabase
              .from("messages")
              .select(
                "id, conversation_id, sender_id, content, is_read, attachments, user_deleted, created_at",
              )
              .in("conversation_id", chunk)
              .eq("user_deleted", false)
              .order("created_at", { ascending: false })
              .limit(200);
            if (res.error) throw res.error;
            return res.data ?? [];
          }),
          fetchRoleNamesCached(ctx, customerIds, cache),
        ]);
        const messagesRes = { data: messagesChunks.flat() };

        const messagesByConv = new Map<
          string,
          Array<{
            id: string;
            sender_id: string;
            content: string | null;
            is_read: boolean;
            attachments: unknown;
            created_at: string;
          }>
        >();

        for (const msg of messagesRes.data ?? []) {
          if (!msg.sender_id || msg.sender_id === "announcement") continue;
          const list = messagesByConv.get(msg.conversation_id) ?? [];
          list.push(msg);
          messagesByConv.set(msg.conversation_id, list);
        }

        const complaintPattern =
          /\b(complain|complaint|angry|bad|terrible|rude|late|wrong|broken|refund|overcharge|double\s*charge|payment\s*(?:issue|fail|problem|error)|scam|disappoint|unhappy|issue|problem|urgent|emergency|fix|help)\b/i;
        const inquiryPattern =
          /\b(price|cost|how\s+much|open|close|hours|time|available|availability|book|appointment|slot|when|where|service|menu)\b/i;

        const summaries = conversationIds
          .map((conversationId) => {
            const convMessages = messagesByConv.get(conversationId) ?? [];
            if (convMessages.length === 0) return null;
            const latest = convMessages[0];
            const customerId = customerByConversation.get(conversationId) ?? null;
            const customerName =
              (customerId ? nameByUserId.get(customerId) : null) ?? "Customer";

            const unreadCount = convMessages.filter(
              (m) => m.sender_id !== ctx.user.id && !m.is_read,
            ).length;

            let unansweredFollowUps = 0;
            for (const m of convMessages) {
              if (m.sender_id === ctx.user.id) break;
              unansweredFollowUps += 1;
            }
            const awaitingReply = unansweredFollowUps > 0;
            const latestText =
              latest.content?.trim() ||
              (Array.isArray(latest.attachments) && latest.attachments.length > 0
                ? "[Sent attachment]"
                : "");

            const waitingMinutes = awaitingReply
              ? Math.max(
                  0,
                  Math.round(
                    (Date.now() - new Date(latest.created_at).getTime()) / 60_000,
                  ),
                )
              : 0;

            const isComplaint =
              awaitingReply && complaintPattern.test(latestText);
            let priorityHint: "high" | "normal" | "low" = "low";
            if (
              awaitingReply &&
              (isComplaint || unansweredFollowUps >= 2 || waitingMinutes >= 120)
            ) {
              priorityHint = "high";
            } else if (
              awaitingReply &&
              (inquiryPattern.test(latestText) || latestText.includes("?") || latestText.length >= 18)
            ) {
              priorityHint = "normal";
            }

            return {
              conversationId,
              customerName,
              unreadCount,
              awaitingReply,
              unansweredFollowUps,
              waitingMinutes,
              priorityHint,
              isComplaint,
              lastMessagePreview: latestText.slice(0, 160),
              lastMessageFrom:
                latest.sender_id === ctx.user.id ? "business" : "customer",
              lastMessageAt: latest.created_at,
            };
          })
          .filter((item): item is NonNullable<typeof item> => item !== null)
          .sort((a, b) => {
            const rank = { high: 0, normal: 1, low: 2 };
            if (a.awaitingReply !== b.awaitingReply) {
              return a.awaitingReply ? -1 : 1;
            }
            if (rank[a.priorityHint] !== rank[b.priorityHint]) {
              return rank[a.priorityHint] - rank[b.priorityHint];
            }
            return b.lastMessageAt.localeCompare(a.lastMessageAt);
          });

        const filtered = summaries.filter((item) => {
          if (filter === "unread") return item.unreadCount > 0;
          if (filter === "unanswered") return item.awaitingReply;
          if (filter === "high_priority") return item.priorityHint === "high";
          if (filter === "complaints") return item.isComplaint;
          return true;
        });

        return {
          status: "ok",
          output: {
            totalConversations: summaries.length,
            unreadConversations: summaries.filter((s) => s.unreadCount > 0).length,
            unansweredConversations: summaries.filter((s) => s.awaitingReply).length,
            highPriorityCount: summaries.filter((s) => s.priorityHint === "high").length,
            filterApplied: filter,
            conversations: filtered.slice(0, limit),
            note: "No messages were marked as read.",
          },
        };
      }

      case "get_customer_conversation": {
        if (!monitoringEnabled) {
          return {
            status: "error",
            output: {
              error:
                "AI Customer Message Monitoring is disabled. Enable it in Settings before reading customer conversations.",
            },
          };
        }

        const requestedConvId = asString(args.conversation_id);
        const requestedName = asString(args.customer_name)?.toLowerCase() ?? "";
        const limit = asInt(args.limit, 18, 1, 25);

        const members = await fetchConversationMembersCached(ctx, cache);
        const ownerConvIds = new Set(
          members
            .filter((row) => row.user_id === ctx.user.id)
            .map((row) => row.conversation_id),
        );

        let targetConvId =
          requestedConvId && ownerConvIds.has(requestedConvId)
            ? requestedConvId
            : null;
        let customerId: string | null = null;

        const customerIds = Array.from(
          new Set(
            members
              .filter(
                (row) =>
                  ownerConvIds.has(row.conversation_id) &&
                  row.user_id !== ctx.user.id,
              )
              .map((row) => row.user_id),
          ),
        );

        const nameByUser = await fetchRoleNamesCached(ctx, customerIds, cache);

        if (!targetConvId && requestedName) {
          const match = members.find((row) => {
            if (
              !ownerConvIds.has(row.conversation_id) ||
              row.user_id === ctx.user.id
            ) {
              return false;
            }
            const name = nameByUser.get(row.user_id)?.toLowerCase() ?? "";
            return name.includes(requestedName);
          });
          if (match) {
            targetConvId = match.conversation_id;
            customerId = match.user_id;
          }
        } else if (targetConvId) {
          customerId =
            members.find(
              (row) =>
                row.conversation_id === targetConvId &&
                row.user_id !== ctx.user.id,
            )?.user_id ?? null;
        }

        if (!targetConvId) {
          return {
            status: "error",
            output: {
              error:
                "No matching customer conversation was found in your business.",
            },
          };
        }

        const [messagesRes, allServices] = await Promise.all([
          ctx.supabase
            .from("messages")
            .select("id, sender_id, content, is_read, attachments, created_at")
            .eq("conversation_id", targetConvId)
            .eq("user_deleted", false)
            .order("created_at", { ascending: false })
            .limit(limit),
          fetchServicesCached(ctx, cache),
        ]);

        if (messagesRes.error) throw messagesRes.error;

        const customerName =
          (customerId ? nameByUser.get(customerId) : null) ?? "Customer";

        return {
          status: "ok",
          output: {
            conversationId: targetConvId,
            customerName,
            messages: [...(messagesRes.data ?? [])].reverse().map((m) => ({
              sender: m.sender_id === ctx.user.id ? "business" : "customer",
              content:
                m.content?.trim() ||
                (Array.isArray(m.attachments) && m.attachments.length > 0
                  ? "[Attachment]"
                  : ""),
              isRead: m.is_read,
              createdAt: m.created_at,
            })),
            businessHours: ctx.project.working_hours,
            services: allServices.slice(0, 20).map((s) => ({
              service_name: s.service_name,
              category: s.category,
              price: s.price,
            })),
            note: "Read-only lookup; no messages were marked as read.",
          },
        };
      }

      case "propose_customer_reply": {
        if (!monitoringEnabled) {
          return {
            status: "error",
            output: {
              error:
                "AI Customer Message Monitoring is disabled. Enable it in Settings before preparing reply drafts.",
            },
          };
        }

        const conversationId = asString(args.conversation_id) ?? "";
        const allMembers = await fetchConversationMembersCached(ctx, cache);
        const convMembers = allMembers.filter(
          (row) => row.conversation_id === conversationId,
        );
        const ownerInConv = convMembers.some(
          (row) => row.user_id === ctx.user.id,
        );
        if (!ownerInConv) {
          return {
            status: "error",
            output: {
              error: "That conversation does not belong to your business.",
            },
          };
        }

        const customerId =
          convMembers.find((row) => row.user_id !== ctx.user.id)
            ?.user_id ?? null;

        let customerName = asString(args.customer_name) ?? "";
        if (!customerName && customerId) {
          const names = await fetchRoleNamesCached(ctx, [customerId], cache);
          customerName = names.get(customerId) || "Customer";
        }

        const validation = validateCustomerReplyProposal({
          conversationId,
          customerId,
          customerName: customerName || "Customer",
          replyText: args.reply_text,
        });
        if (!validation.ok) {
          return { status: "error", output: { error: validation.error } };
        }

        const payload = validation.payload;
        if (payload.actionType !== "send_customer_reply") {
          return { status: "error", output: { error: "Invalid reply draft." } };
        }

        const actionId = crypto.randomUUID();
        const { token, expiresAt } = signPendingActionToken({
          actionId,
          userId: ctx.user.id,
          projectId: ctx.project.id,
          payload,
        });

        const pendingAction: AiPendingAction = {
          id: actionId,
          title: `Reply draft for ${payload.customerName}`,
          summary:
            "Review this draft carefully. Edit it in Inbox, cancel it, or click Confirm & send.",
          details: [
            { label: "Customer", value: payload.customerName },
            { label: "Draft message", value: payload.replyText },
          ],
          token,
          expiresAt,
          payload,
          status: "pending",
        };

        return {
          status: "ok",
          pendingAction,
          output: {
            requiresConfirmation: true,
            message: `Prepared a reply draft card for ${payload.customerName}. Tell the owner it has NOT been sent yet and they can edit it in Inbox, reject it, or click Confirm & send.`,
          },
        };
      }

      case "search_customers": {
        const rawQuery = sanitizeUserText(args.query, 80);
        if (!rawQuery || rawQuery.length < 2) {
          return {
            status: "error",
            output: {
              error: "Please provide at least 2 characters of a customer name or phone number.",
            },
          };
        }
        const limit = asInt(args.limit, 10, 1, 20);
        const queryLower = rawQuery.toLowerCase();
        const queryDigits = rawQuery.replace(/\D/g, "");

        const matchesText = (name: string | null | undefined, phone: string | null | undefined) => {
          const nameHit = Boolean(name && name.toLowerCase().includes(queryLower));
          const phoneRawHit = Boolean(phone && phone.toLowerCase().includes(queryLower));
          const phoneDigits = phone ? phone.replace(/\D/g, "") : "";
          const phoneDigitHit = Boolean(
            queryDigits.length >= 4 && phoneDigits.includes(queryDigits),
          );
          return nameHit || phoneRawHit || phoneDigitHit;
        };

        const [queueBundle, debtBundle, convMembers] = await Promise.all([
          fetchQueuesAndServices(ctx, { includeSubServices: false }, cache),
          fetchDebtsAndPayments(ctx, { includePayments: true }, cache),
          monitoringEnabled
            ? fetchConversationMembersCached(ctx, cache).catch(() => [] as ConversationMemberRow[])
            : Promise.resolve([] as ConversationMemberRow[]),
        ]);

        const serviceNameById = new Map(
          queueBundle.services.map((s) => [s.id, s.service_name]),
        );

        const matchingQueues = queueBundle.queues.filter((q) =>
          matchesText(q.name, q.phone_number),
        );
        const queueGroups = new Map<
          string,
          {
            name: string;
            phone_number: string | null;
            visits: number;
            servedCount: number;
            cancelledCount: number;
            activeStatus: "waiting" | "called" | null;
            lastService: string | null;
            lastVisitAt: string;
          }
        >();

        for (const q of matchingQueues) {
          const key = `${(q.name ?? "").trim().toLowerCase()}|${(q.phone_number ?? "").replace(/\D/g, "")}`;
          const existing = queueGroups.get(key);
          const isActive = !q.served && !q.cancelled;
          const activeStatus: "waiting" | "called" | null = isActive
            ? q.called_at
              ? "called"
              : "waiting"
            : null;
          const serviceName = q.service_id ? serviceNameById.get(q.service_id) ?? null : null;

          if (!existing) {
            queueGroups.set(key, {
              name: q.name?.trim() || "Customer",
              phone_number: q.phone_number ?? null,
              visits: 1,
              servedCount: q.served ? 1 : 0,
              cancelledCount: q.cancelled ? 1 : 0,
              activeStatus,
              lastService: serviceName,
              lastVisitAt: q.created_at,
            });
          } else {
            existing.visits += 1;
            if (q.served) existing.servedCount += 1;
            if (q.cancelled) existing.cancelledCount += 1;
            if (!existing.activeStatus && activeStatus) {
              existing.activeStatus = activeStatus;
            }
            if (q.created_at > existing.lastVisitAt) {
              existing.lastVisitAt = q.created_at;
              existing.lastService = serviceName;
            }
          }
        }

        const queueMatches = Array.from(queueGroups.values())
          .sort((a, b) => b.lastVisitAt.localeCompare(a.lastVisitAt))
          .slice(0, limit);

        const paymentsByDebt = new Map<
          string,
          Array<{ amount: number; payment_method: string | null; created_at: string }>
        >();
        for (const p of debtBundle.payments) {
          const list = paymentsByDebt.get(p.debt_id) ?? [];
          if (list.length < 3) {
            list.push({
              amount: Number(p.amount),
              payment_method: p.payment_method,
              created_at: p.created_at,
            });
          }
          paymentsByDebt.set(p.debt_id, list);
        }

        const debtMatches = debtBundle.debts
          .filter((d) => matchesText(d.full_name, d.phone_number))
          .slice(0, limit)
          .map((d) => ({
            id: d.id,
            full_name: d.full_name,
            phone_number: d.phone_number,
            amount: Number(d.amount),
            amount_paid: Number(d.amount_paid),
            remaining_balance: computeDebtBalance(d),
            status: d.status,
            due_date: d.due_date,
            recent_payments: paymentsByDebt.get(d.id) ?? [],
          }));

        let inboxMatches: Array<{ conversation_id: string; customer_name: string }> = [];
        if (monitoringEnabled && convMembers.length > 0) {
          const ownerConvIds = new Set(
            convMembers
              .filter((row) => row.user_id === ctx.user.id)
              .map((row) => row.conversation_id),
          );
          const customerRows = convMembers.filter(
            (row) => ownerConvIds.has(row.conversation_id) && row.user_id !== ctx.user.id,
          );
          const customerIds = Array.from(new Set(customerRows.map((row) => row.user_id)));
          if (customerIds.length > 0) {
            const nameByUser = await fetchRoleNamesCached(ctx, customerIds, cache);
            inboxMatches = customerRows
              .map((row) => ({
                conversation_id: row.conversation_id,
                customer_name: nameByUser.get(row.user_id) || "Customer",
              }))
              .filter((entry) => entry.customer_name.toLowerCase().includes(queryLower))
              .slice(0, limit);
          }
        }

        return {
          status: "ok",
          output: {
            query: rawQuery,
            queueMatches,
            debtMatches,
            ...(monitoringEnabled
              ? { inboxMatches }
              : {
                  inboxMatchesNote:
                    "AI Customer Message Monitoring is OFF; inbox conversations were not searched.",
                }),
            totalQueueRowsMatched: matchingQueues.length,
            totalDebtRowsMatched: debtMatches.length,
            queuesDatasetTruncated: queueBundle.queuesTruncated,
            note: "Walk-in/phoneless queues and ledger sales do not share a unified customer ID; matches are grouped by name and phone.",
          },
        };
      }

      case "get_business_engagement": {
        const [savedRes, reqStatusesRes, codeCountRes, reportsRes] =
          await Promise.all([
            ctx.supabase
              .from("saved_businesses")
              .select("id", { count: "exact", head: true })
              .eq("project_id", ctx.project.id),
            ctx.supabase
              .from("queue_service_requests")
              .select("status", { count: "exact" })
              .eq("project_id", ctx.project.id)
              .eq("owner_id", ctx.user.id)
              .limit(1000),
            ctx.supabase
              .from("queue_code")
              .select("id", { count: "exact", head: true })
              .eq("project_id", ctx.project.id),
            ctx.supabase
              .from("reports")
              .select("reason, status, created_at", { count: "exact" })
              .eq("project_id", ctx.project.id)
              .order("created_at", { ascending: false })
              .limit(50),
          ]);

        const partialWarnings: string[] = [];
        if (savedRes.error) partialWarnings.push("saved_businesses unavailable");
        if (reqStatusesRes.error) partialWarnings.push("queue_service_requests unavailable");
        if (codeCountRes.error) partialWarnings.push("queue_code count unavailable");
        if (reportsRes.error) partialWarnings.push("reports unavailable");

        const reqCounts = { total: 0, pending: 0, approved: 0, declined: 0 };
        if (!reqStatusesRes.error) {
          const rows = reqStatusesRes.data ?? [];
          reqCounts.total = reqStatusesRes.count ?? rows.length;
          for (const row of rows) {
            if (row.status === "pending") reqCounts.pending += 1;
            else if (row.status === "approved") reqCounts.approved += 1;
            else if (row.status === "declined") reqCounts.declined += 1;
          }
        }

        const reportRows = reportsRes.error ? [] : (reportsRes.data ?? []);
        const reportCounts = {
          total: reportsRes.error ? 0 : (reportsRes.count ?? reportRows.length),
          pending: 0,
          reviewing: 0,
          resolved: 0,
          rejected: 0,
        };
        for (const r of reportRows) {
          if (r.status === "pending") reportCounts.pending += 1;
          else if (r.status === "reviewing") reportCounts.reviewing += 1;
          else if (r.status === "resolved") reportCounts.resolved += 1;
          else if (r.status === "rejected") reportCounts.rejected += 1;
        }

        return {
          status: "ok",
          output: {
            savedBusinessCount: savedRes.error ? null : (savedRes.count ?? 0),
            queueServiceRequests: reqStatusesRes.error ? null : reqCounts,
            queueCheckInCodeCount: codeCountRes.error ? null : (codeCountRes.count ?? 0),
            reports: reportsRes.error
              ? null
              : {
                  counts: reportCounts,
                  recent: reportRows.slice(0, 5).map((r) => ({
                    reason: r.reason,
                    status: r.status,
                    created_at: r.created_at,
                  })),
                },
            datasetTruncated:
              !reqStatusesRes.error &&
              (reqStatusesRes.count ?? 0) > (reqStatusesRes.data?.length ?? 0),
            ...(partialWarnings.length > 0 ? { partialWarnings } : {}),
            privacyNote:
              "Aggregate counts only. Customer user IDs, reporter identities, and raw check-in codes are never exposed.",
          },
        };
      }

      case "propose_update_business_profile": {
        const validation = validateBusinessProfileUpdateProposal(args);
        if (!validation.ok) {
          return { status: "error", output: { error: validation.error } };
        }
        const payload = validation.payload;
        if (payload.actionType !== "update_business_profile") {
          return { status: "error", output: { error: "Invalid profile update proposal." } };
        }

        const labelMap: Record<keyof typeof payload.updates, string> = {
          business_name: "Business name",
          category: "Category",
          description: "Description",
          country: "Country",
          city: "City",
          town: "Town",
          village: "Village",
          suburb: "Suburb",
          working_hours: "Working hours",
        };

        const formatField = (val: unknown) => {
          if (val === null || val === undefined || val === "") return "Not set";
          if (typeof val === "object") return JSON.stringify(val);
          return String(val);
        };

        const details: Array<{ label: string; value: string }> = [];
        for (const [key, nextVal] of Object.entries(payload.updates)) {
          const typedKey = key as keyof typeof payload.updates;
          const currentVal = ctx.project[typedKey];
          details.push({
            label: labelMap[typedKey] ?? key,
            value: `${formatField(currentVal)} → ${formatField(nextVal)}`,
          });
        }

        const actionId = crypto.randomUUID();
        const { token, expiresAt } = signPendingActionToken({
          actionId,
          userId: ctx.user.id,
          projectId: ctx.project.id,
          payload,
        });

        const pendingAction: AiPendingAction = {
          id: actionId,
          title: `Update ${ctx.project.business_name} profile`,
          summary:
            "Review the changes below before saving them to your business profile.",
          details,
          token,
          expiresAt,
          payload,
          status: "pending",
        };

        return {
          status: "ok",
          pendingAction,
          output: {
            requiresConfirmation: true,
            updatedFields: Object.keys(payload.updates),
            message:
              "Prepared a confirmation card for the business profile update. Tell the owner NOTHING has been saved yet until they click Confirm & save.",
          },
        };
      }

      default:
        return {
          status: "error",
          output: { error: `Tool "${toolName}" is not an approved BuzAid AI tool.` },
        };
    }
  } catch (error) {
    const errRecord =
      error && typeof error === "object"
        ? (error as { code?: unknown; name?: unknown; message?: unknown })
        : {};
    const rawMsg =
      typeof errRecord.message === "string"
        ? errRecord.message.replace(/\s+/g, " ").trim().slice(0, 180)
        : "";
    console.error("[BuzaidAI] Tool execution failed", {
      tool: toolName,
      errorName: typeof errRecord.name === "string" ? errRecord.name : "Error",
      errorCode:
        typeof errRecord.code === "string" || typeof errRecord.code === "number"
          ? String(errRecord.code)
          : undefined,
      diagnosticHint: rawMsg || undefined,
    });
    return {
      status: "error",
      output: {
        error:
          "Unable to read the requested business records right now. Tell the owner this lookup failed (do NOT report zero or empty data) and suggest trying again.",
        queryFailed: true,
        retryable: true,
      },
    };
  }
}
