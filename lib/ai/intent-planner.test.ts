import assert from "node:assert/strict";
import test from "node:test";
import { planBusinessQuery } from "./intent-planner";

const FIXED_NOW = new Date("2026-12-30T11:00:00.000Z");

test("planBusinessQuery plans all 7 exact manager questions with minimal tools and single-pass streaming", () => {
  // 1. "What are my sales today?"
  const q1 = planBusinessQuery("What are my sales today?", { now: FIXED_NOW });
  assert.equal(q1.intent, "sales_summary");
  assert.equal(q1.period, "today");
  assert.equal(q1.singlePassPrefetch, true);
  assert.equal(q1.thinkingLevel, "minimal");
  assert.equal(q1.responseFormat, "sentence");
  assert.deepEqual(q1.plannedTools, [
    {
      name: "get_sales_summary",
      arguments: {
        period: "today",
        include_records: false,
        include_comparison: false,
      },
    },
  ]);

  // 2. "How many customers joined today?"
  const q2 = planBusinessQuery("How many customers joined today?", { now: FIXED_NOW });
  assert.equal(q2.intent, "queue_activity");
  assert.equal(q2.period, "today");
  assert.equal(q2.singlePassPrefetch, true);
  assert.equal(q2.thinkingLevel, "minimal");
  assert.deepEqual(q2.plannedTools, [
    {
      name: "get_queue_activity",
      arguments: {
        period: "today",
        include_waiting_list: false,
        include_comparison: false,
      },
    },
  ]);

  // 3. "Show my sales this week."
  const q3 = planBusinessQuery("Show my sales this week.", { now: FIXED_NOW });
  assert.equal(q3.intent, "sales_summary");
  assert.equal(q3.period, "this_week");
  assert.equal(q3.singlePassPrefetch, true);
  assert.equal(q3.plannedTools[0].name, "get_sales_summary");
  assert.equal(q3.plannedTools[0].arguments.period, "this_week");
  assert.equal(q3.plannedTools[0].arguments.include_comparison, false);

  // 4. "Compare today's sales with yesterday."
  const q4 = planBusinessQuery("Compare today's sales with yesterday.", { now: FIXED_NOW });
  assert.equal(q4.intent, "sales_comparison");
  assert.equal(q4.period, "today");
  assert.equal(q4.comparisonPeriod, "yesterday");
  assert.equal(q4.responseFormat, "table");
  assert.equal(q4.singlePassPrefetch, true);
  assert.deepEqual(q4.plannedTools, [
    {
      name: "compare_sales_periods",
      arguments: {
        current_period: "today",
        comparison_period: "yesterday",
      },
    },
  ]);

  // 5. "Who owes my business money?"
  const q5 = planBusinessQuery("Who owes my business money?", { now: FIXED_NOW });
  assert.equal(q5.intent, "outstanding_debts");
  assert.equal(q5.responseFormat, "table");
  assert.equal(q5.singlePassPrefetch, true);
  assert.deepEqual(q5.plannedTools, [
    {
      name: "get_outstanding_debts",
      arguments: { status_filter: "outstanding", limit: 20 },
    },
  ]);

  // 6. "What services do I offer?"
  const q6 = planBusinessQuery("What services do I offer?", { now: FIXED_NOW });
  assert.equal(q6.intent, "services_list");
  assert.equal(q6.responseFormat, "list");
  assert.equal(q6.singlePassPrefetch, true);
  assert.deepEqual(q6.plannedTools, [
    {
      name: "get_services_and_popularity",
      arguments: { include_sub_services: true },
    },
  ]);

  // 7. "Give me a business report."
  const q7 = planBusinessQuery("Give me a business report.", { now: FIXED_NOW });
  assert.equal(q7.intent, "business_report");
  assert.equal(q7.period, "this_week");
  assert.equal(q7.responseFormat, "report");
  assert.equal(q7.singlePassPrefetch, true);
  assert.equal(q7.plannedTools[0].name, "get_business_overview");
});

test("planBusinessQuery skips DB for greetings and keeps write/inbox/customer/gap queries on full tool loop", () => {
  const greet = planBusinessQuery("Good morning!", { now: FIXED_NOW });
  assert.equal(greet.requiresDatabase, false);
  assert.equal(greet.singlePassPrefetch, false);
  assert.equal(greet.plannedTools.length, 0);

  const writeSale = planBusinessQuery("Record a sale of 150 GHS for haircut", { now: FIXED_NOW });
  assert.equal(writeSale.intent, "complex_or_tool_loop");
  assert.equal(writeSale.singlePassPrefetch, false);

  const inbox = planBusinessQuery("Do I have any unread customer messages?", { now: FIXED_NOW });
  assert.equal(inbox.intent, "complex_or_tool_loop");
  assert.equal(inbox.singlePassPrefetch, false);

  const phoneLookup = planBusinessQuery("Where is 0552223333 in the queue?", { now: FIXED_NOW });
  assert.equal(phoneLookup.intent, "complex_or_tool_loop");
  assert.equal(phoneLookup.singlePassPrefetch, false);

  const inventory = planBusinessQuery("How much stock do I have left?", { now: FIXED_NOW });
  assert.equal(inventory.intent, "complex_or_tool_loop");
  assert.equal(inventory.singlePassPrefetch, false);

  const compound = planBusinessQuery("What are my sales today and who owes me?", { now: FIXED_NOW });
  assert.equal(compound.intent, "multi_source_report");
  assert.equal(compound.singlePassPrefetch, true);
  assert.deepEqual(
    compound.plannedTools.map((t) => t.name),
    ["get_sales_summary", "get_outstanding_debts"],
  );

  const triple = planBusinessQuery("Show my sales, debts and queue activity this week", { now: FIXED_NOW });
  assert.equal(triple.intent, "multi_source_report");
  assert.equal(triple.singlePassPrefetch, true);
  assert.deepEqual(
    triple.plannedTools.map((t) => t.name),
    ["get_sales_summary", "get_outstanding_debts", "get_queue_activity"],
  );
});

test("planBusinessQuery supports custom ISO date ranges and explicit report periods", () => {
  const custom = planBusinessQuery("Show sales from 2026-12-01 to 2026-12-15", {
    now: FIXED_NOW,
  });
  assert.equal(custom.intent, "sales_summary");
  assert.equal(custom.singlePassPrefetch, true);
  assert.equal(custom.plannedTools[0].arguments.start_date, "2026-12-01");
  assert.equal(custom.plannedTools[0].arguments.end_date, "2026-12-15");

  const monthlyReport = planBusinessQuery("Give me my monthly report", {
    now: FIXED_NOW,
  });
  assert.equal(monthlyReport.intent, "business_report");
  assert.equal(monthlyReport.period, "this_month");
  assert.equal(monthlyReport.plannedTools[0].arguments.period, "this_month");
});

test("planBusinessQuery single-pass routes analytics patterns and debt breakdowns", () => {
  const busiest = planBusinessQuery("What are my busiest days and peak hours?", {
    now: FIXED_NOW,
  });
  assert.equal(busiest.intent, "busiest_periods");
  assert.equal(busiest.singlePassPrefetch, true);
  assert.equal(busiest.plannedTools[0].name, "run_business_analytics");
  assert.equal(busiest.plannedTools[0].arguments.analysis_type, "busiest_periods");

  const topService = planBusinessQuery("Which service makes the most money this month?", {
    now: FIXED_NOW,
  });
  assert.equal(topService.intent, "service_performance");
  assert.equal(topService.singlePassPrefetch, true);
  assert.equal(topService.plannedTools[0].arguments.analysis_type, "service_performance");
  assert.equal(topService.plannedTools[0].arguments.period, "this_month");

  const insights = planBusinessQuery("What should I focus on in my business?", {
    now: FIXED_NOW,
  });
  assert.equal(insights.intent, "business_insights");
  assert.equal(insights.singlePassPrefetch, true);
  assert.equal(insights.plannedTools[0].arguments.analysis_type, "business_insights");

  const overdue = planBusinessQuery("Show me an overdue debt breakdown", {
    now: FIXED_NOW,
  });
  assert.equal(overdue.intent, "debt_breakdown");
  assert.equal(overdue.singlePassPrefetch, true);
  assert.equal(overdue.plannedTools[0].arguments.analysis_type, "group_debts");
  assert.equal(overdue.plannedTools[0].arguments.group_by, "overdue");

  const payMethod = planBusinessQuery("Show debt repayments by payment method", {
    now: FIXED_NOW,
  });
  assert.equal(payMethod.intent, "debt_breakdown");
  assert.equal(payMethod.singlePassPrefetch, true);
  assert.equal(payMethod.plannedTools[0].arguments.analysis_type, "group_debts");
  assert.equal(payMethod.plannedTools[0].arguments.group_by, "payment_method");
});

test("planBusinessQuery routes engagement, app_help, profile updates, and customer search accurately", () => {
  const saved = planBusinessQuery("How many customers saved my business?", {
    now: FIXED_NOW,
  });
  assert.equal(saved.intent, "business_engagement");
  assert.equal(saved.singlePassPrefetch, true);
  assert.equal(saved.plannedTools[0].name, "get_business_engagement");

  const reports = planBusinessQuery("Are there any pending reports against my business?", {
    now: FIXED_NOW,
  });
  assert.equal(reports.intent, "business_engagement");
  assert.equal(reports.plannedTools[0].name, "get_business_engagement");

  const codes = planBusinessQuery("How many queue codes do I have?", {
    now: FIXED_NOW,
  });
  assert.equal(codes.intent, "business_engagement");
  assert.equal(codes.plannedTools[0].name, "get_business_engagement");

  const helpDebt = planBusinessQuery("How do I create a debt record?", {
    now: FIXED_NOW,
  });
  assert.equal(helpDebt.intent, "app_help");
  assert.equal(helpDebt.requiresDatabase, false);
  assert.equal(helpDebt.singlePassPrefetch, false);

  const helpQr = planBusinessQuery("Where can I share my QR code?", {
    now: FIXED_NOW,
  });
  assert.equal(helpQr.intent, "app_help");
  assert.equal(helpQr.requiresDatabase, false);

  const helpQueue = planBusinessQuery("How does the queue approval work?", {
    now: FIXED_NOW,
  });
  assert.equal(helpQueue.intent, "app_help");
  assert.equal(helpQueue.requiresDatabase, false);

  // Must NOT hijack real business performance or update commands
  const perf = planBusinessQuery("How is my business performing this month?", {
    now: FIXED_NOW,
  });
  assert.equal(perf.intent, "business_insights");
  assert.equal(perf.requiresDatabase, true);

  const updateDesc = planBusinessQuery(
    "Update my business description to Best salon in town",
    { now: FIXED_NOW },
  );
  assert.equal(updateDesc.intent, "complex_or_tool_loop");
  assert.equal(updateDesc.requiresDatabase, true);

  const searchCust = planBusinessQuery("Find customer Ama", { now: FIXED_NOW });
  assert.equal(searchCust.intent, "complex_or_tool_loop");
  assert.equal(searchCust.requiresDatabase, true);
});

