import "server-only";

import crypto from "node:crypto";
import type { AuthorizedBusinessContext } from "./auth";
import {
  analyzeBusiestPeriods,
  analyzeBusinessInsights,
  analyzeServicePerformance,
  compareLedgerPeriods,
  computeDebtBalance,
  formatGhs,
  groupDebtsByDimension,
  groupLedgerByDimension,
  groupQueuesByDimension,
  resolveComparisonRange,
  resolveDateRange,
  summarizeBusinessProfile,
  summarizeDebts,
  summarizeLedger,
  summarizeQueues,
  summarizeServices,
  type QueueRowForAi,
} from "./analytics";
import { inspectDatabaseCapabilities } from "./schema-map";
import type { AiPendingAction } from "./config";
import {
  sanitizeUserText,
  signPendingActionToken,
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
      "Retrieve sales, revenue, income, expenses, and net cash totals from business_ledger for a specific period or date range (Ghana GMT/UTC+0). Always call this tool before answering questions about daily, weekly, monthly, or custom-date sales.",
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
            "this_month",
            "last_month",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
          description: "Preset reporting period in Ghana time (GMT/UTC+0).",
        },
        start_date: {
          type: "string",
          description: "Optional custom start date in YYYY-MM-DD format.",
        },
        end_date: {
          type: "string",
          description: "Optional custom end date in YYYY-MM-DD format.",
        },
        include_records: {
          type: "boolean",
          description: "Set true to include recent individual sale entries (up to 25).",
        },
        limit: {
          type: "integer",
          description: "Maximum individual entries to include (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "compare_sales_periods",
    description:
      "Compare sales, revenue, expenses, and net cash between two time periods (for example this_month vs last_month, or this_week vs last_week).",
    parameters: {
      type: "object",
      properties: {
        current_period: {
          type: "string",
          enum: [
            "today",
            "this_week",
            "this_month",
            "last_7_days",
            "last_30_days",
          ],
          description: "The primary/current period.",
        },
        comparison_period: {
          type: "string",
          enum: [
            "yesterday",
            "last_week",
            "last_month",
            "last_7_days",
            "last_30_days",
          ],
          description: "The earlier period to compare against.",
        },
      },
      required: ["current_period", "comparison_period"],
    },
  },
  {
    type: "function" as const,
    name: "get_ledger_summary",
    description:
      "Retrieve business_ledger summary and individual records filtered by entry type (sale, income, expense, capital, or debt) and period.",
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
            "this_month",
            "last_month",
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
          description: "Optional ledger entry type filter.",
        },
        limit: {
          type: "integer",
          description: "Maximum individual entries to include (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_outstanding_debts",
    description:
      "Retrieve debt records and total outstanding balances from business_debts for this business. Never exposes private Ghana Card documents.",
    parameters: {
      type: "object",
      properties: {
        status_filter: {
          type: "string",
          enum: ["outstanding", "all", "pending", "partially_paid", "paid"],
          description: "Defaults to 'outstanding' (remaining balance > 0).",
        },
        search_name: {
          type: "string",
          description: "Optional customer or lender name filter.",
        },
        limit: {
          type: "integer",
          description: "Maximum debt records to return (1-30).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_debt_payments_summary",
    description:
      "Retrieve repayment history from debt_payments linked to this business's debts, optionally filtered by customer name or period.",
    parameters: {
      type: "object",
      properties: {
        customer_name: {
          type: "string",
          description: "Optional customer or lender name filter.",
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
          description: "Maximum repayment entries to return (1-25).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_queue_activity",
    description:
      "Retrieve live queue counts (waiting/called customers), queue activity (joined, served, cancelled) for a period, and optionally the current waiting queue list.",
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
            "this_month",
            "last_month",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
        },
        include_waiting_list: {
          type: "boolean",
          description: "Set true to list currently waiting and called customers in order.",
        },
        limit: {
          type: "integer",
          description: "Maximum active customers to return (1-30).",
        },
      },
    },
  },
  {
    type: "function" as const,
    name: "get_services_and_popularity",
    description:
      "Retrieve all registered services (and sub-service options) for this business alongside queue demand, waiting counts, served counts, and the most popular service.",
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
      "Retrieve the authenticated business owner's business profile, category, location, description, and working hours.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    type: "function" as const,
    name: "get_business_overview",
    description:
      "Compile a comprehensive snapshot combining sales/finance, outstanding debts, live queue activity, most popular service, and business profile for a given period (defaults to this_week).",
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
            "this_month",
            "last_month",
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
            "this_month",
            "last_month",
            "last_7_days",
            "last_30_days",
            "all_time",
          ],
          description: "Primary period in Ghana time (GMT/UTC+0). Defaults to this_month for insights/busiest/services.",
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
];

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

export type ToolRequestCache = {
  ledger: Map<string, Promise<LedgerFetchResult>>;
  debts: Promise<DebtRowSummary[]> | null;
  payments: Promise<DebtPaymentRowSummary[]> | null;
  queues: Promise<{ rows: QueueRowSummary[]; truncated: boolean }> | null;
  services: Promise<ServiceRowSummary[]> | null;
  serviceSubs: Promise<ServiceSubRowSummary[]> | null;
};

export function createToolRequestCache(): ToolRequestCache {
  return {
    ledger: new Map(),
    debts: null,
    payments: null,
    queues: null,
    services: null,
    serviceSubs: null,
  };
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
  const cacheKey = `${options?.entryType ?? "*"}|${options?.startIso ?? ""}|${options?.endIso ?? ""}`;
  if (cache) {
    const existing = cache.ledger.get(cacheKey);
    if (existing) return existing;
  }

  const promise = (async () => {
    let query = ctx.supabase
      .from("business_ledger")
      .select("id, type, amount, description, service_mode, created_at")
      .eq("project_id", ctx.project.id)
      .order("created_at", { ascending: false })
      .limit(MAX_LEDGER_ROWS);

    if (options?.entryType) {
      query = query.eq("type", options.entryType as "sale" | "income" | "expense" | "debt" | "capital");
    }
    if (options?.startIso) {
      query = query.gte("created_at", options.startIso);
    }
    if (options?.endIso) {
      query = query.lte("created_at", options.endIso);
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
  }
  return promise;
}

async function fetchDebtsAndPayments(
  ctx: AuthorizedBusinessContext,
  options?: { includePayments?: boolean },
  cache?: ToolRequestCache,
): Promise<{ debts: DebtRowSummary[]; payments: DebtPaymentRowSummary[] }> {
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
    const debtIds = debtRows.map((d) => d.id);
    paymentsPromise = (async () => {
      const { data: payments, error: paymentsError } = await ctx.supabase
        .from("debt_payments")
        .select("id, debt_id, amount, payment_method, note, created_at")
        .in("debt_id", debtIds)
        .order("created_at", { ascending: false })
        .limit(MAX_PAYMENT_ROWS);

      if (paymentsError) throw paymentsError;
      return (payments ?? []) as DebtPaymentRowSummary[];
    })();
    if (cache) cache.payments = paymentsPromise;
  }

  return { debts: debtRows, payments: await paymentsPromise };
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
  if (includeSubServices && services.length > 0) {
    let subsPromise = cache?.serviceSubs ?? null;
    if (!subsPromise) {
      const serviceIds = services.map((s) => s.id);
      subsPromise = (async () => {
        const { data, error } = await ctx.supabase
          .from("service_sub")
          .select("id, service_id, name, price")
          .in("service_id", serviceIds)
          .limit(300);
        if (error) throw error;
        return (data ?? []) as ServiceSubRowSummary[];
      })();
      if (cache) cache.serviceSubs = subsPromise;
    }
    serviceSubs = await subsPromise;
  }

  return {
    queues: queuesResult.rows,
    services,
    serviceSubs,
    queuesTruncated: queuesResult.truncated,
  };
}

export async function executeBuzaidTool(
  toolName: string,
  rawArgs: unknown,
  ctx: AuthorizedBusinessContext,
  cache?: ToolRequestCache,
): Promise<ToolExecutionResult> {
  const args = asObject(rawArgs);

  try {
    switch (toolName) {
      case "get_sales_summary": {
        const range = resolveDateRange({
          period: asString(args.period) ?? "today",
          startDate: asString(args.start_date),
          endDate: asString(args.end_date),
        });
        const { rows, truncated } = await fetchLedgerRows(
          ctx,
          {
            startIso: range.startIso,
            endIso: range.endIso,
          },
          cache,
        );
        const summary = summarizeLedger(rows, range, {
          includeRecords: asBoolean(args.include_records, false),
          recordLimit: asInt(args.limit, 15, 1, 25),
        });
        return {
          status: "ok",
          output: { ...summary, datasetTruncated: truncated },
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
        const { debts, payments } = await fetchDebtsAndPayments(
          ctx,
          { includePayments: true },
          cache,
        );
        return {
          status: "ok",
          output: summarizeDebts(debts, payments, {
            statusFilter,
            searchName: asString(args.search_name),
            limit: asInt(args.limit, 20, 1, 30),
          }),
        };
      }

      case "get_debt_payments_summary": {
        const range = resolveDateRange({
          period: asString(args.period) ?? "all_time",
        });
        const nameFilter = asString(args.customer_name)?.toLowerCase() ?? "";
        const limit = asInt(args.limit, 15, 1, 25);
        const { debts, payments } = await fetchDebtsAndPayments(
          ctx,
          { includePayments: true },
          cache,
        );
        const debtById = new Map(debts.map((d) => [d.id, d]));

        const matchingPayments = payments.filter((payment) => {
          const debt = debtById.get(payment.debt_id);
          if (!debt) return false;
          if (nameFilter && !debt.full_name.toLowerCase().includes(nameFilter)) {
            return false;
          }
          if (range.startDateKey || range.endDateKey) {
            const key = payment.created_at.slice(0, 10);
            if (range.startDateKey && key < range.startDateKey) return false;
            if (range.endDateKey && key > range.endDateKey) return false;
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
        const range = resolveDateRange({
          period: asString(args.period) ?? "today",
        });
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
              includeWaitingList: asBoolean(args.include_waiting_list, true),
              limit: asInt(args.limit, 20, 1, 30),
            }),
            datasetTruncated: queuesTruncated,
          },
        };
      }

      case "get_services_and_popularity": {
        const { queues, services, serviceSubs } =
          await fetchQueuesAndServices(
            ctx,
            { includeSubServices: asBoolean(args.include_sub_services, true) },
            cache,
          );
        return {
          status: "ok",
          output: summarizeServices(
            services,
            serviceSubs,
            queues,
            asBoolean(args.include_sub_services, true),
          ),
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

      default:
        return {
          status: "error",
          output: { error: `Tool "${toolName}" is not an approved BuzAid AI tool.` },
        };
    }
  } catch (error) {
    console.error(`[BuzaidAI] Tool "${toolName}" execution failed:`, error);
    return {
      status: "error",
      output: {
        error: "Unable to read the requested business records right now. Please try again.",
      },
    };
  }
}
