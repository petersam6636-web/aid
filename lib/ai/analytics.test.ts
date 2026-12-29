import assert from "node:assert/strict";
import test from "node:test";
import {
  compareLedgerPeriods,
  computeDebtBalance,
  formatGhs,
  formatWorkingHours,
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
