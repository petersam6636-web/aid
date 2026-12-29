import type {
  BusinessDebtsRow,
  BusinessLedgerRow,
  DebtPaymentsRow,
  ProjectRow,
  ServiceQueuesRow,
  ServiceSubRow,
  ServicesRow,
} from "@/types";

export const AI_DATE_PERIODS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "last_7_days",
  "last_30_days",
  "all_time",
  "custom",
] as const;

export type AiDatePeriod = (typeof AI_DATE_PERIODS)[number];

export type DateRange = {
  period: AiDatePeriod;
  label: string;
  startDateKey: string | null;
  endDateKey: string | null;
  startIso: string | null;
  endIso: string | null;
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Ghana operates on GMT (UTC+0) year-round with no daylight saving time.
 */
export function getAccraDateKey(input: Date | string): string | null {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function isValidDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_KEY_PATTERN.test(value.trim())) {
    return false;
  }
  const [y, m, d] = value.trim().split("-").map(Number);
  const parsed = new Date(Date.UTC(y, m - 1, d));
  return (
    parsed.getUTCFullYear() === y &&
    parsed.getUTCMonth() === m - 1 &&
    parsed.getUTCDate() === d
  );
}

function addUtcDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function startOfUtcDayIso(dateKey: string): string {
  return `${dateKey}T00:00:00.000Z`;
}

function endOfUtcDayIso(dateKey: string): string {
  return `${dateKey}T23:59:59.999Z`;
}

function getMonthRange(year: number, monthIndex: number) {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return {
    startDateKey: `${start.getUTCFullYear()}-${pad2(start.getUTCMonth() + 1)}-${pad2(start.getUTCDate())}`,
    endDateKey: `${end.getUTCFullYear()}-${pad2(end.getUTCMonth() + 1)}-${pad2(end.getUTCDate())}`,
  };
}

export function resolveDateRange({
  period,
  startDate,
  endDate,
  now = new Date(),
}: {
  period?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  now?: Date;
}): DateRange {
  const todayKey = getAccraDateKey(now) ?? "1970-01-01";
  const [ty, tm, td] = todayKey.split("-").map(Number);
  const todayUtc = new Date(Date.UTC(ty, tm - 1, td));
  const dayOfWeek = todayUtc.getUTCDay(); // 0=Sun..6=Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7;

  const trimmedStart = typeof startDate === "string" ? startDate.trim() : "";
  const trimmedEnd = typeof endDate === "string" ? endDate.trim() : "";

  if (trimmedStart && isValidDateKey(trimmedStart)) {
    const resolvedEnd =
      trimmedEnd && isValidDateKey(trimmedEnd) ? trimmedEnd : trimmedStart;
    const [startKey, endKey] =
      trimmedStart <= resolvedEnd
        ? [trimmedStart, resolvedEnd]
        : [resolvedEnd, trimmedStart];
    return {
      period: "custom",
      label: startKey === endKey ? startKey : `${startKey} to ${endKey}`,
      startDateKey: startKey,
      endDateKey: endKey,
      startIso: startOfUtcDayIso(startKey),
      endIso: endOfUtcDayIso(endKey),
    };
  }

  const normalizedPeriod = (
    typeof period === "string" &&
    AI_DATE_PERIODS.includes(period as AiDatePeriod)
      ? period
      : "today"
  ) as AiDatePeriod;

  switch (normalizedPeriod) {
    case "today":
      return {
        period: "today",
        label: `Today (${todayKey})`,
        startDateKey: todayKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(todayKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    case "yesterday": {
      const yKey = addUtcDays(todayKey, -1);
      return {
        period: "yesterday",
        label: `Yesterday (${yKey})`,
        startDateKey: yKey,
        endDateKey: yKey,
        startIso: startOfUtcDayIso(yKey),
        endIso: endOfUtcDayIso(yKey),
      };
    }
    case "this_week": {
      const mondayKey = addUtcDays(todayKey, -daysSinceMonday);
      return {
        period: "this_week",
        label: `This week (${mondayKey} to ${todayKey})`,
        startDateKey: mondayKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(mondayKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    }
    case "last_week": {
      const thisMonday = addUtcDays(todayKey, -daysSinceMonday);
      const prevMonday = addUtcDays(thisMonday, -7);
      const prevSunday = addUtcDays(thisMonday, -1);
      return {
        period: "last_week",
        label: `Last week (${prevMonday} to ${prevSunday})`,
        startDateKey: prevMonday,
        endDateKey: prevSunday,
        startIso: startOfUtcDayIso(prevMonday),
        endIso: endOfUtcDayIso(prevSunday),
      };
    }
    case "this_month": {
      const startKey = `${ty}-${pad2(tm)}-01`;
      return {
        period: "this_month",
        label: `This month (${startKey} to ${todayKey})`,
        startDateKey: startKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(startKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    }
    case "last_month": {
      const { startDateKey, endDateKey } = getMonthRange(ty, tm - 2);
      return {
        period: "last_month",
        label: `Last month (${startDateKey} to ${endDateKey})`,
        startDateKey,
        endDateKey,
        startIso: startOfUtcDayIso(startDateKey),
        endIso: endOfUtcDayIso(endDateKey),
      };
    }
    case "last_7_days": {
      const startKey = addUtcDays(todayKey, -6);
      return {
        period: "last_7_days",
        label: `Last 7 days (${startKey} to ${todayKey})`,
        startDateKey: startKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(startKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    }
    case "last_30_days": {
      const startKey = addUtcDays(todayKey, -29);
      return {
        period: "last_30_days",
        label: `Last 30 days (${startKey} to ${todayKey})`,
        startDateKey: startKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(startKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    }
    case "all_time":
    default:
      return {
        period: "all_time",
        label: "All recorded time",
        startDateKey: null,
        endDateKey: null,
        startIso: null,
        endIso: null,
      };
  }
}

export function roundMoney(value: number): number {
  return Math.round((Number.isFinite(value) ? value : 0) * 100) / 100;
}

export function formatGhs(value: number): string {
  return `GH₵${roundMoney(value).toLocaleString("en-GH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function isTimestampInRange(timestamp: string | null | undefined, range: DateRange): boolean {
  if (!timestamp) return false;
  const dateKey = getAccraDateKey(timestamp);
  if (!dateKey) return false;
  if (range.startDateKey && dateKey < range.startDateKey) return false;
  if (range.endDateKey && dateKey > range.endDateKey) return false;
  return true;
}

export function summarizeLedger(
  records: Pick<
    BusinessLedgerRow,
    "id" | "type" | "amount" | "description" | "service_mode" | "created_at"
  >[],
  range: DateRange,
  options?: { includeRecords?: boolean; recordLimit?: number; entryType?: string | null },
) {
  const limit = Math.min(Math.max(options?.recordLimit ?? 15, 1), 25);
  const matching = records.filter((row) => {
    if (!isTimestampInRange(row.created_at, range)) return false;
    if (options?.entryType && row.type !== options.entryType) return false;
    return true;
  });

  let totalSales = 0;
  let salesCount = 0;
  let totalIncome = 0;
  let incomeCount = 0;
  let totalExpenses = 0;
  let expenseCount = 0;
  let totalCapital = 0;
  let capitalCount = 0;
  let debtEntriesCount = 0;

  const dailySalesMap = new Map<string, number>();

  for (const row of matching) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;
    const dayKey = getAccraDateKey(row.created_at) ?? "unknown";

    if (row.type === "sale") {
      totalSales += amount;
      salesCount += 1;
      dailySalesMap.set(dayKey, roundMoney((dailySalesMap.get(dayKey) ?? 0) + amount));
    } else if (row.type === "income") {
      totalIncome += amount;
      incomeCount += 1;
    } else if (row.type === "expense") {
      totalExpenses += amount;
      expenseCount += 1;
    } else if (row.type === "capital") {
      totalCapital += amount;
      capitalCount += 1;
    } else if (row.type === "debt") {
      debtEntriesCount += 1;
    }
  }

  const revenue = roundMoney(totalSales + totalIncome);
  const netCash = roundMoney(totalSales + totalIncome - totalExpenses);
  const averageSale = salesCount > 0 ? roundMoney(totalSales / salesCount) : 0;

  const dailySalesBreakdown = [...dailySalesMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-31)
    .map(([date, amount]) => ({ date, amount: roundMoney(amount) }));

  const sortedRecords = [...matching].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  return {
    period: range.label,
    currency: "GHS",
    totalTransactions: matching.length,
    totalSales: roundMoney(totalSales),
    salesCount,
    averageSale,
    totalIncome: roundMoney(totalIncome),
    incomeCount,
    totalExpenses: roundMoney(totalExpenses),
    expenseCount,
    totalCapital: roundMoney(totalCapital),
    capitalCount,
    debtLedgerEntriesCount: debtEntriesCount,
    revenue,
    netCash,
    dailySalesBreakdown,
    ...(options?.includeRecords
      ? {
          records: sortedRecords.slice(0, limit).map((row) => ({
            id: row.id,
            type: row.type,
            amount: roundMoney(Number(row.amount)),
            description: row.description,
            serviceMode: row.service_mode,
            createdAt: row.created_at,
          })),
          recordsTruncated: sortedRecords.length > limit,
        }
      : {}),
  };
}

export function compareLedgerPeriods(
  records: Pick<
    BusinessLedgerRow,
    "id" | "type" | "amount" | "description" | "service_mode" | "created_at"
  >[],
  currentRange: DateRange,
  previousRange: DateRange,
) {
  const current = summarizeLedger(records, currentRange);
  const previous = summarizeLedger(records, previousRange);

  const salesDelta = roundMoney(current.totalSales - previous.totalSales);
  const salesPercentChange =
    previous.totalSales > 0
      ? roundMoney((salesDelta / previous.totalSales) * 100)
      : null;

  const revenueDelta = roundMoney(current.revenue - previous.revenue);
  const netCashDelta = roundMoney(current.netCash - previous.netCash);
  const expenseDelta = roundMoney(current.totalExpenses - previous.totalExpenses);

  return {
    currency: "GHS",
    current: {
      period: current.period,
      totalSales: current.totalSales,
      salesCount: current.salesCount,
      averageSale: current.averageSale,
      totalIncome: current.totalIncome,
      totalExpenses: current.totalExpenses,
      revenue: current.revenue,
      netCash: current.netCash,
    },
    previous: {
      period: previous.period,
      totalSales: previous.totalSales,
      salesCount: previous.salesCount,
      averageSale: previous.averageSale,
      totalIncome: previous.totalIncome,
      totalExpenses: previous.totalExpenses,
      revenue: previous.revenue,
      netCash: previous.netCash,
    },
    comparison: {
      salesDelta,
      salesPercentChange,
      revenueDelta,
      netCashDelta,
      expenseDelta,
    },
  };
}

export type DebtRowForAi = Pick<
  BusinessDebtsRow,
  | "id"
  | "full_name"
  | "phone_number"
  | "amount"
  | "amount_paid"
  | "balance"
  | "description"
  | "due_date"
  | "status"
  | "created_at"
  | "paid_at"
>;

export function computeDebtBalance(
  debt: Pick<BusinessDebtsRow, "amount" | "amount_paid" | "balance">,
): number {
  const fallbackBalance = Number(debt.amount) - Number(debt.amount_paid);
  const raw = debt.balance !== null && debt.balance !== undefined
    ? Number(debt.balance)
    : fallbackBalance;
  return roundMoney(Math.max(0, Number.isFinite(raw) ? raw : 0));
}

export function summarizeDebts(
  debts: DebtRowForAi[],
  payments: Pick<DebtPaymentsRow, "id" | "debt_id" | "amount" | "payment_method" | "note" | "created_at">[],
  options?: {
    statusFilter?: "all" | "outstanding" | "pending" | "partially_paid" | "paid";
    searchName?: string | null;
    limit?: number;
    now?: Date;
  },
) {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 30);
  const todayKey = getAccraDateKey(options?.now ?? new Date()) ?? "1970-01-01";
  const statusFilter = options?.statusFilter ?? "outstanding";
  const search = options?.searchName?.trim().toLowerCase() ?? "";

  let totalOriginal = 0;
  let totalPaidOnDebts = 0;
  let totalOutstanding = 0;
  let outstandingCount = 0;
  let pendingCount = 0;
  let partiallyPaidCount = 0;
  let paidCount = 0;
  let overdueCount = 0;

  const enriched = debts.map((debt) => {
    const balance = computeDebtBalance(debt);
    const isOverdue = Boolean(
      balance > 0 && debt.due_date && debt.due_date.slice(0, 10) < todayKey,
    );
    totalOriginal += Number(debt.amount) || 0;
    totalPaidOnDebts += Number(debt.amount_paid) || 0;
    totalOutstanding += balance;
    if (balance > 0) outstandingCount += 1;
    if (debt.status === "pending") pendingCount += 1;
    if (debt.status === "partially_paid") partiallyPaidCount += 1;
    if (debt.status === "paid") paidCount += 1;
    if (isOverdue) overdueCount += 1;

    return {
      id: debt.id,
      fullName: debt.full_name,
      phoneNumber: debt.phone_number,
      originalAmount: roundMoney(Number(debt.amount)),
      amountPaid: roundMoney(Number(debt.amount_paid)),
      remainingBalance: balance,
      status: debt.status,
      dueDate: debt.due_date,
      isOverdue,
      description: debt.description,
      createdAt: debt.created_at,
      paidAt: debt.paid_at ?? null,
    };
  });

  const totalPaymentsCollected = roundMoney(
    payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
  );

  const filtered = enriched
    .filter((debt) => {
      if (statusFilter === "outstanding" && debt.remainingBalance <= 0) return false;
      if (statusFilter === "pending" && debt.status !== "pending") return false;
      if (statusFilter === "partially_paid" && debt.status !== "partially_paid") return false;
      if (statusFilter === "paid" && debt.status !== "paid") return false;
      if (search && !debt.fullName.toLowerCase().includes(search)) return false;
      return true;
    })
    .sort((a, b) => b.remainingBalance - a.remainingBalance);

  return {
    currency: "GHS",
    note: "In BuzAid, business_debts tracks recorded debt balances linked to this business.",
    summary: {
      totalDebtRecords: debts.length,
      outstandingRecords: outstandingCount,
      pendingCount,
      partiallyPaidCount,
      paidCount,
      overdueCount,
      totalOriginalAmount: roundMoney(totalOriginal),
      totalPaidOnDebts: roundMoney(totalPaidOnDebts),
      totalPaymentsCollected,
      totalOutstandingBalance: roundMoney(totalOutstanding),
    },
    records: filtered.slice(0, limit),
    recordsTruncated: filtered.length > limit,
  };
}

export type QueueRowForAi = Pick<
  ServiceQueuesRow,
  | "id"
  | "name"
  | "phone_number"
  | "service_id"
  | "served"
  | "served_at"
  | "created_at"
  | "cancelled"
  | "cancelled_at"
  | "called_at"
  | "userMode"
>;

export function summarizeQueues(
  queues: QueueRowForAi[],
  services: Pick<ServicesRow, "id" | "service_name">[],
  range: DateRange,
  options?: { includeWaitingList?: boolean; limit?: number },
) {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 30);
  const serviceById = new Map(services.map((s) => [s.id, s.service_name]));

  const activeQueues = queues
    .filter((q) => !q.served && !q.cancelled)
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );

  const waitingOnly = activeQueues.filter((q) => !q.called_at);
  const calledActive = activeQueues.filter((q) => Boolean(q.called_at));

  const joinedInRange = queues.filter((q) => isTimestampInRange(q.created_at, range));
  const servedInRange = queues.filter((q) => q.served && isTimestampInRange(q.served_at ?? q.created_at, range));
  const cancelledInRange = queues.filter((q) => q.cancelled && isTimestampInRange(q.cancelled_at ?? q.created_at, range));

  const serviceDemand = new Map<string, { serviceId: string; serviceName: string; count: number }>();
  for (const queue of joinedInRange) {
    const serviceName = serviceById.get(queue.service_id) ?? "Unknown service";
    const existing = serviceDemand.get(queue.service_id) ?? {
      serviceId: queue.service_id,
      serviceName,
      count: 0,
    };
    existing.count += 1;
    serviceDemand.set(queue.service_id, existing);
  }

  return {
    period: range.label,
    liveQueue: {
      totalActive: activeQueues.length,
      waitingCount: waitingOnly.length,
      calledCount: calledActive.length,
    },
    periodActivity: {
      joinedCount: joinedInRange.length,
      servedCount: servedInRange.length,
      cancelledCount: cancelledInRange.length,
    },
    topServicesInPeriod: [...serviceDemand.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    ...(options?.includeWaitingList
      ? {
          activeCustomers: activeQueues.slice(0, limit).map((q, index) => ({
            position: index + 1,
            name: q.name,
            serviceName: serviceById.get(q.service_id) ?? "Service",
            status: q.called_at ? "called" : "waiting",
            mode: q.userMode,
            joinedAt: q.created_at,
          })),
          activeCustomersTruncated: activeQueues.length > limit,
        }
      : {}),
  };
}

export function summarizeServices(
  services: Pick<
    ServicesRow,
    "id" | "service_name" | "category" | "description" | "price" | "created_at"
  >[],
  serviceSubs: Pick<ServiceSubRow, "id" | "service_id" | "name" | "price">[],
  queues: Pick<ServiceQueuesRow, "service_id" | "served" | "cancelled">[],
  includeSubServices = true,
) {
  const subsByService = new Map<string, Array<{ name: string; price: number | null }>>();
  for (const sub of serviceSubs) {
    const list = subsByService.get(sub.service_id) ?? [];
    list.push({ name: sub.name, price: sub.price });
    subsByService.set(sub.service_id, list);
  }

  const statsByService = new Map<
    string,
    { total: number; waiting: number; served: number; cancelled: number }
  >();
  for (const q of queues) {
    const stat = statsByService.get(q.service_id) ?? {
      total: 0,
      waiting: 0,
      served: 0,
      cancelled: 0,
    };
    stat.total += 1;
    if (q.served) stat.served += 1;
    else if (q.cancelled) stat.cancelled += 1;
    else stat.waiting += 1;
    statsByService.set(q.service_id, stat);
  }

  const items = services
    .map((service) => {
      const stats = statsByService.get(service.id) ?? {
        total: 0,
        waiting: 0,
        served: 0,
        cancelled: 0,
      };
      return {
        id: service.id,
        name: service.service_name,
        category: service.category,
        price: service.price,
        description: service.description,
        queueDemand: stats.total,
        currentlyWaiting: stats.waiting,
        totalServed: stats.served,
        totalCancelled: stats.cancelled,
        ...(includeSubServices
          ? { options: subsByService.get(service.id) ?? [] }
          : {}),
      };
    })
    .sort((a, b) => b.queueDemand - a.queueDemand);

  return {
    totalServices: services.length,
    mostPopularService:
      items.length > 0 && items[0].queueDemand > 0 ? items[0].name : null,
    services: items.slice(0, 30),
    servicesTruncated: items.length > 30,
  };
}

export function formatWorkingHours(workingHours: ProjectRow["working_hours"]) {
  if (!workingHours || typeof workingHours !== "object" || Array.isArray(workingHours)) {
    return null;
  }
  const days = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ];
  const hoursRecord = workingHours as Record<string, unknown>;
  const formatted: Record<string, string> = {};
  for (const day of days) {
    const entry = hoursRecord[day];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    if (obj.is_open === true && typeof obj.open === "string" && typeof obj.close === "string") {
      formatted[day] = `${obj.open} - ${obj.close}`;
    } else if (obj.is_open === false) {
      formatted[day] = "Closed";
    }
  }
  return Object.keys(formatted).length > 0 ? formatted : null;
}

export function summarizeBusinessProfile(
  project: Pick<
    ProjectRow,
    | "id"
    | "business_name"
    | "category"
    | "description"
    | "working_hours"
    | "country"
    | "city"
    | "town"
    | "village"
    | "suburb"
    | "created_at"
  >,
) {
  const location = [
    project.suburb,
    project.village,
    project.town,
    project.city,
    project.country,
  ]
    .filter((part): part is string => Boolean(part && part.trim()))
    .join(", ");

  return {
    id: project.id,
    businessName: project.business_name,
    category: project.category,
    description: project.description,
    location: location || "Not specified",
    workingHours: formatWorkingHours(project.working_hours),
    createdAt: project.created_at,
  };
}
