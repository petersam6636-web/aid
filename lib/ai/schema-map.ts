/**
 * Reusable database understanding layer for BuzAid ai.
 * Grounded strictly in types.d.ts and existing BuzAid queries/business rules.
 * Never invents tables, columns, or relationships, and never exposes private fields.
 */

export type BusinessTableInfo = {
  table: string;
  businessLabel: string;
  purpose: string;
  ownerScope: string;
  safeColumns: readonly string[];
  excludedPrivateColumns: readonly string[];
  relationships: readonly string[];
  notes: readonly string[];
};

export type SchemaGapInfo = {
  topic: string;
  existsInDatabase: boolean;
  canEstimateFromExistingData: boolean;
  missingPiece: string;
  recommendedUserAction: string;
};

export const BUZAID_FINANCIAL_RULES = [
  "Total sales = sum of business_ledger.amount where type = 'sale' within the requested GMT/UTC+0 date range.",
  "Other income = sum of business_ledger.amount where type = 'income' within the date range.",
  "Total revenue = total sales + other income.",
  "Total expenses = sum of business_ledger.amount where type = 'expense' within the date range.",
  "Net cash (operating surplus) = total sales + other income - total expenses. Note: BuzAid does NOT track cost-of-goods-sold (COGS), unit costs, or supplier inventory costs, so never present net cash as true accounting profit without stating that limitation.",
  "Capital = sum of business_ledger.amount where type = 'capital' (tracked separately from sales/revenue).",
  "Debt repayments = sum of debt_payments.amount linked to this business's debts (tracked separately from sales to avoid double-counting unless recorded as income).",
  "Outstanding debt balance = sum of business_debts.balance (falling back to amount - amount_paid, clamped at >= 0) where remaining balance > 0.",
  "Dates use Ghana GMT (UTC+0) with no daylight saving time.",
] as const;

export const BUZAID_BUSINESS_SCHEMA: readonly BusinessTableInfo[] = [
  {
    table: "project",
    businessLabel: "Business profile",
    purpose: "Stores the owner's business name, category, location, description, and working hours.",
    ownerScope: "project.user_id equals authenticated owner user ID.",
    safeColumns: [
      "id",
      "business_name",
      "category",
      "description",
      "working_hours",
      "country",
      "city",
      "town",
      "village",
      "suburb",
      "created_at",
    ],
    excludedPrivateColumns: ["latitude", "longitude"],
    relationships: ["One-to-many with business_ledger, business_debts, services, service_queues."],
    notes: ["Table name is singular (project), not projects."],
  },
  {
    table: "business_ledger",
    businessLabel: "Sales & financial ledger",
    purpose: "Tracks daily sales, other income, expenses, capital injections, and debt ledger entries.",
    ownerScope: "business_ledger.project_id equals the authenticated owner's project.id.",
    safeColumns: ["id", "type", "amount", "description", "service_mode", "created_at"],
    excludedPrivateColumns: ["user_id"],
    relationships: ["Belongs to project via project_id."],
    notes: [
      "Allowed entry types: sale, income, expense, debt, capital.",
      "Does NOT have a service_id foreign key, so exact per-service sales revenue cannot be joined directly from this table.",
    ],
  },
  {
    table: "business_debts",
    businessLabel: "Customer debts",
    purpose: "Tracks debt records owed to the business, partial repayments, due dates, and statuses.",
    ownerScope: "business_debts.project_id equals the authenticated owner's project.id.",
    safeColumns: [
      "id",
      "full_name",
      "phone_number",
      "amount",
      "amount_paid",
      "balance",
      "description",
      "due_date",
      "status",
      "created_at",
      "paid_at",
    ],
    excludedPrivateColumns: ["image_url", "ghana_card_image"],
    relationships: [
      "Belongs to project via project_id.",
      "One-to-many with debt_payments via debt_payments.debt_id.",
    ],
    notes: [
      "Statuses: pending, partially_paid, paid.",
      "Creating a new debt requires attaching a mandatory debt evidence photo in Sales -> Create debt.",
    ],
  },
  {
    table: "debt_payments",
    businessLabel: "Debt repayments",
    purpose: "Tracks individual repayment installments applied toward business_debts records.",
    ownerScope: "Filtered strictly to debt_id values belonging to the owner's business_debts.",
    safeColumns: ["id", "debt_id", "amount", "payment_method", "note", "created_at"],
    excludedPrivateColumns: [],
    relationships: ["Belongs to business_debts via debt_id."],
    notes: ["Often includes payment_method (e.g. Cash, Mobile Money) when provided."],
  },
  {
    table: "services",
    businessLabel: "Business services",
    purpose: "Lists the services offered by the business with category, description, and optional listed price.",
    ownerScope: "services.project_id equals the authenticated owner's project.id.",
    safeColumns: ["id", "service_name", "category", "description", "price", "created_at"],
    excludedPrivateColumns: ["image_url"],
    relationships: [
      "Belongs to project via project_id.",
      "One-to-many with service_sub via service_id.",
      "One-to-many with service_queues via service_id.",
    ],
    notes: ["There is no separate products/inventory stock table yet; the Products screen manages services."],
  },
  {
    table: "service_sub",
    businessLabel: "Service options",
    purpose: "Optional sub-service variants or packages under a service.",
    ownerScope: "Filtered strictly to service_id values belonging to the owner's services.",
    safeColumns: ["id", "service_id", "name", "price"],
    excludedPrivateColumns: ["image_url"],
    relationships: ["Belongs to services via service_id."],
    notes: [],
  },
  {
    table: "service_queues",
    businessLabel: "Customer queues",
    purpose: "Tracks customers waiting, called, served, or cancelled for each business service.",
    ownerScope: "service_queues.project_id equals the authenticated owner's project.id.",
    safeColumns: [
      "id",
      "name",
      "phone_number",
      "service_id",
      "served",
      "served_at",
      "created_at",
      "cancelled",
      "cancelled_at",
      "called_at",
      "userMode",
    ],
    excludedPrivateColumns: ["pin_hash", "queue_code"],
    relationships: [
      "Belongs to project via project_id.",
      "Belongs to services via service_id.",
    ],
    notes: [
      "Active queue entries have served = false and cancelled = false.",
      "Called entries have called_at populated while still not served/cancelled.",
      "userMode is 'phone' or 'phoneless'.",
    ],
  },
  {
    table: "saved_businesses",
    businessLabel: "Saved businesses (bookmarks)",
    purpose: "Tracks how many customers have saved or bookmarked this business.",
    ownerScope: "saved_businesses.project_id equals the authenticated owner's project.id.",
    safeColumns: ["id", "project_id", "created_at"],
    excludedPrivateColumns: ["user_id"],
    relationships: ["Belongs to project via project_id."],
    notes: ["Expose aggregate counts only — never reveal individual customer user IDs who bookmarked the business."],
  },
  {
    table: "queue_service_requests",
    businessLabel: "Queue service approvals",
    purpose: "Tracks customer approval requests when a business owner marks a phone queue customer as served.",
    ownerScope: "queue_service_requests.project_id equals the authenticated owner's project.id and owner_id equals authenticated owner user ID.",
    safeColumns: ["id", "queue_id", "status", "created_at", "responded_at"],
    excludedPrivateColumns: ["customer_id", "owner_id"],
    relationships: [
      "Belongs to project via project_id.",
      "Belongs to service_queues via queue_id.",
    ],
    notes: ["Statuses: pending, approved, declined."],
  },
  {
    table: "queue_code",
    businessLabel: "Business queue check-in codes",
    purpose: "Stores generated QR/check-in queue codes linked to the business.",
    ownerScope: "queue_code.project_id equals the authenticated owner's project.id.",
    safeColumns: ["id", "project_id", "created_at"],
    excludedPrivateColumns: ["queue_code"],
    relationships: ["Belongs to project via project_id."],
    notes: ["Report counts/availability only — do not expose raw check-in code values via AI chat."],
  },
  {
    table: "reports",
    businessLabel: "Business reports & feedback",
    purpose: "Stores issue reports submitted against the business or one of its services.",
    ownerScope: "reports.project_id equals the authenticated owner's project.id.",
    safeColumns: ["id", "service_id", "reason", "description", "status", "created_at"],
    excludedPrivateColumns: ["user_id"],
    relationships: [
      "Belongs to project via project_id.",
      "Optionally belongs to services via service_id.",
    ],
    notes: ["Statuses: pending, reviewing, resolved, rejected. Never reveal reporter identities."],
  },
  {
    table: "conversation_members",
    businessLabel: "Customer inbox conversations",
    purpose: "Links customers and the business owner to chat conversations for this business.",
    ownerScope: "conversation_members.project_id equals the authenticated owner's project.id and owner participates as user_id.",
    safeColumns: ["conversation_id", "project_id", "created_at"],
    excludedPrivateColumns: ["user_id"],
    relationships: [
      "Belongs to project via project_id.",
      "Links to conversations via conversation_id.",
    ],
    notes: ["Only readable by BuzAid ai when AI Customer Message Monitoring is enabled in Settings."],
  },
  {
    table: "messages",
    businessLabel: "Customer inbox messages",
    purpose: "Stores messages exchanged inside authorized business-customer conversations.",
    ownerScope: "Scoped strictly to conversation_id values belonging to the owner's business.",
    safeColumns: ["id", "conversation_id", "content", "is_read", "created_at"],
    excludedPrivateColumns: ["sender_id", "attachments", "link_deleted"],
    relationships: ["Belongs to conversations via conversation_id."],
    notes: [
      "Only readable when AI Customer Message Monitoring is enabled.",
      "Reading messages via AI never marks them as read; replies require confirmation.",
    ],
  },
  {
    table: "roles",
    businessLabel: "User profile & roles",
    purpose: "Stores account role ('customer', 'user', or 'admin'), display name, and optional phone number.",
    ownerScope: "Authenticated owner's own profile row (or display names of customers participating in authorized business conversations).",
    safeColumns: ["role", "user_name", "phone_number"],
    excludedPrivateColumns: ["user_id", "photo"],
    relationships: ["Links one-to-one with authenticated user accounts."],
    notes: ["Roles cannot be changed through BuzAid ai."],
  },
] as const;

export type AppFeatureInfo = {
  area: string;
  route: string;
  howItWorks: string;
};

export const BUZAID_FEATURE_GUIDE: readonly AppFeatureInfo[] = [
  {
    area: "Business Dashboard & Overview",
    route: "/user",
    howItWorks:
      "Central workspace showing live queue stats, business shortcuts, and quick navigation to queues, sales, services, inbox, AI assistant, and settings.",
  },
  {
    area: "Queue Management & QR Check-In",
    route: "/user/queue",
    howItWorks:
      "Manage waiting customers in order, call the next customer, mark served (with optional customer approval requests for phone queues), skip or cancel entries, and share the business QR code (/qrcode/[projectId] or /share-queue/[projectId]) so customers join from their phones or via phoneless walk-in registration.",
  },
  {
    area: "Sales, Financial Ledger & Debts",
    route: "/user/sales",
    howItWorks:
      "Track daily sales, other income, expenses, and capital entries in GH₵, record customer debts (with mandatory evidence photo in Create debt), and log partial or full debt repayments.",
  },
  {
    area: "Services & Sub-Services",
    route: "/user/service",
    howItWorks:
      "Create, edit, and price services and optional sub-service variants/packages displayed to customers on Home and Search.",
  },
  {
    area: "Products Screen",
    route: "/user/product",
    howItWorks:
      "Manages business offerings alongside Services (there is no separate inventory stock quantity table yet).",
  },
  {
    area: "Customer Inbox & AI Message Monitoring",
    route: "/user/inbox",
    howItWorks:
      "Chat directly with customers. When AI Customer Message Monitoring is enabled in Settings, BuzAid ai can summarize unread/unanswered messages, flag complaints, and prepare editable reply drafts (never auto-sending or marking read).",
  },
  {
    area: "Business Settings & Profile",
    route: "/user/settings",
    howItWorks:
      "Update business name, category, description, location, and working hours. BuzAid ai can also prepare a confirmation card to update profile fields safely.",
  },
  {
    area: "Customer Discovery & Saved Businesses",
    route: "/home",
    howItWorks:
      "Customers discover nearby businesses, search services with Fast Search or AI Search, bookmark/save favorite businesses, join queues, track waiting position (/queue), view history (/history), and manage their own profile (/settings).",
  },
] as const;

export const BUZAID_KNOWN_SCHEMA_GAPS: readonly SchemaGapInfo[] = [
  {
    topic: "Exact revenue per service",
    existsInDatabase: false,
    canEstimateFromExistingData: true,
    missingPiece:
      "Sales records in the financial ledger are not directly linked to individual services.",
    recommendedUserAction:
      "BuzAid ai can estimate service revenue using served queue counts × listed service price and scan sale descriptions for service names (clearly marked as estimates). Linking sales to services would require adding an optional service link in a reviewed future migration.",
  },
  {
    topic: "True gross or net profit (with cost of goods / unit costs)",
    existsInDatabase: false,
    canEstimateFromExistingData: true,
    missingPiece:
      "Unit costs / cost-of-goods-sold (COGS) and automatic depreciation/tax fields are not recorded.",
    recommendedUserAction:
      "BuzAid ai calculates net cash (sales + other income − recorded expenses) and explains that unrecorded costs are excluded.",
  },
  {
    topic: "Products & inventory stock quantities",
    existsInDatabase: false,
    canEstimateFromExistingData: false,
    missingPiece:
      "There is no separate products, stock count, purchase order, or stock adjustment table yet.",
    recommendedUserAction:
      "Use the Services / Products screen for service listings and prices. Stock tracking requires a dedicated inventory schema migration if needed later.",
  },
  {
    topic: "Creating a brand-new debt record via chat",
    existsInDatabase: true,
    canEstimateFromExistingData: false,
    missingPiece:
      "Recording a new debt requires attaching a mandatory evidence photo (and optional Ghana Card document), which chat confirmation cards do not capture.",
    recommendedUserAction:
      "Use Sales -> Create debt to upload the required evidence photo and register the debt securely.",
  },
  {
    topic: "Customer loyalty profiles / cross-visit IDs",
    existsInDatabase: false,
    canEstimateFromExistingData: true,
    missingPiece:
      "Walk-in/phoneless queue entries and ledger sales do not share a unified customer_id ledger key.",
    recommendedUserAction:
      "BuzAid ai can still count queue visits and match debts by customer name or phone number where recorded, noting exact limitations.",
  },
  {
    topic: "Payment method breakdown on regular sales",
    existsInDatabase: false,
    canEstimateFromExistingData: false,
    missingPiece:
      "Payment method (e.g. Cash vs Mobile Money) is stored on debt repayments, not on regular sales/ledger entries.",
    recommendedUserAction:
      "BuzAid ai can break down payment methods for debt repayments only, unless a payment method field is added to ledger entries later.",
  },
  {
    topic: "Staff / employee performance metrics",
    existsInDatabase: false,
    canEstimateFromExistingData: false,
    missingPiece:
      "Queue serves and ledger entries are scoped to the business owner rather than individual staff members.",
    recommendedUserAction:
      "Add staff accounts and staff assignment fields via a reviewed migration if multi-staff tracking is needed.",
  },
] as const;

export function inspectDatabaseCapabilities(topic?: string | null) {
  const query = (topic ?? "").trim().toLowerCase();

  const matchingTables = query
    ? BUZAID_BUSINESS_SCHEMA.filter(
        (entry) =>
          entry.table.toLowerCase().includes(query) ||
          entry.businessLabel.toLowerCase().includes(query) ||
          entry.purpose.toLowerCase().includes(query) ||
          entry.safeColumns.some((col) => col.toLowerCase().includes(query)),
      )
    : [...BUZAID_BUSINESS_SCHEMA];

  const matchingGaps = query
    ? BUZAID_KNOWN_SCHEMA_GAPS.filter(
        (gap) =>
          gap.topic.toLowerCase().includes(query) ||
          gap.missingPiece.toLowerCase().includes(query) ||
          gap.recommendedUserAction.toLowerCase().includes(query),
      )
    : [...BUZAID_KNOWN_SCHEMA_GAPS];

  const matchingFeatures = query
    ? BUZAID_FEATURE_GUIDE.filter(
        (feature) =>
          feature.area.toLowerCase().includes(query) ||
          feature.route.toLowerCase().includes(query) ||
          feature.howItWorks.toLowerCase().includes(query),
      )
    : [...BUZAID_FEATURE_GUIDE];

  return {
    query: query || "all",
    calculationRules: [...BUZAID_FINANCIAL_RULES],
    availableSources: (matchingTables.length > 0
      ? matchingTables
      : [...BUZAID_BUSINESS_SCHEMA]
    ).map((entry) => ({
      area: entry.businessLabel,
      purpose: entry.purpose,
      relationships: entry.relationships,
      notes: entry.notes,
      availableFields: entry.safeColumns,
    })),
    applicationFeatures:
      matchingFeatures.length > 0 ? matchingFeatures : [...BUZAID_FEATURE_GUIDE],
    knownLimitations: matchingGaps,
    securityBoundary:
      "All queries are scoped automatically to the authenticated owner's business via Supabase Auth and RLS, never execute arbitrary SQL, never expose private documents, PIN hashes, queue codes, reporter IDs, or credentials, and require owner confirmation for write actions.",
  };
}

const CACHED_SCHEMA_AWARENESS_BLOCK = [
  "DATABASE & APPLICATION UNDERSTANDING (internal knowledge — never print raw table or column names to business owners):",
  "- Business profile: name, category, location, description, working hours (updatable via propose_update_business_profile confirmation card).",
  "- Sales & financial ledger: types are sale, income (other income), expense, capital, debt. Has amount, description, service mode, and date (NO service link, NO payment method, NO unit cost/COGS).",
  "- Customer debts: original amount, amount paid, remaining balance, due date, status (pending / partially_paid / paid), phone number, customer name. Evidence photos & Ghana Card paths are strictly private.",
  "- Debt repayments: amount, payment method (e.g. Cash / Mobile Money), note, date linked to each customer debt.",
  "- Services & sub-service options: name, category, description, optional listed price (no separate products/inventory stock table yet).",
  "- Customer queues: customer name, service, phone/phoneless mode, joined/called/served/cancelled timestamps (active = not served and not cancelled), plus queue service approval requests and QR check-in code counts.",
  "- Engagement & feedback: saved/bookmarked business counts and issue report counts by status (pending / reviewing / resolved / rejected) without exposing customer identities.",
  "- Cross-record customer search: search_customers matches a customer by name or phone across queues, debts, repayments, and (if Message Monitoring is ON) inbox conversations.",
  "- App screens for guidance: Dashboard (/user), Queue & QR (/user/queue), Sales/Ledger/Create debt (/user/sales), Services (/user/service), Products (/user/product), Inbox (/user/inbox), BuzAid ai (/user/ai), Settings (/user/settings). Customer side: Home & Search (/home), Active Queue (/queue), History (/history), Settings (/settings).",
  "- Exact formulas: Revenue = sales + other income. Net cash = sales + other income - expenses (NOT true accounting profit because COGS/unit costs are not recorded). Capital and debt repayments are separate from sales. Always use Ghana time (GMT/UTC+0) and GH₵ formatting.",
].join("\n");

export function buildSchemaAwarenessPromptBlock(): string {
  return CACHED_SCHEMA_AWARENESS_BLOCK;
}

export type ConversationContextHint = {
  lastPeriodHint: string | null;
  lastTopicHint: string | null;
};

const PERIOD_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "tomorrow", regex: /\btomorrow\b/i },
  { label: "yesterday", regex: /\byesterday\b/i },
  { label: "today", regex: /\btoday\b|\bthis morning\b|\bright now\b/i },
  { label: "last weekend", regex: /\blast weekend\b|\bover the weekend\b/i },
  { label: "this weekend", regex: /\bthis weekend\b|\bweekend\b/i },
  { label: "last week", regex: /\blast week\b|\bprevious week\b/i },
  { label: "this week", regex: /\bthis week\b/i },
  { label: "last month", regex: /\blast month\b|\bprevious month\b/i },
  { label: "this month", regex: /\bthis month\b/i },
  { label: "last year", regex: /\blast year\b|\bprevious year\b/i },
  { label: "this year", regex: /\bthis year\b/i },
  { label: "last 7 days", regex: /\blast\s*7\s*days\b|\bpast week\b/i },
  { label: "last 30 days", regex: /\blast\s*30\s*days\b|\bpast month\b/i },
  { label: "all time", regex: /\ball time\b|\bever\b|\bsince start\b/i },
];

const TOPIC_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "sales comparison", regex: /\bcompar|versus|\bvs\b|\bmore than\b|\bless than\b/i },
  { label: "sales/revenue", regex: /\bsales?\b|\bsold\b|\bmoney\b|\bmade\b|\brevenue\b|\bincome\b|\bearned\b/i },
  { label: "expenses", regex: /\bexpense|\bspent\b|\bcost/i },
  { label: "debts/repayments", regex: /\bdebt|\bowe|\bowing\b|\brepay|\bcredit\b|\bpaid\b/i },
  { label: "queues/customers", regex: /\bqueue|\bwaiting\b|\bserved\b|\bcancel|\bjoined\b|\bcame in\b|\bregistered\b|\bbusiest\b|\bcustomer|\bpeople\b/i },
  { label: "services", regex: /\bservice|\bpopular\b|\bbest\b|\btop\b/i },
  { label: "business report", regex: /\breport\b|\bactivity\b|\bsummary\b|\boverview\b/i },
];

/**
 * Extracts compact topic & period context from recent turns so follow-up questions
 * ("What about last week?", "Which service contributed the most?") resolve accurately.
 */
export function extractConversationContext(
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }>,
): ConversationContextHint {
  let lastPeriodHint: string | null = null;
  let lastTopicHint: string | null = null;

  const scan = (targetRole: "user" | "assistant") => {
    for (let i = history.length - 1; i >= 0; i -= 1) {
      if (history[i].role !== targetRole) continue;
      const text = history[i].content;
      if (!lastPeriodHint) {
        for (const pattern of PERIOD_PATTERNS) {
          if (pattern.regex.test(text)) {
            lastPeriodHint = pattern.label;
            break;
          }
        }
      }
      if (!lastTopicHint) {
        for (const pattern of TOPIC_PATTERNS) {
          if (pattern.regex.test(text)) {
            lastTopicHint = pattern.label;
            break;
          }
        }
      }
      if (lastPeriodHint && lastTopicHint) break;
    }
  };

  // Prefer explicit user turns over generic assistant paraphrases (e.g. "Here is your weekend summary").
  scan("user");
  if (!lastPeriodHint || !lastTopicHint) {
    scan("assistant");
  }

  return { lastPeriodHint, lastTopicHint };
}

/**
 * Determines whether a prompt benefits from deeper multi-step reasoning effort.
 */
export function isComplexAnalyticalQuestion(message: string): boolean {
  const text = message.trim();
  if (text.length >= 90) return true;
  if (/\b(more|less|better|worse|higher|lower)\b.*\bthan\b/i.test(text)) {
    return true;
  }
  return /\b(compar|versus|vs\b|why|trend|insight|busiest|attention|focus|doing|perform|most money|best service|profit|overview|summari[sz]e|analy[sz]e|calculate|missing|recommend|advice|pattern|breakdown|combine)\b/i.test(
    text,
  );
}

/**
 * Matches genuine questions about who developed, built, created, or designed BuzAid / BuzAid ai.
 * Intentionally avoids matching business-record questions like "who made the last sale?" or "who created this debt?".
 */
export function isDeveloperInfoQuestion(message: string): boolean {
  const text = message.trim().toLowerCase();
  if (!text || text.length > 220) return false;

  // Guard against business-record questions
  if (
    /\b(debt|sale|sales|ledger|expense|payment|invoice|order|queue|ticket|service|customer|client|owe|owing|paid|balance)\b/.test(
      text,
    )
  ) {
    return false;
  }

  // Direct references to the developer or DevCraft
  if (/\b(solomon\s+arthur|devcraft|about\s+(the\s+)?developer|developer\s+(info|details|profile))\b/.test(text)) {
    return true;
  }

  // Asking about creator / designer / developer / builder of BuzAid or the AI
  if (
    /\b(who|whose|tell me about|info about|details about|show)\b.*\b(develop(?:er|ed)?|creat(?:or|ed|e)|design(?:er|ed)?|build|built|builder|author|programmer|coder|founder|owner|behind|made|make)\b/.test(
      text,
    ) &&
    /\b(you|u|ur|your|this|app|platform|system|website|buzaid|ai|assistant|bot|it|software)\b/.test(
      text,
    )
  ) {
    return true;
  }

  // Short noun phrases like "your creator", "buzaid developer", "ai designer"
  if (
    /^(your|ur|the|buzaid(\s+ai)?|app|this\s+app)\s+(developer|creator|designer|builder|author|founder|maker)\??$/.test(
      text,
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Instant, verified developer profile sourced directly from AboutDeveloperModal.tsx.
 * Contains no invented qualifications or extra claims.
 */
export function formatDeveloperInfoResponse(): string {
  return [
    "### About the Developer",
    "",
    "| Detail | Information |",
    "| :--- | :--- |",
    "| **Developer** | **Solomon Arthur** |",
    "| **Role** | Software Developer |",
    "| **Studio** | DevCraft |",
    "| **School** | Mount Zion Methodist School |",
    "",
    "**Other apps by DevCraft**",
    "- **HouseHubb** — househubb.vercel.app",
    "- **EaseWay** — easeway-chi.vercel.app",
    "- **ServeNext** — servenext-site.vercel.app",
    "",
    "You can also view this anytime under **Settings → About**.",
  ].join("\n");
}

