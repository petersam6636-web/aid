
import type {
  BusinessLedgerRow,
  BusinessDebtsRow,
} from "@/types";

export type FinanceLedgerType =
  | "sale"
  | "expense"
  | "income"
  | "debt"
  | "capital";

export function getFinancePreviewLedger(): BusinessLedgerRow[] {
  const dayRecords: Array<{
    daysAgo: number;
    type: BusinessLedgerRow["type"];
    amount: number;
    description: string;
  }> = [
    { daysAgo: 0, type: "sale", amount: 720, description: "Walk-in sales" },
    { daysAgo: 0, type: "income", amount: 95, description: "Product sales" },
    { daysAgo: 0, type: "expense", amount: 230, description: "Daily supplies" },
    { daysAgo: 1, type: "sale", amount: 460, description: "Service sales" },
    { daysAgo: 1, type: "income", amount: 60, description: "Delivery income" },
    { daysAgo: 1, type: "expense", amount: 175, description: "Transport" },
    { daysAgo: 2, type: "sale", amount: 580, description: "Walk-in sales" },
    { daysAgo: 2, type: "income", amount: 110, description: "Product sales" },
    { daysAgo: 2, type: "expense", amount: 220, description: "Stock purchase" },
    { daysAgo: 3, type: "sale", amount: 385, description: "Service sales" },
    { daysAgo: 3, type: "income", amount: 45, description: "Delivery income" },
    { daysAgo: 3, type: "expense", amount: 100, description: "Utilities" },
    { daysAgo: 4, type: "sale", amount: 660, description: "Walk-in sales" },
    { daysAgo: 4, type: "income", amount: 80, description: "Product sales" },
    { daysAgo: 4, type: "expense", amount: 310, description: "Stock purchase" },
    { daysAgo: 5, type: "sale", amount: 520, description: "Service sales" },
    { daysAgo: 5, type: "income", amount: 50, description: "Delivery income" },
    { daysAgo: 5, type: "expense", amount: 160, description: "Transport" },
    { daysAgo: 6, type: "sale", amount: 440, description: "Walk-in sales" },
    { daysAgo: 6, type: "income", amount: 130, description: "Product sales" },
    { daysAgo: 6, type: "expense", amount: 140, description: "Utilities" },
  ];

  return dayRecords.map((record, index) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - record.daysAgo);

    return {
      id: `preview-ledger-${index + 1}`,
      project_id: "preview-project",
      user_id: "preview-user",
      type: record.type,
      amount: record.amount,
      description: record.description,
      service_mode: "in_person",
      created_at: date.toISOString(),
    };
  });
}

export function formatMoney(value: number) {
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value || 0);
}

export function getDebtBalance(debt: BusinessDebtsRow) {
  return Math.max(
    0,
    debt.balance ?? debt.amount - debt.amount_paid
  );
}

export function calculateFinance(
  records: BusinessLedgerRow[]
) {
  const sales = records
    .filter((item) => item.type === "sale")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const income = records
    .filter((item) => item.type === "income")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const expenses = records
    .filter((item) => item.type === "expense")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const capital = records
    .filter((item) => item.type === "capital")
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const profit = sales + income - expenses;

  return {
    sales,
    income,
    expenses,
    capital,
    revenue: sales + income,
    profit,
  };
}

export function getFinanceDateKey(date: Date) {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function getLastSixFinanceDays() {
  return Array.from({ length: 6 }, (_, index) => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - index);

    return {
      date,
      key: getFinanceDateKey(date),
    };
  });
}

export function getFinancialTotalsForDate(
  records: BusinessLedgerRow[],
  dateKey: string,
) {
  const totals = records.reduce(
    (totals, record) => {
      const date = new Date(record.created_at);
      if (Number.isNaN(date.getTime())) return totals;
      if (getFinanceDateKey(date) !== dateKey) return totals;

      const amount = Number(record.amount);
      if (record.type === "sale") totals.sales += amount;
      if (record.type === "income") totals.income += amount;
      if (record.type === "expense") totals.expenses += amount;

      return totals;
    },
    { sales: 0, income: 0, expenses: 0 },
  );

  return {
    ...totals,
    netCash: totals.sales + totals.income - totals.expenses,
  };
}

export function getSalesStatsForDate(
  records: BusinessLedgerRow[],
  dateKey: string,
) {
  const sales = records.filter(
    (record) =>
      record.type === "sale" &&
      getFinanceDateKey(new Date(record.created_at)) === dateKey,
  );
  const total = sales.reduce(
    (sum, record) => sum + Number(record.amount),
    0,
  );

  return {
    count: sales.length,
    average: sales.length ? total / sales.length : 0,
  };
}

export function getLastSevenDays() {
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date();

    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));

    return {
      date,
      key: [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-"),
      label: date.toLocaleDateString("en-GH", {
        weekday: "short",
      }),
    };
  });
}

export function getDailySales(records: BusinessLedgerRow[]) {
  const days = getLastSevenDays();

  return days.map((day) => {
    const sales = records
      .filter((record) => {
        const date = new Date(record.created_at);

        const key = [
          date.getFullYear(),
          String(date.getMonth() + 1).padStart(2, "0"),
          String(date.getDate()).padStart(2, "0"),
        ].join("-");

        return key === day.key && record.type === "sale";
      })
      .reduce((sum, record) => sum + Number(record.amount), 0);

    return {
      ...day,
      sales,
    };
  });
}

export function getDailyFinancials(
  records: BusinessLedgerRow[]
) {
  return getLastSevenDays().map((day) => {
    const matching = records.filter((record) => {
      const date = new Date(record.created_at);

      const key = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
      ].join("-");

      return key === day.key;
    });

    const sales = matching
      .filter((item) => item.type === "sale")
      .reduce((sum, item) => sum + Number(item.amount), 0);

    const income = matching
      .filter((item) => item.type === "income")
      .reduce((sum, item) => sum + Number(item.amount), 0);

    const expenses = matching
      .filter((item) => item.type === "expense")
      .reduce((sum, item) => sum + Number(item.amount), 0);

    return {
      label: day.label,
      income,
      expenses,
      revenue: sales + income,
      profit: sales + income - expenses,
    };
  });
}