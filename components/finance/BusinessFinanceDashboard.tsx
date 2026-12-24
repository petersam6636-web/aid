
"use client";

import { useState } from "react";
import { HandCoins, Plus } from "lucide-react";

import {
  FinanceRealtimeProvider,
  useFinanceDashboardState,
} from "./FinanceRealtimeProvider";

import {
  DailyFinanceCard,
  SalesChartCard,
  FinancialChartCard,
  DailyIncomeExpenseChart,
  RecentTransactionsCard,
  CustomerDebtsCard,
  RecentDebtPaymentsCard,
  FinanceActionDialogs,
} from "./FinanceCards";
import {
  getFinanceDateKey,
  getLastSixFinanceDays,
} from "./finance-utils";

import type { BusinessDebtsRow } from "@/types";

function DashboardContent({
  projectId,
}: {
  projectId: string;
}) {
  const [saleOpen, setSaleOpen] = useState(false);
  const [debtOpen, setDebtOpen] = useState(false);

  const [selectedDebt, setSelectedDebt] =
    useState<BusinessDebtsRow | null>(null);
  const { previewMode, setPreviewMode } = useFinanceDashboardState();
  const [selectedDateKey, setSelectedDateKey] = useState(() =>
    getFinanceDateKey(new Date()),
  );
  const financeDays = getLastSixFinanceDays();
  const todayKey = getFinanceDateKey(new Date());
  const isTodaySelected = selectedDateKey === todayKey;

  function handleDateChange(nextDateKey: string) {
    setSelectedDateKey(nextDateKey);
    if (nextDateKey !== todayKey) {
      setSaleOpen(false);
      setDebtOpen(false);
    }
  }

  return (
    <>
      <main className="min-h-screen px-2.5 pb-12 pt-4 sm:px-4 sm:pt-6 lg:px-6 lg:pb-12">
        <div className="mx-auto w-full max-w-[1600px]">
          <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">
                BUZAID BUSINESS DASHBOARD
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Financial overview
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-slate-500 dark:text-slate-400">
                Track daily sales, income, expenses and recent financial activity.
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 pr-4 text-xs font-medium text-slate-600 shadow-sm dark:border-slate-800 dark:bg-[#101827] dark:text-slate-300">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  previewMode ? "bg-blue-500" : "animate-pulse bg-green-500"
                }`}
              />
              {previewMode ? "Sample preview" : "Live financial updates"}
            </div>
          </header>

          <div
            role="status"
            aria-live="polite"
            className={`mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
              previewMode
                ? "border-blue-200 bg-blue-50 dark:border-blue-500/25 dark:bg-blue-500/10"
                : "border-emerald-200 bg-emerald-50 dark:border-emerald-500/25 dark:bg-emerald-500/10"
            }`}
          >
            <div className="flex items-center gap-3">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  previewMode ? "bg-blue-500" : "bg-emerald-500"
                }`}
              />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {previewMode ? "Sample data preview" : "Live financial data"}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {previewMode
                    ? "Explore sample sales and transactions. Nothing here is saved."
                    : "Showing your business records and realtime updates."}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPreviewMode((current) => !current)}
              className="min-h-9 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {previewMode ? "Switch to live data" : "View sample data"}
            </button>
          </div>

          {!previewMode && (
            <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                disabled={!isTodaySelected}
                onClick={() => {
                  if (isTodaySelected) setSaleOpen(true);
                }}
                title={
                  isTodaySelected
                    ? "Add a sale for today"
                    : "Switch to today to add a sale"
                }
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-blue-600 dark:focus-visible:ring-offset-[#0B1220]"
              >
                <Plus size={15} />
                Add sale
              </button>
              <button
                type="button"
                disabled={!isTodaySelected}
                onClick={() => {
                  if (isTodaySelected) setDebtOpen(true);
                }}
                title={
                  isTodaySelected
                    ? "Create a debt for today"
                    : "Switch to today to create a debt"
                }
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-orange-200 bg-white px-4 text-xs font-semibold text-orange-700 shadow-sm transition hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-white dark:border-orange-500/25 dark:bg-[#101827] dark:text-orange-300 dark:hover:bg-orange-500/10 dark:disabled:hover:bg-[#101827] dark:focus-visible:ring-offset-[#0B1220]"
              >
                <HandCoins size={15} />
                Create debt
              </button>
            </div>
          )}

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#101827]">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Daily summary
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Today stays live; choose a date from the past five days to review.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              <span>Date</span>
              <select
                value={selectedDateKey}
                onChange={(event) => handleDateChange(event.target.value)}
                aria-label="Select financial summary date"
                className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100"
              >
                {financeDays.map(({ date, key }, index) => (
                  <option key={key} value={key}>
                    {index === 0
                      ? `Today · ${date.toLocaleDateString("en-GH", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}`
                      : date.toLocaleDateString("en-GH", {
                          weekday: "short",
                          day: "numeric",
                          month: "short",
                        })}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-12 xl:gap-6">
            <section
              aria-label="Financial summary"
              className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 md:col-span-2 lg:grid-cols-4 xl:col-span-12 xl:grid-cols-12 xl:gap-5"
            >
              <div className="min-w-0 xl:col-span-3">
                <DailyFinanceCard
                  projectId={projectId}
                  metric="sales"
                  selectedDateKey={selectedDateKey}
                  isToday={selectedDateKey === todayKey}
                />
              </div>
              <div className="min-w-0 xl:col-span-3">
                <DailyFinanceCard
                  projectId={projectId}
                  metric="netCash"
                  selectedDateKey={selectedDateKey}
                  isToday={selectedDateKey === todayKey}
                />
              </div>
              <div className="min-w-0 xl:col-span-3">
                <DailyFinanceCard
                  projectId={projectId}
                  metric="income"
                  selectedDateKey={selectedDateKey}
                  isToday={selectedDateKey === todayKey}
                />
              </div>
              <div className="min-w-0 xl:col-span-3">
                <DailyFinanceCard
                  projectId={projectId}
                  metric="expenses"
                  selectedDateKey={selectedDateKey}
                  isToday={selectedDateKey === todayKey}
                />
              </div>
            </section>

            <div className="min-w-0 md:col-span-2 xl:col-span-8">
              <SalesChartCard
                projectId={projectId}
                selectedDateKey={selectedDateKey}
                isToday={selectedDateKey === todayKey}
              />
            </div>
            <div className="min-w-0 xl:col-span-4">
              <FinancialChartCard
                projectId={projectId}
                selectedDateKey={selectedDateKey}
                isToday={selectedDateKey === todayKey}
              />
            </div>

            <div className="min-w-0 md:col-span-2 xl:col-span-12">
              <DailyIncomeExpenseChart projectId={projectId} />
            </div>

            <div className="min-w-0 md:col-span-2 xl:col-span-12">
              <RecentTransactionsCard projectId={projectId} />
            </div>

            <div className="min-w-0 md:col-span-2 xl:col-span-7">
              <CustomerDebtsCard
                projectId={projectId}
                onRecordPayment={setSelectedDebt}
              />
            </div>
            <div className="min-w-0 xl:col-span-5">
              <RecentDebtPaymentsCard projectId={projectId} />
            </div>

          </div>
        </div>
      </main>

      {/* DIALOGS */}

      {!previewMode && (
        <FinanceActionDialogs
          projectId={projectId}
          saleOpen={saleOpen && isTodaySelected}
          debtOpen={debtOpen && isTodaySelected}
          isToday={isTodaySelected}
          selectedDebt={selectedDebt}
          onCloseSale={() => setSaleOpen(false)}
          onCloseDebt={() => setDebtOpen(false)}
          onClosePayment={() => setSelectedDebt(null)}
        />
      )}
    </>
  );
}

export default function BusinessFinanceDashboard({
  projectId,
}: {
  projectId: string;
}) {
  if (!projectId) return null;

  return (
    <FinanceRealtimeProvider projectId={projectId}>
      <DashboardContent projectId={projectId} />
    </FinanceRealtimeProvider>
  );
}