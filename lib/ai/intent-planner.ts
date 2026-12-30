import { resolveDateRange, type AiDatePeriod, type DateRange } from "./analytics";
import { isCreatorIdentityQuestion } from "./creator-profile";

export type ManagerIntentKind =
  | "greeting_or_general"
  | "creator_identity"
  | "sales_summary"
  | "sales_comparison"
  | "queue_activity"
  | "outstanding_debts"
  | "debt_payments"
  | "debt_breakdown"
  | "services_list"
  | "service_performance"
  | "busiest_periods"
  | "business_insights"
  | "business_profile"
  | "business_engagement"
  | "business_report"
  | "expenses_summary"
  | "multi_source_report"
  | "app_help"
  | "complex_or_tool_loop";

export type PlannedResponseFormat =
  | "sentence"
  | "metric"
  | "table"
  | "list"
  | "report";

export type PlannedToolCall = {
  name:
    | "get_sales_summary"
    | "compare_sales_periods"
    | "get_ledger_summary"
    | "get_outstanding_debts"
    | "get_debt_payments_summary"
    | "get_queue_activity"
    | "get_services_and_popularity"
    | "get_business_profile"
    | "get_business_engagement"
    | "get_business_overview"
    | "run_business_analytics";
  arguments: Record<string, unknown>;
};

export type QueryExecutionPlan = {
  intent: ManagerIntentKind;
  metric: string;
  period: AiDatePeriod | null;
  comparisonPeriod: AiDatePeriod | null;
  dateRange: DateRange | null;
  requiresDatabase: boolean;
  responseFormat: PlannedResponseFormat;
  /**
   * True when the request is a single, unambiguous, read-only query whose exact
   * tool call(s) can be executed in parallel BEFORE the Gemini call so Gemini
   * streams the final answer immediately in 1 round-trip instead of 2.
   */
  singlePassPrefetch: boolean;
  thinkingLevel: "minimal" | "low" | "medium";
  statusLabel: string;
  plannedTools: PlannedToolCall[];
  answerDirective: string;
};

const DATE_ISO_PATTERN = /\b(\d{4}-\d{2}-\d{2})\b/g;

function extractCustomDateRange(text: string): {
  startDate: string | null;
  endDate: string | null;
} {
  const matches = [...text.matchAll(DATE_ISO_PATTERN)].map((m) => m[1]);
  if (matches.length === 0) return { startDate: null, endDate: null };
  if (matches.length === 1) return { startDate: matches[0], endDate: matches[0] };
  return matches[0] <= matches[1]
    ? { startDate: matches[0], endDate: matches[1] }
    : { startDate: matches[1], endDate: matches[0] };
}

function detectExplicitPeriod(text: string): AiDatePeriod | null {
  if (/\b(all[\s-]*time|ever|since\s+(?:the\s+)?start|overall\s+total)\b/i.test(text)) {
    return "all_time";
  }
  if (/\blast\s*7\s*days?\b|\bpast\s*7\s*days?\b/i.test(text)) return "last_7_days";
  if (/\blast\s*30\s*days?\b|\bpast\s*30\s*days?\b/i.test(text)) return "last_30_days";
  if (/\blast\s+weekend\b|\bover\s+the\s+weekend\b|\bprevious\s+weekend\b/i.test(text)) {
    return "last_weekend";
  }
  if (/\bthis\s+weekend\b/i.test(text)) return "this_weekend";
  if (/\blast\s+week\b|\bprevious\s+week\b|\bpast\s+week\b/i.test(text)) return "last_week";
  if (/\bthis\s+week\b|\bweekly\b/i.test(text)) return "this_week";
  if (/\blast\s+month\b|\bprevious\s+month\b|\bpast\s+month\b/i.test(text)) return "last_month";
  if (/\bthis\s+month\b|\bmonthly\b/i.test(text)) return "this_month";
  if (/\blast\s+year\b|\bprevious\s+year\b/i.test(text)) return "last_year";
  if (/\bthis\s+year\b|\byearly\b|\bannual\b/i.test(text)) return "this_year";
  if (/\btomorrow\b/i.test(text)) return "tomorrow";
  if (/\byesterday\b/i.test(text)) return "yesterday";
  if (/\btoday\b|\bthis\s+morning\b|\bright\s+now\b|\bdaily\b/i.test(text)) return "today";
  return null;
}

function detectComparisonPair(text: string): {
  current: AiDatePeriod;
  previous: AiDatePeriod;
} | null {
  if (!/\b(compar\w*|versus|\bvs\.?\b|more\s+than|less\s+than|better\s+than|higher\s+than|lower\s+than|against|differ\w*)\b/i.test(text)) {
    return null;
  }

  const lower = text.toLowerCase();
  if (lower.includes("today") && lower.includes("yesterday")) {
    return { current: "today", previous: "yesterday" };
  }
  if (lower.includes("this week") && lower.includes("last week")) {
    return { current: "this_week", previous: "last_week" };
  }
  if (lower.includes("this weekend") && lower.includes("last weekend")) {
    return { current: "this_weekend", previous: "last_weekend" };
  }
  if (lower.includes("this month") && lower.includes("last month")) {
    return { current: "this_month", previous: "last_month" };
  }
  if (lower.includes("this year") && lower.includes("last year")) {
    return { current: "this_year", previous: "last_year" };
  }
  if (/\b(today|sales|revenue)\b/.test(lower) && lower.includes("yesterday")) {
    return { current: "today", previous: "yesterday" };
  }
  if (lower.includes("last week")) {
    return { current: "this_week", previous: "last_week" };
  }
  if (lower.includes("last month")) {
    return { current: "this_month", previous: "last_month" };
  }
  return null;
}

export function isGreetingOrGeneralOnly(message: string): boolean {
  const normalized = message
    .trim()
    .toLowerCase()
    .replace(/[.!?,]+$/g, "")
    .replace(/\s+/g, " ");
  if (normalized.length > 40) return false;
  return /^(hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you|thank you so much|ok|okay|yo|how are you|who are you|what can you do|help)$/.test(
    normalized,
  );
}

/**
 * Detects write actions, customer/phone lookups, inbox queries, multi-clause
 * compound questions, or missing-schema requests that should stay in Gemini's
 * full tool-calling loop for complete flexibility.
 */
function shouldUseFullToolLoop(text: string): boolean {
  const lower = text.toLowerCase();

  // Write / confirmation-card intents must go through propose_* tools
  if (
    /\b(record|add|log|enter|save|insert|create|register|pay\s+(?:off|for|toward)|repay|mark|update|edit|delete|remove|reply|respond|send\s+(?:a\s+)?message|draft\s+(?:a\s+)?reply|remind)\b/.test(
      lower,
    )
  ) {
    return true;
  }

  // Inbox / customer messages monitoring
  if (/\b(inbox|unread|complaint|customer\s+message|messages?\s+from|follow[\s-]?up|awaiting\s+reply)\b/.test(lower)) {
    return true;
  }

  // Phone number or specific customer-name lookup ("where is Ama", "position for 055...")
  if (/\d{6,}/.test(text)) return true;
  if (/\b(where\s+is|position\s+(?:of|for)|status\s+(?:of|for)|find\s+customer|lookup|search\s+for|did\s+[a-z]+\s+(?:pay|join|come))\b/.test(lower)) {
    return true;
  }

  // Questions involving schema gaps or open-ended causal reasoning
  if (
    /\b(inventory|stock|quantity|unit\s+cost|cogs|true\s+profit|net\s+profit|gross\s+profit|staff|employee|why\s+did)\b/.test(
      lower,
    )
  ) {
    return true;
  }

  // Explicit multi-topic compound requests ("and") combining distinct domains
  const domainHits = [
    /\b(sales?|sold|revenue|earned|made)\b/.test(lower),
    /\b(expenses?|spent|costs?)\b/.test(lower),
    /\b(debts?|owes?|owing|owed|credit|repay\w*)\b/.test(lower),
    /\b(queues?|waiting|joined|served|cancelled|came\s+in)\b/.test(lower),
    /\b(services?|prices?|offer\w*)\b/.test(lower),
  ].filter(Boolean).length;
  if (domainHits >= 2 && !/\b(report|overview|business\s+summary|how\s+is\s+my\s+business)\b/.test(lower)) {
    return true;
  }

  // Detailed record listing requests
  if (/\b(list\s+every|show\s+each|all\s+transactions|individual\s+sales|receipts?|breakdown\s+by\s+hour|by\s+weekday)\b/.test(lower)) {
    return true;
  }

  return false;
}

/**
 * Plans independent read-only tool calls for compound questions combining
 * two or more distinct business domains (e.g. "sales today and who owes me" or
 * "sales, debts and queue activity this week") so they run concurrently in one pass.
 */
function planCompoundReadOnlyTools(
  text: string,
  now: Date,
): QueryExecutionPlan | null {
  const lower = text.toLowerCase();
  if (/\b(compar\w*|versus|\bvs\.?\b)\b/i.test(lower)) return null;

  const customDates = extractCustomDateRange(text);
  const explicitPeriod = detectExplicitPeriod(text);
  const period: AiDatePeriod = explicitPeriod ?? "today";
  const wantsSales = /\b(sales?|sold|revenue|earned|made)\b/.test(lower);
  const wantsExpenses = /\b(expenses?|spent)\b/.test(lower);
  const wantsDebts = /\b(debts?|owes?|owing|owed|credit)\b/.test(lower);
  const wantsQueues = /\b(queues?|waiting|joined|served|cancelled|came\s+in)\b/.test(lower);
  const wantsServices = /\b(services?|prices?|offer\w*)\b/.test(lower);

  const plannedTools: PlannedToolCall[] = [];
  const seenTools = new Set<string>();
  const addTool = (tool: PlannedToolCall) => {
    if (seenTools.has(tool.name)) return;
    seenTools.add(tool.name);
    plannedTools.push(tool);
  };

  if (wantsSales) {
    addTool({
      name: "get_sales_summary",
      arguments: {
        period,
        include_records: false,
        include_comparison: false,
        ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
        ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
      },
    });
  } else if (wantsExpenses) {
    addTool({
      name: "get_ledger_summary",
      arguments: {
        period,
        entry_type: "expense",
        limit: 15,
        ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
        ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
      },
    });
  }

  if (wantsDebts) {
    addTool({
      name: "get_outstanding_debts",
      arguments: { status_filter: "outstanding", limit: 15 },
    });
  }

  if (wantsQueues) {
    const wantsWaitingList = /\b(who\s+is\s+waiting|waiting\s+list|list\s+waiting)\b/.test(lower);
    addTool({
      name: "get_queue_activity",
      arguments: {
        period,
        include_waiting_list: wantsWaitingList,
        include_comparison: false,
        ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
        ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
      },
    });
  }

  if (wantsServices) {
    addTool({
      name: "get_services_and_popularity",
      arguments: { include_sub_services: false },
    });
  }

  if (plannedTools.length < 2) return null;

  return {
    intent: "multi_source_report",
    metric: "multi_source",
    period,
    comparisonPeriod: null,
    dateRange: resolveDateRange({
      period,
      startDate: customDates.startDate,
      endDate: customDates.endDate,
      now,
    }),
    requiresDatabase: true,
    responseFormat: "report",
    singlePassPrefetch: true,
    thinkingLevel: "minimal",
    statusLabel: `Checking ${plannedTools.length} business sources…`,
    plannedTools,
    answerDirective:
      "Answer every part of the user's question concisely using short labeled sections or compact Markdown tables from the verified data returned. Do NOT add unrequested periods or invented details.",
  };
}

/**
 * Lightweight, zero-model-call intent detector & query execution planner.
 * Prioritizes the manager's exact question and requested date range without
 * fetching unnecessary historical periods.
 */
export function planBusinessQuery(
  rawMessage: string,
  options?: {
    hasHistory?: boolean;
    now?: Date;
  },
): QueryExecutionPlan {
  const message = rawMessage.trim();
  const lower = message.toLowerCase();
  const now = options?.now ?? new Date();

  if (isGreetingOrGeneralOnly(message)) {
    return {
      intent: "greeting_or_general",
      metric: "general",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: false,
      responseFormat: "sentence",
      singlePassPrefetch: false,
      thinkingLevel: "minimal",
      statusLabel: "Responding…",
      plannedTools: [],
      answerDirective:
        "Answer briefly and warmly without querying business records.",
    };
  }

  if (isCreatorIdentityQuestion(message)) {
    return {
      intent: "creator_identity",
      metric: "creator_profile",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: false,
      responseFormat: "sentence",
      singlePassPrefetch: false,
      thinkingLevel: "minimal",
      statusLabel: "Responding…",
      plannedTools: [],
      answerDirective:
        "Answer naturally and concisely using ONLY the confirmed creator profile facts for what was specifically asked. Do not repeat the full biography unnecessarily, do not mention any technology stack, frameworks, databases, hosting, APIs, or internal tools, and do not invent unconfirmed personal details.",
    };
  }

  // Detect read-only "how do I / where do I / how does X work" app feature help
  const isAppFeatureHelp =
    /\b(how\s+(?:do|can)\s+i|where\s+(?:do|can)\s+i|how\s+to\s+(?:use|share|create|set\s+up|enable|manage|turn\s+on|record|view|find)|how\s+does\s+(?:the\s+|buzaid'?s?\s+)?(?:queue|qr|code|sales|ledger|debt|inbox|monitoring|service|product|saved|bookmark|report|settings|approval|search)\b[^?]*\bwork)\b/i.test(
      lower,
    ) &&
    !/\b(how\s+many|how\s+much|perform\w*|doing|today|yesterday|this\s+week|this\s+month|last\s+week|last\s+month)\b/i.test(
      lower,
    ) &&
    !/\b(record\s+(?:a\s+)?(?:sale|expense|income|capital|payment)|update\s+my\s+(?:business|description|hours|name|location)|reply\s+to|send\s+(?:a\s+)?message)\b/i.test(
      lower,
    );

  if (isAppFeatureHelp) {
    return {
      intent: "app_help",
      metric: "app_feature_guide",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: false,
      responseFormat: "sentence",
      singlePassPrefetch: false,
      thinkingLevel: "minimal",
      statusLabel: "Responding…",
      plannedTools: [],
      answerDirective:
        "Answer clearly and concisely using ONLY the BuzAid application feature guide provided. Point the owner to the exact screen name/path without inventing missing features or exposing raw database/technical internals.",
    };
  }

  // Guard: keep ambiguous follow-ups, write actions, inbox checks, and deep analytics on tool loop
  if (shouldUseFullToolLoop(message)) {
    const isReportLike = /\b(report|overview|business\s+summary|how\s+is\s+my\s+business)\b/i.test(lower);
    const hasWriteOrLookup =
      /\b(record|add|log|enter|save|insert|create|register|pay\s+(?:off|for|toward)|repay|mark|update|edit|delete|remove|reply|respond|send\s+(?:a\s+)?message|draft\s+(?:a\s+)?reply|remind|inbox|unread|complaint|customer\s+message|messages?\s+from|follow[\s-]?up|awaiting\s+reply|where\s+is|position\s+(?:of|for)|status\s+(?:of|for)|find\s+customer|lookup|search\s+for|inventory|stock|quantity|unit\s+cost|cogs|true\s+profit|net\s+profit|gross\s+profit|staff|employee|why\s+did|list\s+every|show\s+each|all\s+transactions|individual\s+sales|receipts?|breakdown\s+by\s+hour|by\s+weekday)\b/i.test(
        lower,
      ) ||
      /\d{6,}/.test(message) ||
      /\bdid\s+[a-z]+\s+(?:pay|join|come)\b/i.test(lower);

    if (!hasWriteOrLookup && !isReportLike) {
      const compoundPlan = planCompoundReadOnlyTools(message, now);
      if (compoundPlan) return compoundPlan;
    }

    return {
      intent: "complex_or_tool_loop",
      metric: "general",
      period: detectExplicitPeriod(message),
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: /\b(compar|vs|versus|table)\b/i.test(message) ? "table" : "report",
      singlePassPrefetch: false,
      thinkingLevel: "low",
      statusLabel: "Thinking through your request…",
      plannedTools: [],
      answerDirective:
        "Call only the minimum necessary database tool(s) for what the manager specifically asked. Do not expand simple lookups into full historical reports.",
    };
  }

  // 1. Sales / revenue comparison (e.g. "Compare today's sales with yesterday.")
  const comparison = detectComparisonPair(message);
  if (comparison) {
    const isSalesOrFinance = /\b(sales?|sold|revenue|income|earned|made|money|expense|cash|business|did\s+i)\b/i.test(
      lower,
    );
    if (isSalesOrFinance) {
      return {
        intent: "sales_comparison",
        metric: "sales_comparison",
        period: comparison.current,
        comparisonPeriod: comparison.previous,
        dateRange: resolveDateRange({ period: comparison.current, now }),
        requiresDatabase: true,
        responseFormat: "table",
        singlePassPrefetch: true,
        thinkingLevel: "minimal",
        statusLabel: "Comparing sales periods…",
        plannedTools: [
          {
            name: "compare_sales_periods",
            arguments: {
              current_period: comparison.current,
              comparison_period: comparison.previous,
            },
          },
        ],
        answerDirective:
          "Present a clean Markdown comparison table with only the two requested periods and the difference (GH₵ and % if available). Lead with one concise summary sentence.",
      };
    }
  }

  const customDates = extractCustomDateRange(message);
  const explicitPeriod = detectExplicitPeriod(message);
  const hasExplicitRange = Boolean(customDates.startDate || explicitPeriod);
  const resolvedPeriod: AiDatePeriod = explicitPeriod ?? "today";

  // 2. Full business report / overview (explicitly requested!)
  if (
    /\b(business\s+report|full\s+report|daily\s+report|weekly\s+report|monthly\s+report|business\s+overview|business\s+summary|how\s+is\s+my\s+business\s+doing|give\s+me\s+(?:a|my)\s+(?:report|overview|summary))\b/i.test(
      lower,
    )
  ) {
    const reportPeriod: AiDatePeriod = explicitPeriod ?? (
      /\bdaily\b/i.test(lower)
        ? "today"
        : /\bmonthly\b/i.test(lower)
          ? "this_month"
          : "this_week"
    );
    return {
      intent: "business_report",
      metric: "business_overview",
      period: reportPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: reportPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: "report",
      singlePassPrefetch: true,
      thinkingLevel: "low",
      statusLabel: "Preparing your business report…",
      plannedTools: [
        {
          name: "get_business_overview",
          arguments: { period: reportPeriod },
        },
      ],
      answerDirective:
        "Format as a clear, concise business report with short headings, bold totals, and clean Markdown tables covering sales/revenue/expenses, outstanding debts, queue activity, and top services for the requested period.",
    };
  }

  // 2b. Busiest days & peak hours pattern analysis
  if (
    /\b(busiest\s+(?:days?|hours?|times?|weekday)|peak\s+(?:hours?|days?|times?)|when\s+(?:am\s+i|are\s+we)\s+busiest|slowest\s+(?:days?|hours?)|best\s+time\s+of\s+(?:day|week))\b/i.test(
      lower,
    )
  ) {
    const analyticsPeriod: AiDatePeriod = explicitPeriod ?? "this_month";
    return {
      intent: "busiest_periods",
      metric: "busiest_periods",
      period: analyticsPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: analyticsPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Analyzing busiest periods…",
      plannedTools: [
        {
          name: "run_business_analytics",
          arguments: {
            analysis_type: "busiest_periods",
            period: analyticsPeriod,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective:
        "Highlight the busiest day(s) and peak hour(s) clearly with real queue/sales counts from the returned data. Present a compact Markdown table only for active rows and avoid guessing missing data.",
    };
  }

  // 2c. Service performance (top demanded / top revenue service)
  if (
    /\b(best\s+service|top\s+services?|most\s+(?:demanded|booked|popular)\s+service|which\s+service\s+(?:makes?|brings?|earns?)\s+(?:the\s+)?most|service\s+performance|per[\s-]service\s+revenue|highest[\s-]earning\s+service)\b/i.test(
      lower,
    )
  ) {
    const analyticsPeriod: AiDatePeriod = explicitPeriod ?? "this_month";
    return {
      intent: "service_performance",
      metric: "service_performance",
      period: analyticsPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: analyticsPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Analyzing service performance…",
      plannedTools: [
        {
          name: "run_business_analytics",
          arguments: {
            analysis_type: "service_performance",
            period: analyticsPeriod,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective:
        "Lead with the top-performing service(s) by demand and confirmed revenue (note clearly if revenue is linked or estimated based on actual returned fields). Show a clean compact Markdown table.",
    };
  }

  // 2d. Business health, patterns, trends & actionable insights
  if (
    /\b(business\s+(?:health|insights?|patterns?|trends?)|what\s+should\s+i\s+focus\s+on|give\s+me\s+(?:some\s+)?(?:insights?|advice|recommendations?|tips)|how\s+(?:is|are)\s+my\s+business\s+performing|any\s+(?:trends?|patterns?)\s+in\s+my\s+business)\b/i.test(
      lower,
    )
  ) {
    const analyticsPeriod: AiDatePeriod = explicitPeriod ?? "this_month";
    return {
      intent: "business_insights",
      metric: "business_insights",
      period: analyticsPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: analyticsPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: "report",
      singlePassPrefetch: true,
      thinkingLevel: "low",
      statusLabel: "Analyzing business patterns…",
      plannedTools: [
        {
          name: "run_business_analytics",
          arguments: {
            analysis_type: "business_insights",
            period: analyticsPeriod,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective:
        "Summarize the business's real performance, notable patterns/trends, top pressure points (debts, expenses, or cancellations if present), and 2–4 concise, practical recommendations grounded strictly in the returned data.",
    };
  }

  // 2e. Debt overdue breakdown & repayment payment-method breakdown
  if (
    /\b(overdue\s+(?:debt|breakdown|balances?)|how\s+many\s+debts?\s+are\s+overdue|debt\s+by\s+overdue)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "debt_breakdown",
      metric: "debt_overdue_breakdown",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking overdue debt breakdown…",
      plannedTools: [
        {
          name: "run_business_analytics",
          arguments: {
            analysis_type: "group_debts",
            group_by: "overdue",
          },
        },
      ],
      answerDirective:
        "Present the overdue vs current outstanding debt breakdown clearly with exact counts and GH₵ totals in a compact table.",
    };
  }

  if (
    /\b(payment\s+method|repayment\s+method|paid\s+by\s+(?:momo|mobile\s+money|cash|bank|card))\b/i.test(
      lower,
    ) &&
    /\b(debt|repay|repayment|payment)\b/i.test(lower)
  ) {
    return {
      intent: "debt_breakdown",
      metric: "debt_payment_methods",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking repayment methods…",
      plannedTools: [
        {
          name: "run_business_analytics",
          arguments: {
            analysis_type: "group_debts",
            group_by: "payment_method",
          },
        },
      ],
      answerDirective:
        "Present the debt repayment breakdown by payment method with exact counts and GH₵ totals in a compact table.",
    };
  }

  // 3. Outstanding debts ("Who owes my business money?")
  if (
    /\b(who\s+owes|outstanding\s+debt|unpaid\s+debt|total\s+debt|customers?\s+ow(?:e|ing)|my\s+debts?|owed\s+to\s+me|how\s+much\s+is\s+owed)\b/i.test(
      lower,
    ) &&
    !/\b(repay|payment|paid\s+today|paid\s+yesterday|collected)\b/i.test(lower)
  ) {
    return {
      intent: "outstanding_debts",
      metric: "outstanding_debts",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking outstanding debts…",
      plannedTools: [
        {
          name: "get_outstanding_debts",
          arguments: {
            status_filter: "outstanding",
            limit: 20,
          },
        },
      ],
      answerDirective:
        "Lead with the exact total outstanding balance and count of debtors. If there are debtors, show a compact Markdown table (Customer | Remaining Balance | Due Date | Status). Never include paid-off records or unrequested sales history.",
    };
  }

  // 4. Debt repayments summary
  if (/\b(debt\s+payment|debt\s+repayment|repayments?\s+collected|who\s+paid\s+their\s+debt)\b/i.test(lower)) {
    const paymentPeriod: AiDatePeriod = explicitPeriod ?? "all_time";
    return {
      intent: "debt_payments",
      metric: "debt_payments",
      period: paymentPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({ period: paymentPeriod, now }),
      requiresDatabase: true,
      responseFormat: "table",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking debt repayments…",
      plannedTools: [
        {
          name: "get_debt_payments_summary",
          arguments: { period: paymentPeriod, limit: 15 },
        },
      ],
      answerDirective:
        "State the exact total repayments collected and payment count for the requested period, with a compact table if repayments exist.",
    };
  }

  // 5. Business services & prices ("What services do I offer?")
  if (
    /\b(what\s+services|my\s+services|services?\s+(?:do\s+i|we)\s+offer|list\s+(?:my\s+)?services|show\s+(?:my\s+)?services|service\s+prices?|our\s+services|popular\s+services?)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "services_list",
      metric: "services",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "list",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking your services…",
      plannedTools: [
        {
          name: "get_services_and_popularity",
          arguments: { include_sub_services: true },
        },
      ],
      answerDirective:
        "Present the business's real services and prices clearly in a clean compact table or list. Mention sub-service options if present. Do not add sales or debt totals.",
    };
  }

  // 6. Business profile & working hours
  if (
    /\b(working\s+hours|opening\s+hours|closing\s+time|business\s+location|where\s+is\s+my\s+business|business\s+profile|business\s+address)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "business_profile",
      metric: "profile",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "sentence",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking business profile…",
      plannedTools: [{ name: "get_business_profile", arguments: {} }],
      answerDirective:
        "Answer directly using the business profile details returned (no unrequested financial or queue data).",
    };
  }

  // 6b. Saved businesses, queue approvals, check-in code counts, and issue reports
  if (
    /\b(how\s+many\s+(?:people|customers?)?\s*(?:have\s+)?(?:saved|bookmarked)|saved\s+(?:my\s+)?business|bookmarks?|queue\s+codes?|check[\s-]?in\s+codes?|approval\s+requests?|service\s+requests?|issue\s+reports?|any\s+reports?\s+(?:against|about)|customer\s+reports?|pending\s+reports?)\b/i.test(
      lower,
    )
  ) {
    return {
      intent: "business_engagement",
      metric: "business_engagement",
      period: null,
      comparisonPeriod: null,
      dateRange: null,
      requiresDatabase: true,
      responseFormat: "sentence",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking business engagement…",
      plannedTools: [{ name: "get_business_engagement", arguments: {} }],
      answerDirective:
        "Answer directly using ONLY the aggregate counts returned (saved/bookmarks, queue approval requests, QR check-in code count, issue report counts by status). Never reveal customer user IDs, reporter identities, or raw check-in codes.",
    };
  }

  // 7. Queue activity & waiting counts ("How many customers joined today?", "Who is waiting?")
  if (
    /\b(how\s+many\s+(?:customers?|people)\s+(?:joined|came\s+in|registered|entered|are\s+waiting|waiting|were\s+served|served|cancelled)|queue\s+(?:status|count|activity|summary|stats?)|who\s+is\s+waiting|waiting\s+(?:list|now|customers?)|customers?\s+waiting|customers?\s+joined|customers?\s+served|cancelled\s+queues?)\b/i.test(
      lower,
    ) &&
    (hasExplicitRange || !options?.hasHistory || /\b(waiting|now|today)\b/i.test(lower))
  ) {
    const wantsWaitingList = /\b(who\s+is\s+waiting|waiting\s+list|show\s+waiting|list\s+waiting)\b/i.test(
      lower,
    );
    return {
      intent: "queue_activity",
      metric: wantsWaitingList ? "waiting_list" : "queue_counts",
      period: resolvedPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: resolvedPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: wantsWaitingList ? "list" : "sentence",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking queue activity…",
      plannedTools: [
        {
          name: "get_queue_activity",
          arguments: {
            period: resolvedPeriod,
            include_waiting_list: wantsWaitingList,
            include_comparison: false,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective: wantsWaitingList
        ? "List the currently waiting/called customers in queue order with their position and service. Include only the live queue count — do not add unrequested historical periods."
        : "Give a crisp, direct answer for the EXACT requested period only (clearly distinguishing joined vs served vs cancelled vs currently waiting). Do NOT add yesterday, this week, or this month unless asked.",
    };
  }

  // 8. Expenses summary for a period
  if (
    /\b(expenses?|how\s+much\s+did\s+(?:i|we)\s+spend|what\s+did\s+(?:i|we)\s+spend)\b/i.test(
      lower,
    ) &&
    hasExplicitRange
  ) {
    return {
      intent: "expenses_summary",
      metric: "expenses",
      period: resolvedPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: resolvedPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: "sentence",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: "Checking expenses…",
      plannedTools: [
        {
          name: "get_ledger_summary",
          arguments: {
            period: resolvedPeriod,
            entry_type: "expense",
            limit: 15,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective:
        "Answer directly with the exact total expenses and count for ONLY the requested period. Mention major items concisely if present.",
    };
  }

  // 9. Exact Sales / Revenue lookup ("What are my sales today?", "Show my sales this week.")
  if (
    /\b(sales?|sold|revenue|earned|made\s+(?:today|yesterday|this|last)|income)\b/i.test(
      lower,
    ) &&
    (hasExplicitRange || !options?.hasHistory)
  ) {
    const wantsList = /\b(list|entries|transactions|items|breakdown|details)\b/i.test(lower);
    const periodLabel =
      resolvedPeriod === "today"
        ? "today's sales"
        : resolvedPeriod === "yesterday"
          ? "yesterday's sales"
          : resolvedPeriod === "this_week"
            ? "this week's sales"
            : resolvedPeriod === "this_month"
              ? "this month's sales"
              : "sales";
    return {
      intent: "sales_summary",
      metric: "sales",
      period: resolvedPeriod,
      comparisonPeriod: null,
      dateRange: resolveDateRange({
        period: resolvedPeriod,
        startDate: customDates.startDate,
        endDate: customDates.endDate,
        now,
      }),
      requiresDatabase: true,
      responseFormat: wantsList ? "table" : "sentence",
      singlePassPrefetch: true,
      thinkingLevel: "minimal",
      statusLabel: `Checking ${periodLabel}…`,
      plannedTools: [
        {
          name: "get_sales_summary",
          arguments: {
            period: resolvedPeriod,
            include_records: wantsList,
            include_comparison: false,
            ...(customDates.startDate ? { start_date: customDates.startDate } : {}),
            ...(customDates.endDate ? { end_date: customDates.endDate } : {}),
          },
        },
      ],
      answerDirective: wantsList
        ? "Lead with the exact total sales and count for ONLY the requested period, followed by a compact table of entries. Do NOT add other periods."
        : "Respond directly in 1–2 concise sentences with ONLY the requested period's exact sales total (GH₵) and sales count (e.g. 'Your sales today total GH₵X across Y sales.'). Do NOT add yesterday, this week, or this month unless explicitly asked.",
    };
  }

  return {
    intent: "complex_or_tool_loop",
    metric: "general",
    period: explicitPeriod,
    comparisonPeriod: null,
    dateRange: explicitPeriod ? resolveDateRange({ period: explicitPeriod, now }) : null,
    requiresDatabase: true,
    responseFormat: "sentence",
    singlePassPrefetch: false,
    thinkingLevel: "low",
    statusLabel: "Thinking through your request…",
    plannedTools: [],
    answerDirective:
      "Call only the minimum necessary database tool(s) for what the manager specifically asked. Prioritize the requested date range and metric.",
  };
}
