import assert from "node:assert/strict";
import test from "node:test";
import {
  analyzeBusiestPeriods,
  analyzeBusinessInsights,
  analyzeServicePerformance,
  compareLedgerPeriods,
  computeDebtBalance,
  computeRecentLedgerComparison,
  formatGhs,
  formatWorkingHours,
  groupDebtsByDimension,
  groupLedgerByDimension,
  groupQueuesByDimension,
  resolveComparisonRange,
  resolveDateRange,
  summarizeDebts,
  summarizeLedger,
  summarizeQueues,
  summarizeServices,
} from "./analytics";

const FIXED_NOW = new Date("2026-12-29T12:00:00.000Z"); // Tuesday

test("resolveDateRange handles today, yesterday, this_week, last_week, this_month, last_month in GMT", () => {
  const today = resolveDateRange({ period: "today", now: FIXED_NOW });
  assert.equal(today.startDateKey, "2026-12-29");
  assert.equal(today.endDateKey, "2026-12-29");

  const yesterday = resolveDateRange({ period: "yesterday", now: FIXED_NOW });
  assert.equal(yesterday.startDateKey, "2026-12-28");
  assert.equal(yesterday.endDateKey, "2026-12-28");

  const thisWeek = resolveDateRange({ period: "this_week", now: FIXED_NOW });
  assert.equal(thisWeek.startDateKey, "2026-12-28"); // Monday
  assert.equal(thisWeek.endDateKey, "2026-12-29");

  const lastWeek = resolveDateRange({ period: "last_week", now: FIXED_NOW });
  assert.equal(lastWeek.startDateKey, "2026-12-21");
  assert.equal(lastWeek.endDateKey, "2026-12-27");

  const thisMonth = resolveDateRange({ period: "this_month", now: FIXED_NOW });
  assert.equal(thisMonth.startDateKey, "2026-12-01");
  assert.equal(thisMonth.endDateKey, "2026-12-29");

  const lastMonth = resolveDateRange({ period: "last_month", now: FIXED_NOW });
  assert.equal(lastMonth.startDateKey, "2026-11-01");
  assert.equal(lastMonth.endDateKey, "2026-11-30");
});

test("summarizeLedger and compareLedgerPeriods calculate exact GHS totals", () => {
  const rows = [
    {
      id: "1",
      type: "sale" as const,
      amount: 150,
      description: "Haircut",
      service_mode: "in_person",
      created_at: "2026-12-29T10:00:00.000Z",
    },
    {
      id: "2",
      type: "sale" as const,
      amount: 250.5,
      description: "Braids",
      service_mode: "in_person",
      created_at: "2026-12-28T15:00:00.000Z",
    },
    {
      id: "3",
      type: "income" as const,
      amount: 50,
      description: "Debt repayment",
      service_mode: null,
      created_at: "2026-12-29T11:00:00.000Z",
    },
    {
      id: "4",
      type: "expense" as const,
      amount: 100,
      description: "Supplies",
      service_mode: null,
      created_at: "2026-12-29T09:00:00.000Z",
    },
    {
      id: "5",
      type: "sale" as const,
      amount: 200,
      description: "Old sale",
      service_mode: null,
      created_at: "2026-11-15T10:00:00.000Z",
    },
  ];

  const decRange = resolveDateRange({ period: "this_month", now: FIXED_NOW });
  const novRange = resolveDateRange({ period: "last_month", now: FIXED_NOW });

  const dec = summarizeLedger(rows, decRange, { includeRecords: true });
  assert.equal(dec.totalSales, 400.5);
  assert.equal(dec.salesCount, 2);
  assert.equal(dec.averageSale, 200.25);
  assert.equal(dec.totalIncome, 50);
  assert.equal(dec.totalExpenses, 100);
  assert.equal(dec.revenue, 450.5);
  assert.equal(dec.netCash, 350.5);
  assert.equal(dec.records?.length, 4);

  const cmp = compareLedgerPeriods(rows, decRange, novRange);
  assert.equal(cmp.comparison.salesDelta, 200.5);
  assert.equal(cmp.comparison.salesPercentChange, 100.25);
  assert.equal(formatGhs(cmp.current.totalSales), "GH₵400.50");
});

test("summarizeDebts computes remaining balances, overdue flag, and excludes private image paths", () => {
  assert.equal(computeDebtBalance({ amount: 500, amount_paid: 150, balance: null }), 350);
  assert.equal(computeDebtBalance({ amount: 500, amount_paid: 500, balance: 0 }), 0);

  const result = summarizeDebts(
    [
      {
        id: "d1",
        full_name: "Ama Osei",
        phone_number: "0240000000",
        amount: 600,
        amount_paid: 200,
        balance: 400,
        description: "Service credit",
        due_date: "2026-12-01",
        status: "partially_paid",
        created_at: "2026-11-20T10:00:00.000Z",
        paid_at: null,
      },
      {
        id: "d2",
        full_name: "Kofi Mensah",
        phone_number: null,
        amount: 300,
        amount_paid: 300,
        balance: 0,
        description: "Cleared",
        due_date: null,
        status: "paid",
        created_at: "2026-11-10T10:00:00.000Z",
        paid_at: "2026-12-10T10:00:00.000Z",
      },
    ],
    [
      {
        id: "p1",
        debt_id: "d1",
        amount: 200,
        payment_method: "Mobile Money",
        note: null,
        created_at: "2026-12-05T10:00:00.000Z",
      },
    ],
    { statusFilter: "outstanding", now: FIXED_NOW },
  );

  assert.equal(result.summary.totalOutstandingBalance, 400);
  assert.equal(result.summary.outstandingRecords, 1);
  assert.equal(result.summary.overdueCount, 1);
  assert.equal(result.summary.totalPaymentsCollected, 200);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].fullName, "Ama Osei");
  assert.equal(result.records[0].isOverdue, true);
});

test("summarizeQueues and summarizeServices rank popular services accurately", () => {
  const services = [
    { id: "s1", service_name: "Haircut", category: "Hair", description: null, price: 40, created_at: null },
    { id: "s2", service_name: "Braids", category: "Hair", description: null, price: 180, created_at: null },
  ];
  const queues = [
    {
      id: "q1",
      name: "Kojo",
      phone_number: null,
      service_id: "s1",
      served: false,
      served_at: null,
      created_at: "2026-12-29T09:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: "2026-12-29T09:10:00.000Z",
      userMode: "phone" as const,
    },
    {
      id: "q2",
      name: "Esi",
      phone_number: null,
      service_id: "s1",
      served: true,
      served_at: "2026-12-29T08:30:00.000Z",
      created_at: "2026-12-29T08:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phone" as const,
    },
    {
      id: "q3",
      name: "Yaw",
      phone_number: null,
      service_id: "s2",
      served: false,
      served_at: null,
      created_at: "2026-12-29T10:00:00.000Z",
      cancelled: true,
      cancelled_at: "2026-12-29T10:15:00.000Z",
      called_at: null,
      userMode: "phoneless" as const,
    },
  ];

  const today = resolveDateRange({ period: "today", now: FIXED_NOW });
  const qSummary = summarizeQueues(queues, services, today, { includeWaitingList: true });
  assert.equal(qSummary.liveQueue.totalActive, 1);
  assert.equal(qSummary.liveQueue.calledCount, 1);
  assert.equal(qSummary.periodActivity.joinedCount, 3);
  assert.equal(qSummary.periodActivity.servedCount, 1);
  assert.equal(qSummary.periodActivity.cancelledCount, 1);
  assert.equal(qSummary.activeCustomers?.[0].name, "Kojo");

  const sSummary = summarizeServices(services, [], queues, false);
  assert.equal(sSummary.mostPopularService, "Haircut");
  assert.equal(sSummary.services[0].queueDemand, 2);
});

test("formatWorkingHours parses ProjectWorkingHours cleanly", () => {
  const formatted = formatWorkingHours({
    monday: { is_open: true, open: "08:00", close: "18:00" },
    sunday: { is_open: false, open: "08:00", close: "18:00" },
  });
  assert.deepEqual(formatted, {
    monday: "08:00 - 18:00",
    sunday: "Closed",
  });
});

test("analyzeBusiestPeriods, analyzeServicePerformance, and analyzeBusinessInsights combine cross-table data", () => {
  const services = [
    { id: "s1", service_name: "Haircut", category: "Hair", description: null, price: 50, created_at: null },
    { id: "s2", service_name: "Braids", category: "Hair", description: null, price: 200, created_at: null },
  ];
  const ledger = [
    { id: "l1", type: "sale" as const, amount: 150, description: "Haircut fade", service_mode: "in_person", created_at: "2026-12-28T10:00:00.000Z" },
    { id: "l2", type: "sale" as const, amount: 400, description: "Braids style", service_mode: "in_person", created_at: "2026-12-26T14:00:00.000Z" },
    { id: "l3", type: "expense" as const, amount: 120, description: "Hair cream", service_mode: null, created_at: "2026-12-26T09:00:00.000Z" },
    { id: "l4", type: "sale" as const, amount: 250, description: "November sale", service_mode: null, created_at: "2026-11-20T10:00:00.000Z" },
  ];
  const queues = [
    {
      id: "q1",
      name: "Ama",
      phone_number: null,
      service_id: "s2",
      served: true,
      served_at: "2026-12-26T14:30:00.000Z",
      created_at: "2026-12-26T14:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phone" as const,
    },
    {
      id: "q2",
      name: "Yaw",
      phone_number: null,
      service_id: "s1",
      served: true,
      served_at: "2026-12-28T10:30:00.000Z",
      created_at: "2026-12-28T10:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phoneless" as const,
    },
    {
      id: "q3",
      name: "Esi",
      phone_number: null,
      service_id: "s1",
      served: false,
      served_at: null,
      created_at: "2026-12-28T11:00:00.000Z",
      cancelled: true,
      cancelled_at: "2026-12-28T11:20:00.000Z",
      called_at: null,
      userMode: "phone" as const,
    },
  ];
  const debts = [
    {
      id: "d1",
      full_name: "Kojo",
      phone_number: null,
      amount: 500,
      amount_paid: 100,
      balance: 400,
      description: null,
      due_date: "2026-12-10",
      status: "partially_paid" as const,
      created_at: "2026-12-01T10:00:00.000Z",
      paid_at: null,
    },
  ];
  const payments = [
    {
      id: "p1",
      debt_id: "d1",
      amount: 100,
      payment_method: "Mobile Money",
      note: null,
      created_at: "2026-12-05T10:00:00.000Z",
    },
  ];

  const decRange = resolveDateRange({ period: "this_month", now: FIXED_NOW });
  const prevRange = resolveComparisonRange(decRange, FIXED_NOW);
  assert.equal(prevRange.period, "last_month");

  const busiest = analyzeBusiestPeriods(ledger, queues, decRange);
  assert.equal(busiest.busiestDayBySales?.date, "2026-12-26");
  assert.equal(busiest.busiestDayByQueueTraffic?.date, "2026-12-28");

  const svcPerf = analyzeServicePerformance(services, [], queues, ledger, decRange);
  assert.equal(svcPerf.mostDemandedService, "Haircut");
  assert.equal(svcPerf.highestEstimatedRevenueService, "Braids");
  assert.equal(svcPerf.services.find((s) => s.id === "s2")?.keywordMatchedSalesTotal, 400);
  assert.ok(svcPerf.dataLimitationNote.includes("estimates"));

  const insights = analyzeBusinessInsights(ledger, debts, payments, queues, services, decRange, prevRange, FIXED_NOW);
  assert.equal(insights.finance.comparison.salesDelta, 300);
  assert.equal(insights.debts.overdueCount, 1);
  assert.ok(insights.observedFacts.length >= 2);
  assert.ok(insights.attentionAreas.some((item) => item.includes("past their due date")));
});

test("groupLedgerByDimension, groupQueuesByDimension, and groupDebtsByDimension aggregate cleanly", () => {
  const services = [
    { id: "s1", service_name: "Haircut" },
  ];
  const ledger = [
    { id: "1", type: "sale" as const, amount: 100, description: "Haircut A", service_mode: "in_person", created_at: "2026-12-28T09:00:00.000Z" },
    { id: "2", type: "expense" as const, amount: 40, description: "Soap", service_mode: null, created_at: "2026-12-28T10:00:00.000Z" },
    { id: "3", type: "sale" as const, amount: 50, description: "Haircut B", service_mode: "home", created_at: "2026-12-29T09:00:00.000Z" },
  ];
  const queues = [
    { id: "q1", name: "A", phone_number: null, service_id: "s1", served: true, served_at: null, created_at: "2026-12-28T09:00:00.000Z", cancelled: false, cancelled_at: null, called_at: null, userMode: "phone" as const },
    { id: "q2", name: "B", phone_number: null, service_id: "s1", served: false, served_at: null, created_at: "2026-12-29T10:00:00.000Z", cancelled: false, cancelled_at: null, called_at: null, userMode: "phoneless" as const },
  ];
  const debts = [
    { id: "d1", full_name: "A", phone_number: null, amount: 300, amount_paid: 100, balance: 200, description: null, due_date: "2026-12-15", status: "partially_paid" as const, created_at: "2026-12-01T00:00:00.000Z", paid_at: null },
  ];
  const payments = [
    { id: "p1", debt_id: "d1", amount: 100, payment_method: "Cash", note: null, created_at: "2026-12-10T00:00:00.000Z" },
  ];

  const range = resolveDateRange({ period: "this_month", now: FIXED_NOW });
  const byType = groupLedgerByDimension(ledger, range, "type");
  assert.equal(byType.grandTotal, 190);
  assert.equal(byType.groups[0].group, "sale");
  assert.equal(byType.groups[0].totalAmount, 150);

  const byKeyword = groupLedgerByDimension(ledger, range, "day", { entryType: "sale", searchText: "haircut" });
  assert.equal(byKeyword.matchingRecords, 2);

  const qByMode = groupQueuesByDimension(queues, services, range, "mode");
  assert.equal(qByMode.totalQueuesInPeriod, 2);

  const dByMethod = groupDebtsByDimension(debts, payments, "payment_method", FIXED_NOW);
  assert.equal(dByMethod.groups[0].group, "Cash");
  assert.ok("totalCollected" in dByMethod.groups[0]);
  assert.equal(dByMethod.groups[0].totalCollected, 100);

  const dByOverdue = groupDebtsByDimension(debts, payments, "overdue", FIXED_NOW);
  assert.equal(dByOverdue.groups[0].group, "overdue");
});

test("summarizeQueues supports customerName, phoneNumber, and serviceName lookup across active, served, and cancelled rows", () => {
  const services = [
    { id: "s1", service_name: "Haircut", category: "Hair", description: null, price: 40, created_at: null },
    { id: "s2", service_name: "Braids", category: "Hair", description: null, price: 180, created_at: null },
  ];
  const queues = [
    {
      id: "q1",
      name: "Kojo Mensah",
      phone_number: "0241111111",
      service_id: "s1",
      served: false,
      served_at: null,
      created_at: "2026-12-29T08:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: "2026-12-29T08:05:00.000Z",
      userMode: "phone" as const,
    },
    {
      id: "q2",
      name: "Ama Osei",
      phone_number: "0552223333",
      service_id: "s2",
      served: false,
      served_at: null,
      created_at: "2026-12-29T09:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phone" as const,
    },
    {
      id: "q3",
      name: "Ama Boateng",
      phone_number: "0204445555",
      service_id: "s1",
      served: true,
      served_at: "2026-12-20T10:30:00.000Z",
      created_at: "2026-12-20T10:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phoneless" as const,
    },
  ];

  const allTime = resolveDateRange({ period: "all_time", now: FIXED_NOW });

  const byName = summarizeQueues(queues, services, allTime, {
    customerName: "ama",
  });
  assert.equal(byName.customerMatches?.length, 2);
  const activeAma = byName.customerMatches?.find((m) => m.name === "Ama Osei");
  const servedAma = byName.customerMatches?.find((m) => m.name === "Ama Boateng");
  assert.equal(activeAma?.status, "waiting");
  assert.equal(activeAma?.currentPosition, 2);
  assert.equal(servedAma?.status, "served");
  assert.equal(servedAma?.currentPosition, null);

  const byPhone = summarizeQueues(queues, services, allTime, {
    phoneNumber: "055-222-3333",
  });
  assert.equal(byPhone.customerMatches?.length, 1);
  assert.equal(byPhone.customerMatches?.[0].name, "Ama Osei");
  assert.equal(byPhone.customerMatches?.[0].currentPosition, 2);

  const byService = summarizeQueues(queues, services, allTime, {
    serviceName: "braids",
    includeWaitingList: true,
  });
  assert.equal(byService.liveQueue.totalActive, 1);
  assert.equal(byService.liveQueue.overallBusinessActive, 2);
  assert.equal(byService.activeCustomers?.[0].name, "Ama Osei");
  assert.equal(byService.activeCustomers?.[0].position, 2);
});

test("resolveDateRange handles tomorrow, weekends, and years accurately in Africa/Accra GMT", () => {
  // FIXED_NOW is Tuesday 2026-12-29T12:00:00Z
  const tomorrow = resolveDateRange({ period: "tomorrow", now: FIXED_NOW });
  assert.equal(tomorrow.startDateKey, "2026-12-30");
  assert.equal(tomorrow.endDateKey, "2026-12-30");

  const thisWeekend = resolveDateRange({ period: "this_weekend", now: FIXED_NOW });
  assert.equal(thisWeekend.startDateKey, "2027-01-02");
  assert.equal(thisWeekend.endDateKey, "2027-01-03");

  const lastWeekend = resolveDateRange({ period: "last_weekend", now: FIXED_NOW });
  assert.equal(lastWeekend.startDateKey, "2026-12-26");
  assert.equal(lastWeekend.endDateKey, "2026-12-27");

  const thisYear = resolveDateRange({ period: "this_year", now: FIXED_NOW });
  assert.equal(thisYear.startDateKey, "2026-01-01");
  assert.equal(thisYear.endDateKey, "2026-12-29");

  const lastYear = resolveDateRange({ period: "last_year", now: FIXED_NOW });
  assert.equal(lastYear.startDateKey, "2025-01-01");
  assert.equal(lastYear.endDateKey, "2025-12-31");
});

test("computeRecentLedgerComparison and summarizeQueues recentComparison isolate yesterday from today", () => {
  const ledger = [
    { id: "1", type: "sale" as const, amount: 100, description: "Today sale", service_mode: null, created_at: "2026-12-29T00:05:00.000Z" },
    { id: "2", type: "sale" as const, amount: 200, description: "Yesterday late sale", service_mode: null, created_at: "2026-12-28T23:55:00.000Z" },
    { id: "3", type: "sale" as const, amount: 300, description: "Earlier this month", service_mode: null, created_at: "2026-12-10T12:00:00.000Z" },
  ];
  const ledgerCmp = computeRecentLedgerComparison(ledger, FIXED_NOW);
  assert.equal(ledgerCmp.today.totalSales, 100);
  assert.equal(ledgerCmp.yesterday.totalSales, 200);
  assert.equal(ledgerCmp.thisWeek.totalSales, 300);
  assert.equal(ledgerCmp.thisMonth.totalSales, 600);

  const services = [{ id: "s1", service_name: "Haircut" }];
  const queues = [
    {
      id: "q1",
      name: "A",
      phone_number: null,
      service_id: "s1",
      served: true,
      served_at: "2026-12-29T01:00:00.000Z",
      created_at: "2026-12-29T00:10:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phone" as const,
    },
    {
      id: "q2",
      name: "B",
      phone_number: null,
      service_id: "s1",
      served: false,
      served_at: null,
      created_at: "2026-12-28T23:50:00.000Z",
      cancelled: true,
      cancelled_at: "2026-12-28T23:55:00.000Z",
      called_at: null,
      userMode: "phone" as const,
    },
    {
      id: "q3",
      name: "C",
      phone_number: null,
      service_id: "s1",
      served: false,
      served_at: null,
      created_at: "2026-12-15T10:00:00.000Z",
      cancelled: false,
      cancelled_at: null,
      called_at: null,
      userMode: "phoneless" as const,
    },
  ];
  const today = resolveDateRange({ period: "today", now: FIXED_NOW });
  const qFocused = summarizeQueues(queues, services, today, { now: FIXED_NOW });
  assert.equal(qFocused.recentComparison, undefined);
  assert.equal(qFocused.periodActivity.joinedCount, 1);

  const qSummary = summarizeQueues(queues, services, today, {
    includeRecentComparison: true,
    now: FIXED_NOW,
  });
  assert.equal(qSummary.recentComparison?.today.joinedCount, 1);
  assert.equal(qSummary.recentComparison?.today.servedCount, 1);
  assert.equal(qSummary.recentComparison?.yesterday.joinedCount, 1);
  assert.equal(qSummary.recentComparison?.yesterday.cancelledCount, 1);
  assert.equal(qSummary.recentComparison?.thisWeek.joinedCount, 2);
  assert.equal(qSummary.recentComparison?.thisMonth.joinedCount, 3);
});


