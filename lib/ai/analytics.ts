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
    case "tomorrow": {
      const tKey = addUtcDays(todayKey, 1);
      return {
        period: "tomorrow",
        label: `Tomorrow (${tKey})`,
        startDateKey: tKey,
        endDateKey: tKey,
        startIso: startOfUtcDayIso(tKey),
        endIso: endOfUtcDayIso(tKey),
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
    case "this_weekend": {
      const thisMonday = addUtcDays(todayKey, -daysSinceMonday);
      const satKey = addUtcDays(thisMonday, 5);
      const sunKey = addUtcDays(thisMonday, 6);
      return {
        period: "this_weekend",
        label: `This weekend (${satKey} to ${sunKey})`,
        startDateKey: satKey,
        endDateKey: sunKey,
        startIso: startOfUtcDayIso(satKey),
        endIso: endOfUtcDayIso(sunKey),
      };
    }
    case "last_weekend": {
      const thisMonday = addUtcDays(todayKey, -daysSinceMonday);
      const prevSat = addUtcDays(thisMonday, -2);
      const prevSun = addUtcDays(thisMonday, -1);
      return {
        period: "last_weekend",
        label: `Last weekend (${prevSat} to ${prevSun})`,
        startDateKey: prevSat,
        endDateKey: prevSun,
        startIso: startOfUtcDayIso(prevSat),
        endIso: endOfUtcDayIso(prevSun),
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
    case "this_year": {
      const startKey = `${ty}-01-01`;
      return {
        period: "this_year",
        label: `This year (${startKey} to ${todayKey})`,
        startDateKey: startKey,
        endDateKey: todayKey,
        startIso: startOfUtcDayIso(startKey),
        endIso: endOfUtcDayIso(todayKey),
      };
    }
    case "last_year": {
      const startKey = `${ty - 1}-01-01`;
      const endKey = `${ty - 1}-12-31`;
      return {
        period: "last_year",
        label: `Last year (${startKey} to ${endKey})`,
        startDateKey: startKey,
        endDateKey: endKey,
        startIso: startOfUtcDayIso(startKey),
        endIso: endOfUtcDayIso(endKey),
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

export function computeRecentLedgerComparison(
  records: Pick<
    BusinessLedgerRow,
    "id" | "type" | "amount" | "description" | "service_mode" | "created_at"
  >[],
  now = new Date(),
) {
  const buildRow = (period: "today" | "yesterday" | "this_week" | "this_month") => {
    const r = resolveDateRange({ period, now });
    const s = summarizeLedger(records, r);
    return {
      period: r.label,
      totalSales: s.totalSales,
      salesCount: s.salesCount,
      totalIncome: s.totalIncome,
      totalExpenses: s.totalExpenses,
      revenue: s.revenue,
      netCash: s.netCash,
    };
  };

  return {
    today: buildRow("today"),
    yesterday: buildRow("yesterday"),
    thisWeek: buildRow("this_week"),
    thisMonth: buildRow("this_month"),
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
  options?: {
    includeWaitingList?: boolean;
    limit?: number;
    customerName?: string | null;
    phoneNumber?: string | null;
    serviceName?: string | null;
    includeRecentComparison?: boolean;
    now?: Date;
  },
) {
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 30);
  const serviceById = new Map(services.map((s) => [s.id, s.service_name]));
  const nameFilter = options?.customerName?.trim().toLowerCase() ?? "";
  const phoneFilter = options?.phoneNumber?.replace(/[\s\-()]+/g, "").trim() ?? "";
  const serviceFilter = options?.serviceName?.trim().toLowerCase() ?? "";
  const hasCustomerFilter = Boolean(nameFilter || phoneFilter);

  const activeQueues = queues
    .filter((q) => !q.served && !q.cancelled)
    .sort(
      (a, b) =>
        new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );

  const activePositionById = new Map<string, number>();
  activeQueues.forEach((q, idx) => {
    activePositionById.set(q.id, idx + 1);
  });

  const waitingOnly = activeQueues.filter((q) => !q.called_at);
  const calledActive = activeQueues.filter((q) => Boolean(q.called_at));

  const matchesService = (q: QueueRowForAi) => {
    if (!serviceFilter) return true;
    const svcName = (serviceById.get(q.service_id) ?? "").toLowerCase();
    return svcName.includes(serviceFilter);
  };

  const countForRange = (targetRange: DateRange) => ({
    period: targetRange.label,
    joinedCount: queues.filter(
      (q) => isTimestampInRange(q.created_at, targetRange) && matchesService(q),
    ).length,
    servedCount: queues.filter(
      (q) =>
        q.served &&
        isTimestampInRange(q.served_at ?? q.created_at, targetRange) &&
        matchesService(q),
    ).length,
    cancelledCount: queues.filter(
      (q) =>
        q.cancelled &&
        isTimestampInRange(q.cancelled_at ?? q.created_at, targetRange) &&
        matchesService(q),
    ).length,
  });

  const joinedInRange = queues.filter(
    (q) => isTimestampInRange(q.created_at, range) && matchesService(q),
  );
  const servedInRange = queues.filter(
    (q) =>
      q.served &&
      isTimestampInRange(q.served_at ?? q.created_at, range) &&
      matchesService(q),
  );
  const cancelledInRange = queues.filter(
    (q) =>
      q.cancelled &&
      isTimestampInRange(q.cancelled_at ?? q.created_at, range) &&
      matchesService(q),
  );

  const serviceDemand = new Map<
    string,
    { serviceId: string; serviceName: string; count: number }
  >();
  for (const queue of joinedInRange) {
    const svcName = serviceById.get(queue.service_id) ?? "Unknown service";
    const existing = serviceDemand.get(queue.service_id) ?? {
      serviceId: queue.service_id,
      serviceName: svcName,
      count: 0,
    };
    existing.count += 1;
    serviceDemand.set(queue.service_id, existing);
  }

  const filteredActive = serviceFilter
    ? activeQueues.filter(matchesService)
    : activeQueues;

  const customerMatches = hasCustomerFilter
    ? queues
        .filter((q) => {
          if (!matchesService(q)) return false;
          if (nameFilter && !q.name.toLowerCase().includes(nameFilter)) {
            return false;
          }
          if (phoneFilter) {
            const cleanedPhone = (q.phone_number ?? "").replace(/[\s\-()]+/g, "");
            if (!cleanedPhone.includes(phoneFilter)) return false;
          }
          return true;
        })
        .sort(
          (a, b) =>
            new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
        )
    : [];

  const nowDate = options?.now ?? new Date();
  const shouldIncludeComparison = Boolean(
    options?.includeRecentComparison && !hasCustomerFilter,
  );
  const recentComparison = shouldIncludeComparison
    ? {
        today: countForRange(resolveDateRange({ period: "today", now: nowDate })),
        yesterday: countForRange(resolveDateRange({ period: "yesterday", now: nowDate })),
        thisWeek: countForRange(resolveDateRange({ period: "this_week", now: nowDate })),
        thisMonth: countForRange(resolveDateRange({ period: "this_month", now: nowDate })),
      }
    : undefined;

  return {
    period: range.label,
    ...(serviceFilter ? { serviceFilter: options?.serviceName?.trim() } : {}),
    liveQueue: {
      totalActive: filteredActive.length,
      waitingCount: filteredActive.filter((q) => !q.called_at).length,
      calledCount: filteredActive.filter((q) => Boolean(q.called_at)).length,
      ...(serviceFilter
        ? {
            overallBusinessActive: activeQueues.length,
            overallBusinessWaiting: waitingOnly.length,
            overallBusinessCalled: calledActive.length,
          }
        : {}),
    },
    periodActivity: {
      joinedCount: joinedInRange.length,
      servedCount: servedInRange.length,
      cancelledCount: cancelledInRange.length,
    },
    ...(recentComparison ? { recentComparison } : {}),
    topServicesInPeriod: [...serviceDemand.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    ...(hasCustomerFilter
      ? {
          customerMatchesCount: customerMatches.length,
          customerMatches: customerMatches.slice(0, limit).map((q) => ({
            name: q.name,
            phoneNumber: q.phone_number,
            serviceName: serviceById.get(q.service_id) ?? "Service",
            status: q.served
              ? "served"
              : q.cancelled
                ? "cancelled"
                : q.called_at
                  ? "called"
                  : "waiting",
            currentPosition: activePositionById.get(q.id) ?? null,
            mode: q.userMode,
            joinedAt: q.created_at,
            calledAt: q.called_at,
            servedAt: q.served_at,
            cancelledAt: q.cancelled_at,
          })),
          customerMatchesTruncated: customerMatches.length > limit,
        }
      : {}),
    ...(options?.includeWaitingList
      ? {
          activeCustomers: filteredActive.slice(0, limit).map((q, index) => ({
            position: activePositionById.get(q.id) ?? index + 1,
            name: q.name,
            phoneNumber: q.phone_number,
            serviceName: serviceById.get(q.service_id) ?? "Service",
            status: q.called_at ? "called" : "waiting",
            mode: q.userMode,
            joinedAt: q.created_at,
          })),
          activeCustomersTruncated: filteredActive.length > limit,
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

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

function getWeekdayName(timestamp: string | null | undefined): string | null {
  if (!timestamp) return null;
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return null;
  return WEEKDAY_NAMES[dt.getUTCDay()];
}

function getHourLabel(timestamp: string | null | undefined): string | null {
  if (!timestamp) return null;
  const dt = new Date(timestamp);
  if (Number.isNaN(dt.getTime())) return null;
  const hour = dt.getUTCHours();
  return `${pad2(hour)}:00 GMT`;
}

/**
 * Resolves the natural comparison period immediately preceding a primary period.
 */
export function resolveComparisonRange(
  primary: DateRange,
  now = new Date(),
): DateRange {
  switch (primary.period) {
    case "today":
      return resolveDateRange({ period: "yesterday", now });
    case "this_week":
      return resolveDateRange({ period: "last_week", now });
    case "this_month":
      return resolveDateRange({ period: "last_month", now });
    case "last_7_days": {
      const startKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -7)
        : null;
      const endKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -1)
        : null;
      if (startKey && endKey) {
        return resolveDateRange({ startDate: startKey, endDate: endKey, now });
      }
      return resolveDateRange({ period: "last_week", now });
    }
    case "last_30_days": {
      const startKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -30)
        : null;
      const endKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -1)
        : null;
      if (startKey && endKey) {
        return resolveDateRange({ startDate: startKey, endDate: endKey, now });
      }
      return resolveDateRange({ period: "last_month", now });
    }
    case "yesterday": {
      const prev = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -1)
        : null;
      return prev
        ? resolveDateRange({ startDate: prev, endDate: prev, now })
        : resolveDateRange({ period: "last_week", now });
    }
    case "last_week": {
      const startKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -7)
        : null;
      const endKey = primary.startDateKey
        ? addUtcDays(primary.startDateKey, -1)
        : null;
      return startKey && endKey
        ? resolveDateRange({ startDate: startKey, endDate: endKey, now })
        : resolveDateRange({ period: "last_week", now });
    }
    default:
      return resolveDateRange({ period: "last_month", now });
  }
}

export type LedgerRowForAi = Pick<
  BusinessLedgerRow,
  "id" | "type" | "amount" | "description" | "service_mode" | "created_at"
>;

export function analyzeBusiestPeriods(
  ledgerRows: LedgerRowForAi[],
  queues: QueueRowForAi[],
  range: DateRange,
) {
  const byDate = new Map<
    string,
    { date: string; weekday: string; salesAmount: number; salesCount: number; queuesJoined: number; queuesServed: number }
  >();
  const byWeekday = new Map<
    string,
    { weekday: string; salesAmount: number; salesCount: number; queuesJoined: number; queuesServed: number }
  >();
  const byHour = new Map<
    string,
    { hour: string; salesAmount: number; salesCount: number; queuesJoined: number }
  >();

  const touchDate = (ts: string) => {
    const key = getAccraDateKey(ts);
    if (!key) return null;
    const weekday = getWeekdayName(ts) ?? "Unknown";
    const entry = byDate.get(key) ?? {
      date: key,
      weekday,
      salesAmount: 0,
      salesCount: 0,
      queuesJoined: 0,
      queuesServed: 0,
    };
    byDate.set(key, entry);
    return entry;
  };

  const touchWeekday = (ts: string) => {
    const weekday = getWeekdayName(ts);
    if (!weekday) return null;
    const entry = byWeekday.get(weekday) ?? {
      weekday,
      salesAmount: 0,
      salesCount: 0,
      queuesJoined: 0,
      queuesServed: 0,
    };
    byWeekday.set(weekday, entry);
    return entry;
  };

  const touchHour = (ts: string) => {
    const hour = getHourLabel(ts);
    if (!hour) return null;
    const entry = byHour.get(hour) ?? {
      hour,
      salesAmount: 0,
      salesCount: 0,
      queuesJoined: 0,
    };
    byHour.set(hour, entry);
    return entry;
  };

  for (const row of ledgerRows) {
    if (row.type !== "sale" || !isTimestampInRange(row.created_at, range)) continue;
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;

    const d = touchDate(row.created_at);
    if (d) {
      d.salesAmount = roundMoney(d.salesAmount + amount);
      d.salesCount += 1;
    }
    const w = touchWeekday(row.created_at);
    if (w) {
      w.salesAmount = roundMoney(w.salesAmount + amount);
      w.salesCount += 1;
    }
    const h = touchHour(row.created_at);
    if (h) {
      h.salesAmount = roundMoney(h.salesAmount + amount);
      h.salesCount += 1;
    }
  }

  for (const q of queues) {
    if (isTimestampInRange(q.created_at, range)) {
      const d = touchDate(q.created_at);
      if (d) d.queuesJoined += 1;
      const w = touchWeekday(q.created_at);
      if (w) w.queuesJoined += 1;
      const h = touchHour(q.created_at);
      if (h) h.queuesJoined += 1;
    }
    if (q.served && isTimestampInRange(q.served_at ?? q.created_at, range)) {
      const d = touchDate(q.served_at ?? q.created_at);
      if (d) d.queuesServed += 1;
      const w = touchWeekday(q.served_at ?? q.created_at);
      if (w) w.queuesServed += 1;
    }
  }

  const datesByActivity = [...byDate.values()].sort(
    (a, b) =>
      b.salesAmount - a.salesAmount ||
      b.queuesJoined - a.queuesJoined ||
      b.salesCount - a.salesCount,
  );
  const datesByTraffic = [...byDate.values()].sort(
    (a, b) => b.queuesJoined - a.queuesJoined || b.salesAmount - a.salesAmount,
  );
  const weekdaysRanked = [...byWeekday.values()].sort(
    (a, b) =>
      b.salesAmount - a.salesAmount ||
      b.queuesJoined - a.queuesJoined ||
      b.salesCount - a.salesCount,
  );
  const hoursRanked = [...byHour.values()].sort(
    (a, b) =>
      b.queuesJoined + b.salesCount - (a.queuesJoined + a.salesCount) ||
      b.salesAmount - a.salesAmount,
  );

  return {
    period: range.label,
    currency: "GHS",
    calculationNote:
      "Ranks days and hours (GMT/UTC+0) by recorded sale amounts, sale transactions, and customer queue arrivals/served counts.",
    totalActiveDays: byDate.size,
    busiestDayBySales:
      datesByActivity.length > 0 && datesByActivity[0].salesAmount > 0
        ? datesByActivity[0]
        : null,
    busiestDayByQueueTraffic:
      datesByTraffic.length > 0 && datesByTraffic[0].queuesJoined > 0
        ? datesByTraffic[0]
        : null,
    topDates: datesByActivity.slice(0, 7),
    weekdayBreakdown: weekdaysRanked,
    peakHours: hoursRanked.slice(0, 5),
  };
}

export function analyzeServicePerformance(
  services: Pick<
    ServicesRow,
    "id" | "service_name" | "category" | "description" | "price" | "created_at"
  >[],
  serviceSubs: Pick<ServiceSubRow, "id" | "service_id" | "name" | "price">[],
  queues: QueueRowForAi[],
  ledgerRows: LedgerRowForAi[],
  range: DateRange,
) {
  const subsByService = new Map<string, number>();
  for (const sub of serviceSubs) {
    subsByService.set(sub.service_id, (subsByService.get(sub.service_id) ?? 0) + 1);
  }

  const salesInRange = ledgerRows.filter(
    (row) => row.type === "sale" && isTimestampInRange(row.created_at, range),
  );
  const queuesInRange = queues.filter((q) =>
    isTimestampInRange(q.created_at, range),
  );

  const items = services.map((service) => {
    const svcQueues = queuesInRange.filter((q) => q.service_id === service.id);
    const joined = svcQueues.length;
    const served = svcQueues.filter((q) => q.served).length;
    const cancelled = svcQueues.filter((q) => q.cancelled).length;
    const active = svcQueues.filter((q) => !q.served && !q.cancelled).length;
    const completionRate =
      joined > 0 ? roundMoney((served / joined) * 100) : null;
    const cancellationRate =
      joined > 0 ? roundMoney((cancelled / joined) * 100) : null;

    const unitPrice =
      service.price !== null && Number.isFinite(Number(service.price)) && Number(service.price) > 0
        ? roundMoney(Number(service.price))
        : null;
    const estimatedRevenueFromServed =
      unitPrice !== null ? roundMoney(served * unitPrice) : null;

    const normalizedName = service.service_name.trim().toLowerCase();
    let keywordMatchedSalesTotal = 0;
    let keywordMatchedSalesCount = 0;
    if (normalizedName.length >= 3) {
      for (const sale of salesInRange) {
        const desc = (sale.description ?? "").toLowerCase();
        if (desc && desc.includes(normalizedName)) {
          keywordMatchedSalesTotal += Number(sale.amount) || 0;
          keywordMatchedSalesCount += 1;
        }
      }
    }

    return {
      id: service.id,
      name: service.service_name,
      category: service.category,
      listedPrice: unitPrice,
      subServiceCount: subsByService.get(service.id) ?? 0,
      queueDemand: joined,
      servedCount: served,
      cancelledCount: cancelled,
      activeCount: active,
      completionRatePercent: completionRate,
      cancellationRatePercent: cancellationRate,
      estimatedRevenueFromServed,
      keywordMatchedSalesTotal:
        keywordMatchedSalesCount > 0 ? roundMoney(keywordMatchedSalesTotal) : null,
      keywordMatchedSalesCount,
    };
  });

  const rankedByDemand = [...items].sort(
    (a, b) =>
      b.queueDemand - a.queueDemand ||
      b.servedCount - a.servedCount ||
      (b.estimatedRevenueFromServed ?? 0) - (a.estimatedRevenueFromServed ?? 0),
  );
  const rankedByEstimatedRevenue = [...items].sort(
    (a, b) =>
      (b.estimatedRevenueFromServed ?? -1) - (a.estimatedRevenueFromServed ?? -1) ||
      (b.keywordMatchedSalesTotal ?? -1) - (a.keywordMatchedSalesTotal ?? -1) ||
      b.servedCount - a.servedCount,
  );

  return {
    period: range.label,
    currency: "GHS",
    totalServices: services.length,
    totalSalesInPeriod: roundMoney(
      salesInRange.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    ),
    dataLimitationNote:
      "Important: BuzAid sales ledger records are not directly linked to services. Estimated revenue uses (served queue count × listed service price), and keyword-matched sales only check if a sale description mentions the service name. Both are estimates — not exact accounting attribution.",
    mostDemandedService:
      rankedByDemand.length > 0 && rankedByDemand[0].queueDemand > 0
        ? rankedByDemand[0].name
        : null,
    highestEstimatedRevenueService:
      rankedByEstimatedRevenue.length > 0 &&
      (rankedByEstimatedRevenue[0].estimatedRevenueFromServed ?? 0) > 0
        ? rankedByEstimatedRevenue[0].name
        : null,
    services: rankedByDemand.slice(0, 20),
    servicesTruncated: rankedByDemand.length > 20,
  };
}

export function analyzeBusinessInsights(
  ledgerRows: LedgerRowForAi[],
  debts: DebtRowForAi[],
  payments: Pick<DebtPaymentsRow, "id" | "debt_id" | "amount" | "payment_method" | "note" | "created_at">[],
  queues: QueueRowForAi[],
  services: Pick<
    ServicesRow,
    "id" | "service_name" | "category" | "description" | "price" | "created_at"
  >[],
  range: DateRange,
  previousRange: DateRange,
  now = new Date(),
) {
  const financeComparison = compareLedgerPeriods(ledgerRows, range, previousRange);
  const currentQueues = summarizeQueues(queues, services, range, {
    includeWaitingList: false,
  });
  const previousQueues = summarizeQueues(queues, services, previousRange, {
    includeWaitingList: false,
  });
  const debtSummary = summarizeDebts(debts, payments, {
    statusFilter: "outstanding",
    limit: 5,
    now,
  });
  const busiest = analyzeBusiestPeriods(ledgerRows, queues, range);
  const servicePerf = analyzeServicePerformance(
    services,
    [],
    queues,
    ledgerRows,
    range,
  );

  const servedDelta =
    currentQueues.periodActivity.servedCount -
    previousQueues.periodActivity.servedCount;
  const joinedDelta =
    currentQueues.periodActivity.joinedCount -
    previousQueues.periodActivity.joinedCount;
  const cancellationRate =
    currentQueues.periodActivity.joinedCount > 0
      ? roundMoney(
          (currentQueues.periodActivity.cancelledCount /
            currentQueues.periodActivity.joinedCount) *
            100,
        )
      : null;

  const debtToRevenueRatioPercent =
    financeComparison.current.revenue > 0
      ? roundMoney(
          (debtSummary.summary.totalOutstandingBalance /
            financeComparison.current.revenue) *
            100,
        )
      : null;
  const debtCollectionRatePercent =
    debtSummary.summary.totalOriginalAmount > 0
      ? roundMoney(
          (debtSummary.summary.totalPaidOnDebts /
            debtSummary.summary.totalOriginalAmount) *
            100,
        )
      : null;

  const observedFacts: string[] = [];
  const attentionAreas: string[] = [];

  if (financeComparison.comparison.salesPercentChange !== null) {
    const dir = financeComparison.comparison.salesDelta >= 0 ? "up" : "down";
    observedFacts.push(
      `Sales are ${dir} ${Math.abs(financeComparison.comparison.salesPercentChange)}% (${formatGhs(Math.abs(financeComparison.comparison.salesDelta))}) compared to the previous period.`,
    );
  }
  if (busiest.busiestDayBySales) {
    observedFacts.push(
      `Highest sales day was ${busiest.busiestDayBySales.weekday} (${busiest.busiestDayBySales.date}) with ${formatGhs(busiest.busiestDayBySales.salesAmount)} across ${busiest.busiestDayBySales.salesCount} sale(s).`,
    );
  }
  if (servicePerf.mostDemandedService) {
    observedFacts.push(
      `Most requested service in queues was ${servicePerf.mostDemandedService}.`,
    );
  }
  if (servedDelta !== 0) {
    observedFacts.push(
      `Customers served changed by ${servedDelta > 0 ? `+${servedDelta}` : servedDelta} vs previous period.`,
    );
  }

  if (debtSummary.summary.overdueCount > 0) {
    attentionAreas.push(
      `${debtSummary.summary.overdueCount} customer debt record(s) are past their due date.`,
    );
  }
  if (
    debtToRevenueRatioPercent !== null &&
    debtToRevenueRatioPercent >= 40
  ) {
    attentionAreas.push(
      `Outstanding debts (${formatGhs(debtSummary.summary.totalOutstandingBalance)}) represent ${debtToRevenueRatioPercent}% of recorded revenue for this period.`,
    );
  }
  if (
    financeComparison.current.totalExpenses >
      financeComparison.current.revenue &&
    financeComparison.current.totalExpenses > 0
  ) {
    attentionAreas.push(
      `Recorded expenses (${formatGhs(financeComparison.current.totalExpenses)}) exceeded revenue (${formatGhs(financeComparison.current.revenue)}) in this period.`,
    );
  }
  if (cancellationRate !== null && cancellationRate >= 25) {
    attentionAreas.push(
      `Queue cancellation rate is ${cancellationRate}% (${currentQueues.periodActivity.cancelledCount} of ${currentQueues.periodActivity.joinedCount} joined).`,
    );
  }

  return {
    period: range.label,
    comparisonPeriod: previousRange.label,
    currency: "GHS",
    finance: financeComparison,
    queues: {
      live: currentQueues.liveQueue,
      currentPeriod: currentQueues.periodActivity,
      previousPeriod: previousQueues.periodActivity,
      joinedDelta,
      servedDelta,
      cancellationRatePercent: cancellationRate,
    },
    debts: {
      ...debtSummary.summary,
      debtToRevenueRatioPercent,
      debtCollectionRatePercent,
      topDebtors: debtSummary.records.slice(0, 5),
    },
    busiestDayBySales: busiest.busiestDayBySales,
    busiestDayByQueueTraffic: busiest.busiestDayByQueueTraffic,
    topServices: servicePerf.services.slice(0, 5),
    observedFacts,
    attentionAreas,
    calculationNotes: [
      "Revenue = sales + other income.",
      "Net cash = sales + other income − recorded expenses (does not include unrecorded unit/stock costs).",
      "Exact per-service sales are unavailable because sales records are not directly linked to services; service revenue values are estimates from served queues × listed prices.",
    ],
  };
}

export function groupLedgerByDimension(
  ledgerRows: LedgerRowForAi[],
  range: DateRange,
  groupBy: "day" | "weekday" | "hour" | "type" | "service_mode",
  options?: { entryType?: string | null; searchText?: string | null; limit?: number },
) {
  const limit = Math.min(Math.max(options?.limit ?? 15, 1), 31);
  const search = options?.searchText?.trim().toLowerCase() ?? "";

  const filtered = ledgerRows.filter((row) => {
    if (!isTimestampInRange(row.created_at, range)) return false;
    if (options?.entryType && row.type !== options.entryType) return false;
    if (search && !(row.description ?? "").toLowerCase().includes(search)) return false;
    return true;
  });

  const groups = new Map<string, { group: string; count: number; totalAmount: number; averageAmount: number }>();

  for (const row of filtered) {
    const amount = Number(row.amount);
    if (!Number.isFinite(amount)) continue;

    let key = "Unspecified";
    if (groupBy === "day") key = getAccraDateKey(row.created_at) ?? "Unknown";
    else if (groupBy === "weekday") key = getWeekdayName(row.created_at) ?? "Unknown";
    else if (groupBy === "hour") key = getHourLabel(row.created_at) ?? "Unknown";
    else if (groupBy === "type") key = row.type;
    else if (groupBy === "service_mode") key = row.service_mode?.trim() || "Unspecified";

    const current = groups.get(key) ?? {
      group: key,
      count: 0,
      totalAmount: 0,
      averageAmount: 0,
    };
    current.count += 1;
    current.totalAmount = roundMoney(current.totalAmount + amount);
    current.averageAmount = roundMoney(current.totalAmount / current.count);
    groups.set(key, current);
  }

  const rows = [...groups.values()].sort((a, b) =>
    groupBy === "day"
      ? b.group.localeCompare(a.group)
      : b.totalAmount - a.totalAmount,
  );

  return {
    period: range.label,
    currency: "GHS",
    groupBy,
    filters: {
      entryType: options?.entryType ?? "all",
      searchText: options?.searchText ?? null,
    },
    matchingRecords: filtered.length,
    grandTotal: roundMoney(
      filtered.reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    ),
    groups: rows.slice(0, limit),
    groupsTruncated: rows.length > limit,
  };
}

export function groupQueuesByDimension(
  queues: QueueRowForAi[],
  services: Pick<ServicesRow, "id" | "service_name">[],
  range: DateRange,
  groupBy: "day" | "weekday" | "hour" | "service" | "status" | "mode",
  options?: { limit?: number },
) {
  const limit = Math.min(Math.max(options?.limit ?? 15, 1), 31);
  const serviceById = new Map(services.map((s) => [s.id, s.service_name]));
  const filtered = queues.filter((q) => isTimestampInRange(q.created_at, range));

  const groups = new Map<
    string,
    { group: string; joined: number; served: number; cancelled: number; active: number }
  >();

  for (const q of filtered) {
    let key = "Unspecified";
    if (groupBy === "day") key = getAccraDateKey(q.created_at) ?? "Unknown";
    else if (groupBy === "weekday") key = getWeekdayName(q.created_at) ?? "Unknown";
    else if (groupBy === "hour") key = getHourLabel(q.created_at) ?? "Unknown";
    else if (groupBy === "service") key = serviceById.get(q.service_id) ?? "Unknown service";
    else if (groupBy === "mode") key = q.userMode;
    else if (groupBy === "status") {
      key = q.served
        ? "served"
        : q.cancelled
          ? "cancelled"
          : q.called_at
            ? "called"
            : "waiting";
    }

    const current = groups.get(key) ?? {
      group: key,
      joined: 0,
      served: 0,
      cancelled: 0,
      active: 0,
    };
    current.joined += 1;
    if (q.served) current.served += 1;
    else if (q.cancelled) current.cancelled += 1;
    else current.active += 1;
    groups.set(key, current);
  }

  const rows = [...groups.values()].sort((a, b) =>
    groupBy === "day" ? b.group.localeCompare(a.group) : b.joined - a.joined,
  );

  return {
    period: range.label,
    groupBy,
    totalQueuesInPeriod: filtered.length,
    groups: rows.slice(0, limit),
    groupsTruncated: rows.length > limit,
  };
}

export function groupDebtsByDimension(
  debts: DebtRowForAi[],
  payments: Pick<DebtPaymentsRow, "id" | "debt_id" | "amount" | "payment_method" | "note" | "created_at">[],
  groupBy: "status" | "payment_method" | "overdue",
  now = new Date(),
) {
  const todayKey = getAccraDateKey(now) ?? "1970-01-01";

  if (groupBy === "payment_method") {
    const byMethod = new Map<string, { group: string; count: number; totalCollected: number }>();
    for (const p of payments) {
      const method = p.payment_method?.trim() || "Unspecified";
      const entry = byMethod.get(method) ?? {
        group: method,
        count: 0,
        totalCollected: 0,
      };
      entry.count += 1;
      entry.totalCollected = roundMoney(entry.totalCollected + (Number(p.amount) || 0));
      byMethod.set(method, entry);
    }
    return {
      currency: "GHS",
      groupBy,
      note: "Payment method breakdown applies to recorded debt repayments only (regular sales do not store payment method).",
      groups: [...byMethod.values()].sort((a, b) => b.totalCollected - a.totalCollected),
    };
  }

  const groups = new Map<string, { group: string; count: number; originalTotal: number; paidTotal: number; outstandingTotal: number }>();
  for (const debt of debts) {
    const balance = computeDebtBalance(debt);
    const isOverdue = Boolean(balance > 0 && debt.due_date && debt.due_date.slice(0, 10) < todayKey);
    const key =
      groupBy === "overdue"
        ? balance <= 0
          ? "paid"
          : isOverdue
            ? "overdue"
            : debt.due_date
              ? "upcoming_due"
              : "no_due_date"
        : debt.status;

    const entry = groups.get(key) ?? {
      group: key,
      count: 0,
      originalTotal: 0,
      paidTotal: 0,
      outstandingTotal: 0,
    };
    entry.count += 1;
    entry.originalTotal = roundMoney(entry.originalTotal + (Number(debt.amount) || 0));
    entry.paidTotal = roundMoney(entry.paidTotal + (Number(debt.amount_paid) || 0));
    entry.outstandingTotal = roundMoney(entry.outstandingTotal + balance);
    groups.set(key, entry);
  }

  return {
    currency: "GHS",
    groupBy,
    groups: [...groups.values()].sort((a, b) => b.outstandingTotal - a.outstandingTotal),
  };
}

