
"use client";

import NextImage from "next/image";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import dynamic from "next/dynamic";

import {
  ArrowDownRight,
  ArrowUpRight,
  Banknote,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  Clock,
  CreditCard,
  HandCoins,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  TrendingDown,
  TrendingUp,
  UserRound,
  Wallet,
  X,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import {
  deleteCloudinaryAssets,
  getPrivateCloudinaryUrl,
  uploadToCloudinary,
  type CloudinaryAsset,
} from "@/lib/cloudinary/client";

import {
  calculateFinance,
  formatMoney,
  getFinanceDateKey,
  getFinancialTotalsForDate,
  getDailyFinancials,
  getDailySales,
  getFinancePreviewLedger,
  getDebtBalance,
  getSalesStatsForDate,
} from "./finance-utils";

import {
  useFinanceDashboardState,
  useFinanceRevision,
} from "./FinanceRealtimeProvider";
import type { FinanceRevisionScope } from "./FinanceRealtimeProvider";

import type {
  BusinessLedgerRow,
  BusinessDebtsRow,
  DebtPaymentsRow,
  ProjectRow,
} from "@/types";

const ReactECharts = dynamic(
  () => import("echarts-for-react"),
  { ssr: false },
);

// =====================================================
// SHARED HELPERS
// =====================================================

const cardClass =
  "rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827]";

const mutedClass =
  "text-sm text-slate-500 dark:text-slate-400";
const debtImageExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};
const privateDebtDocumentBucket = "business-debt-documents";
const maxDebtImageSize = 5 * 1024 * 1024;

function CardTitle({
  title,
  subtitle,
  icon: Icon,
  action,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ElementType;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h3 className="font-semibold text-slate-900 dark:text-white">
          {title}
        </h3>

        {subtitle && (
          <p className={`mt-1 ${mutedClass}`}>
            {subtitle}
          </p>
        )}
      </div>

      {(Icon || action) && (
        <div className="flex shrink-0 items-center gap-2">
          {Icon && (
            <div className="rounded-xl bg-blue-50 p-2.5 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
              <Icon size={19} />
            </div>
          )}
          {action}
        </div>
      )}
    </div>
  );
}

function FinanceListDialog({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() =>
      closeButtonRef.current?.focus(),
    );
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-md sm:p-4"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="finance-list-title"
        className="flex max-h-[calc(100dvh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[80vh] sm:rounded-3xl dark:border-slate-700 dark:bg-[#101827]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2
              id="finance-list-title"
              className="truncate text-base font-bold text-slate-900 dark:text-white"
            >
              {title}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            aria-label={`Close ${title.toLowerCase()}`}
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
          {children}
        </div>
      </section>
    </div>
  );
}

function LoadingBlock() {
  return (
    <div className="flex h-28 items-center justify-center">
      <Loader2 className="animate-spin text-blue-600" size={23} />
    </div>
  );
}

function ErrorBlock({ message }: { message: string }) {
  return (
    <div className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">
      {message}
    </div>
  );
}

function EmptyBlock({ message }: { message: string }) {
  return (
    <div className="flex min-h-28 flex-col items-center justify-center gap-2 text-center">
      <Receipt size={25} className="text-slate-400" />
      <p className={mutedClass}>{message}</p>
    </div>
  );
}

function DebtImageField({
  label,
  file,
  onChange,
  required = false,
  privateDocument = false,
  error,
  onError,
}: {
  label: string;
  file: File | null;
  onChange: (file: File | null) => void;
  required?: boolean;
  privateDocument?: boolean;
  error: string;
  onError: (message: string) => void;
}) {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const selectImage = (image: File | null) => {
    if (!image) {
      setPreviewUrl(null);
      onChange(null);
      return;
    }

    if (!debtImageExtensions[image.type] || image.size > maxDebtImageSize) {
      onChange(null);
      setPreviewUrl(null);
      onError("Choose a JPG, PNG or WebP image smaller than 5 MB.");
      return;
    }

    onError("");
    setPreviewUrl(URL.createObjectURL(image));
    onChange(image);
  };

  return (
    <div>
      <label
        htmlFor={inputId}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={(event) => {
          const nextTarget = event.relatedTarget;
          if (
            nextTarget instanceof Node &&
            event.currentTarget.contains(nextTarget)
          ) {
            return;
          }
          setIsDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          selectImage(event.dataTransfer.files[0] ?? null);
        }}
        className={`group flex min-h-36 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-5 text-center transition focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-[#0B1220] ${
          isDragging
            ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"
            : "border-slate-300 bg-slate-50/60 text-slate-600 hover:border-blue-400 hover:bg-blue-50/70 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:border-blue-500/60 dark:hover:bg-blue-500/5"
        }`}
      >
        <span className="relative flex h-14 w-14 items-center justify-center overflow-hidden rounded-xl bg-blue-100 text-blue-700 transition group-hover:scale-105 dark:bg-blue-500/15 dark:text-blue-300">
          {previewUrl ? (
            <NextImage
              src={previewUrl}
              alt=""
              fill
              unoptimized
              sizes="56px"
              className="object-cover"
            />
          ) : (
            <ImageIcon size={22} aria-hidden="true" />
          )}
        </span>
        <span className="mt-3 block max-w-full truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
          {file?.name ?? `Add ${label.toLowerCase()}`}
        </span>
        <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Drag and drop, or click anywhere to browse
        </span>
        <span className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          {required ? "Required" : "Optional"} · JPG, PNG or WebP · Max 5 MB
          {privateDocument ? " · Private" : ""}
        </span>
        <input
          id={inputId}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          aria-label={label}
          aria-required={required}
          onChange={(event) => {
            selectImage(event.currentTarget.files?.[0] ?? null);
            event.currentTarget.value = "";
          }}
        />
      </label>
      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-300">
          {error}
        </p>
      )}
    </div>
  );
}

function AnimatedDebtSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setVisible(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <section
      className={`rounded-2xl border border-slate-200 bg-slate-50/70 p-4 transition-all duration-150 ease-out dark:border-slate-700 dark:bg-slate-900/40 sm:p-5 ${
        visible ? "scale-100 opacity-100" : "scale-[0.98] opacity-0"
      }`}
    >
      <div className="mb-4">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h4>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>
      </div>
      {children}
    </section>
  );
}

function useFinanceQuery<T>(
  load: () => Promise<T>,
  previewData?: T,
  revisionScope: FinanceRevisionScope = "all",
) {
  const revision = useFinanceRevision(revisionScope);
  const { previewMode } = useFinanceDashboardState();

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function execute() {
      if (previewMode && previewData !== undefined) {
        if (active) {
          setData(previewData);
          setError(null);
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setError(null);

      try {
        const result = await load();

        if (active) {
          setData(result);
        }
      } catch (err) {
        if (active) {
          setError(
            getFriendlyErrorMessage(
              err,
              "Unable to load financial data right now. Please try again.",
              "FinanceCards load",
            ),
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    void execute();

    return () => {
      active = false;
    };
  }, [load, previewData, previewMode, revision]);

  return { data, loading, error };
}

function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  color = "blue",
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ElementType;
  color?: "blue" | "green" | "red" | "orange";
}) {
  const colors = {
    blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400",
    green: "bg-green-50 text-green-600 dark:bg-green-500/10 dark:text-green-400",
    red: "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400",
    orange: "bg-orange-50 text-orange-600 dark:bg-orange-500/10 dark:text-orange-400",
  };
  const surfaces = {
    blue: "border-blue-100/80 bg-blue-50/60 dark:border-blue-500/20 dark:bg-blue-500/[0.06]",
    green: "border-green-100/80 bg-green-50/60 dark:border-green-500/20 dark:bg-green-500/[0.06]",
    red: "border-red-100/80 bg-red-50/60 dark:border-red-500/20 dark:bg-red-500/[0.06]",
    orange: "border-orange-100/80 bg-orange-50/60 dark:border-orange-500/20 dark:bg-orange-500/[0.06]",
  };

  return (
    <div className={`flex h-full min-h-40 flex-col justify-between rounded-2xl border p-4 shadow-sm sm:p-5 ${surfaces[color]}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={mutedClass}>{title}</p>

        <div className={`rounded-xl p-2.5 ${colors[color]}`}>
          <Icon size={19} />
        </div>
      </div>

      <div>
        <p className="mt-5 break-words text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
          {value}
        </p>

        <p className={`mt-2 text-xs ${mutedClass}`}>
          {subtitle}
        </p>
      </div>
    </div>
  );
}

// =====================================================
// DATA LOADER
// =====================================================

function getFinancePreviewDate(daysAgo: number) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return date.toISOString();
}

function getFinancePreviewDebts(): BusinessDebtsRow[] {
  return [
    {
      id: "preview-debt-1",
      project_id: "preview-project",
      full_name: "Ama Osei",
      phone_number: null,
      amount: 600,
      amount_paid: 150,
      balance: 450,
      image_url: "",
      ghana_card_image: null,
      description: "Service credit",
      due_date: null,
      status: "partially_paid",
      created_at: getFinancePreviewDate(1),
      updated_at: getFinancePreviewDate(0),
      service_mode: "in_person",
    },
    {
      id: "preview-debt-2",
      project_id: "preview-project",
      full_name: "Kofi Mensah",
      phone_number: null,
      amount: 320,
      amount_paid: 0,
      balance: 320,
      image_url: "",
      ghana_card_image: null,
      description: "Product purchase",
      due_date: null,
      status: "pending",
      created_at: getFinancePreviewDate(2),
      updated_at: getFinancePreviewDate(2),
      service_mode: "in_person",
    },
    {
      id: "preview-debt-3",
      project_id: "preview-project",
      full_name: "Esi Boateng",
      phone_number: null,
      amount: 500,
      amount_paid: 125,
      balance: 375,
      image_url: "",
      ghana_card_image: null,
      description: "Service credit",
      due_date: null,
      status: "partially_paid",
      created_at: getFinancePreviewDate(3),
      updated_at: getFinancePreviewDate(3),
      service_mode: "in_person",
    },
    {
      id: "preview-debt-4",
      project_id: "preview-project",
      full_name: "Kojo Addo",
      phone_number: null,
      amount: 270,
      amount_paid: 90,
      balance: 180,
      image_url: "",
      ghana_card_image: null,
      description: "Product purchase",
      due_date: null,
      status: "partially_paid",
      created_at: getFinancePreviewDate(4),
      updated_at: getFinancePreviewDate(4),
      service_mode: "in_person",
    },
  ];
}

const LEDGER_SELECT_COLUMNS =
  "id, project_id, user_id, type, amount, description, service_mode, created_at";

const DEBTS_SELECT_COLUMNS =
  "id, project_id, full_name, phone_number, amount, amount_paid, balance, image_url, ghana_card_image, description, due_date, status, created_at, updated_at, paid_at, service_mode";

const financeLedgerCache = new Map<string, Promise<BusinessLedgerRow[]>>();
const financeDebtsCache = new Map<string, Promise<BusinessDebtsRow[]>>();

function clearStaleCacheEntries<T>(
  cache: Map<string, Promise<T>>,
  projectId: string,
  activeKey: string,
) {
  const prefix = `${projectId}|`;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix) && key !== activeKey) {
      cache.delete(key);
    }
  }
}

function useLedger(
  projectId: string,
  ledgerType?: BusinessLedgerRow["type"],
  revisionScope: FinanceRevisionScope = "all",
) {
  const supabase = useMemo(() => createClient(), []);
  const allRevision = useFinanceRevision("all");
  const previewData = useMemo(() => {
    const records = getFinancePreviewLedger();
    return ledgerType
      ? records.filter((record) => record.type === ledgerType)
      : records;
  }, [ledgerType]);

  const load = useCallback(async () => {
    const cacheKey = `${projectId}|${allRevision}`;
    clearStaleCacheEntries(financeLedgerCache, projectId, cacheKey);

    let pending = financeLedgerCache.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const { data, error } = await supabase
          .from("business_ledger")
          .select(LEDGER_SELECT_COLUMNS)
          .eq("project_id", projectId)
          .order("created_at", { ascending: false });

        if (error) {
          financeLedgerCache.delete(cacheKey);
          throw error;
        }
        return (data ?? []) as BusinessLedgerRow[];
      })();
      financeLedgerCache.set(cacheKey, pending);
    }

    const allRows = await pending;
    return ledgerType
      ? allRows.filter((record) => record.type === ledgerType)
      : allRows;
  }, [allRevision, ledgerType, projectId, supabase]);

  return useFinanceQuery(load, previewData, revisionScope);
}

function useDebts(projectId: string) {
  const supabase = useMemo(() => createClient(), []);
  const revision = useFinanceRevision("all");
  const previewData = useMemo(() => getFinancePreviewDebts(), []);

  const load = useCallback(async () => {
    const cacheKey = `${projectId}|${revision}`;
    clearStaleCacheEntries(financeDebtsCache, projectId, cacheKey);

    let pending = financeDebtsCache.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const { data, error } = await supabase
          .from("business_debts")
          .select(DEBTS_SELECT_COLUMNS)
          .eq("project_id", projectId)
          .order("created_at", { ascending: false });

        if (error) {
          financeDebtsCache.delete(cacheKey);
          throw error;
        }
        return (data ?? []) as BusinessDebtsRow[];
      })();
      financeDebtsCache.set(cacheKey, pending);
    }

    return pending;
  }, [projectId, revision, supabase]);

  return useFinanceQuery(load, previewData);
}

// =====================================================
// 1. TOTAL REVENUE
// =====================================================

export function TotalRevenueCard({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useLedger(projectId);

  const totals = useMemo(
    () => calculateFinance(data ?? []),
    [data]
  );

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title="Total revenue"
          value={formatMoney(totals.revenue)}
          subtitle={`${formatMoney(totals.sales)} sales · ${formatMoney(totals.income)} other income`}
          icon={TrendingUp}
          color="blue"
        />
      )}
    </div>
  );
}

// =====================================================
// 2. NET PROFIT
// =====================================================

export function NetProfitCard({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useLedger(projectId);

  const totals = calculateFinance(data ?? []);

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title="Net profit"
          value={formatMoney(totals.profit)}
          subtitle="Revenue minus business expenses"
          icon={Wallet}
          color={totals.profit >= 0 ? "green" : "red"}
        />
      )}
    </div>
  );
}

// =====================================================
// 3. TOTAL EXPENSES
// =====================================================

export function TotalExpensesCard({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useLedger(projectId);

  const totals = calculateFinance(data ?? []);

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title="Total expenses"
          value={formatMoney(totals.expenses)}
          subtitle="All recorded business expenses"
          icon={TrendingDown}
          color="red"
        />
      )}
    </div>
  );
}

// =====================================================
// 4. OUTSTANDING DEBT
// =====================================================

export function OutstandingDebtCard({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useDebts(projectId);

  const total = (data ?? []).reduce(
    (sum, debt) => sum + getDebtBalance(debt),
    0
  );

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title="Outstanding debt"
          value={formatMoney(total)}
          subtitle={`${(data ?? []).filter((d) => getDebtBalance(d) > 0).length} customers owing money`}
          icon={HandCoins}
          color="orange"
        />
      )}
    </div>
  );
}

// =====================================================
// 5. DEBT COLLECTED
// =====================================================

export function DebtCollectedCard({
  projectId,
}: {
  projectId: string;
}) {
  const supabase = useMemo(() => createClient(), []);

  const load = useCallback(async () => {
    const { data: debts, error: debtError } = await supabase
      .from("business_debts")
      .select("id")
      .eq("project_id", projectId);

    if (debtError) throw debtError;

    const ids = (debts ?? []).map((debt) => debt.id);

    if (!ids.length) return 0;

    const { data, error } = await supabase
      .from("debt_payments")
      .select("amount")
      .in("debt_id", ids);

    if (error) throw error;

    return (data ?? []).reduce(
      (sum, payment) => sum + Number(payment.amount),
      0
    );
  }, [projectId, supabase]);

  const { data, loading, error } = useFinanceQuery(load, 230);

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title="Debt collected"
          value={formatMoney(data ?? 0)}
          subtitle="Total customer debt repayments"
          icon={CheckCircle2}
          color="green"
        />
      )}
    </div>
  );
}

// =====================================================
// SHARED SVG AREA CHART
// =====================================================

function AreaChart({
  values,
  series,
  percentage = false,
  compact = false,
}: {
  values: Array<Record<string, string | number>>;
  series: Array<{
    key: string;
    label: string;
    color: string;
  }>;
  percentage?: boolean;
  compact?: boolean;
}) {
  const max = percentage
    ? 100
    : Math.max(
        1,
        ...values.flatMap((item) =>
          series.map((line) => Number(item[line.key] ?? 0)),
        ),
      );
  const chartLeft = percentage ? 50 : 25;
  const chartRight = 575;

  const plottedSeries = series.map((line) => {
    const points = values.map((item, index) => ({
      x:
        chartLeft +
        (index * (chartRight - chartLeft)) /
          Math.max(values.length - 1, 1),
      y: 180 - (Number(item[line.key] ?? 0) / max) * 150,
    }));
    let path = points.length
      ? `M ${points[0].x} ${points[0].y}`
      : "";

    for (let index = 0; index < points.length - 1; index += 1) {
      const previous = points[index - 1] ?? points[index];
      const start = points[index];
      const end = points[index + 1];
      const next = points[index + 2] ?? end;
      const controlOne = {
        x: start.x + (end.x - previous.x) / 6,
        y: start.y + (end.y - previous.y) / 6,
      };
      const controlTwo = {
        x: end.x - (next.x - start.x) / 6,
        y: end.y - (next.y - start.y) / 6,
      };

      path += ` C ${controlOne.x} ${controlOne.y}, ${controlTwo.x} ${controlTwo.y}, ${end.x} ${end.y}`;
    }

    const area = `${path} L ${points[points.length - 1]?.x ?? chartRight} 180 L ${points[0]?.x ?? chartLeft} 180 Z`;

    return { ...line, points, path, area };
  });

  return (
    <div className="mt-4 w-full">
      <svg
        viewBox="0 0 600 210"
        preserveAspectRatio="none"
        className={`w-full overflow-visible ${
          compact ? "h-[128px] sm:h-[144px]" : "h-[200px] sm:h-[240px]"
        }`}
        role="img"
        aria-label={
          percentage
            ? "Sales performance, daily sales scaled from zero to one hundred percent of the peak day"
            : "Financial performance area chart showing daily totals"
        }
      >
        <defs>
          {series.map((line) => (
            <linearGradient
              key={line.key}
              id={`finance-area-${line.key}`}
              x1="0"
              y1="0"
              x2="0"
              y2="1"
            >
              <stop offset="0%" stopColor={line.color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={line.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {[30, 67.5, 105, 142.5, 180].map((y) => (
          <line
            key={y}
            x1={chartLeft}
            x2={chartRight}
            y1={y}
            y2={y}
            stroke="currentColor"
            opacity="0.09"
            strokeDasharray="4 5"
          />
        ))}

        {percentage &&
          [100, 75, 50, 25, 0].map((value, index) => (
            <text
              key={value}
              x="42"
              y={[30, 67.5, 105, 142.5, 180][index] + 3}
              textAnchor="end"
              fill="#94A3B8"
              fontSize="10"
            >
              {value}%
            </text>
          ))}

        {plottedSeries.map((line) => (
          <g key={line.key}>
            <path
              d={line.area}
              fill={`url(#finance-area-${line.key})`}
            />
            <path
              d={line.path}
              fill="none"
              stroke={line.color}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {line.points.map((point, index) => (
              <circle
                key={`${line.key}-${index}`}
                cx={point.x}
                cy={point.y}
                r="4"
                fill={line.color}
                stroke="white"
                strokeWidth="2"
              />
            ))}
          </g>
        ))}
      </svg>

      <div className="mt-2 flex justify-between">
        {values.map((item, index) => (
          <span
            key={`${item.label}-${index}`}
            className="text-[10px] font-medium text-slate-500 sm:text-xs"
          >
            {item.label}
          </span>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        {series.map((line) => (
          <span
            key={line.key}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: line.color }}
            />
            {line.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DailyFinanceCard({
  projectId,
  metric,
  selectedDateKey,
  isToday,
}: {
  projectId: string;
  metric: "income" | "expenses" | "sales" | "netCash";
  selectedDateKey: string;
  isToday: boolean;
}) {
  const queryConfig = ({
    income: { ledgerType: "income", revisionScope: "income" },
    expenses: { ledgerType: "expense", revisionScope: "expense" },
    sales: { ledgerType: "sale", revisionScope: "sale" },
    netCash: { ledgerType: undefined, revisionScope: "netCash" },
  } as const)[metric];
  const { data, loading, error } = useLedger(
    projectId,
    queryConfig.ledgerType,
    queryConfig.revisionScope,
  );
  const totals = useMemo(
    () => getFinancialTotalsForDate(data ?? [], selectedDateKey),
    [data, selectedDateKey],
  );
  const salesStats = useMemo(
    () => getSalesStatsForDate(data ?? [], selectedDateKey),
    [data, selectedDateKey],
  );
  const selectedDateLabel = isToday
    ? "today"
    : new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString("en-GH", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });

  const config = {
    income: {
      title: `Income ${selectedDateLabel}`,
      subtitle: `Other income recorded ${selectedDateLabel}`,
      icon: Banknote,
      color: "green" as const,
    },
    expenses: {
      title: `Expenses ${selectedDateLabel}`,
      subtitle: `Business spending recorded ${selectedDateLabel}`,
      icon: TrendingDown,
      color: "red" as const,
    },
    sales: {
      title: `Sales ${selectedDateLabel}`,
      subtitle: salesStats.count
        ? `${salesStats.count} transactions · ${formatMoney(salesStats.average)} average sale`
        : `No sales recorded ${selectedDateLabel}`,
      icon: ShoppingBag,
      color: "blue" as const,
    },
    netCash: {
      title: `Net cash ${selectedDateLabel}`,
      subtitle: `Sales + income - expenses ${selectedDateLabel}`,
      icon: Wallet,
      color: totals.netCash < 0 ? "red" as const : "green" as const,
    },
  }[metric];

  return (
    <div className="h-full">
      {loading ? (
        <div className={cardClass}><LoadingBlock /></div>
      ) : error ? (
        <div className={cardClass}><ErrorBlock message={error} /></div>
      ) : (
        <MetricCard
          title={config.title}
          value={formatMoney(totals[metric])}
          subtitle={config.subtitle}
          icon={config.icon}
          color={config.color}
        />
      )}
    </div>
  );
}

// =====================================================
// 6. SALES CHART
// =====================================================

export function SalesChartCard({
  projectId,
  selectedDateKey,
  isToday,
}: {
  projectId: string;
  selectedDateKey: string;
  isToday: boolean;
}) {
  const { data, loading, error } = useLedger(projectId);

  const daily = getDailySales(data ?? []);
  const selectedStats = getSalesStatsForDate(data ?? [], selectedDateKey);
  const selectedTotal = data
    ? (data ?? [])
        .filter(
          (record) =>
            record.type === "sale" &&
            getFinanceDateKey(new Date(record.created_at)) === selectedDateKey,
        )
        .reduce((sum, record) => sum + Number(record.amount), 0)
    : 0;
  const selectedDateLabel = isToday
    ? "Today"
    : new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString("en-GH", {
        weekday: "short",
        day: "numeric",
        month: "short",
      });
  const peakSales = Math.max(0, ...daily.map((item) => item.sales));

  return (
    <section className={`${cardClass} flex h-full min-h-[330px] flex-col border-blue-100/80 bg-blue-50/40 dark:border-blue-500/15 dark:bg-blue-500/[0.03]`}>
      <CardTitle
        title="Sales performance"
        subtitle={`${selectedDateLabel} · ${selectedStats.count} transactions · 7-day chart`}
        icon={ShoppingBag}
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : (
        <>
          <div className="mt-auto">
            <p className="mt-5 text-2xl font-bold text-slate-950 dark:text-white">
              {formatMoney(selectedTotal)}
            </p>

            <AreaChart
              values={daily.map((item) => ({
                label: item.label,
                sales: peakSales
                  ? Math.round((item.sales / peakSales) * 100)
                  : 0,
              }))}
              series={[
                { key: "sales", label: "Sales", color: "#2563EB" },
              ]}
              percentage
              compact
            />
          </div>
        </>
      )}
    </section>
  );
}

// =====================================================
// 7. FINANCIAL CHART + 270 DEGREE DONUT
// =====================================================

function FinanceDonut({
  income,
  expenses,
  dateLabel = "Today's",
}: {
  income: number;
  expenses: number;
  dateLabel?: string;
}) {
  const positiveIncome = Math.max(0, income);
  const positiveExpenses = Math.max(0, expenses);
  const option = {
    animationDuration: 800,
    tooltip: {
      trigger: "item",
      backgroundColor: "#0F172A",
      borderWidth: 0,
      textStyle: { color: "#FFFFFF" },
      formatter: (params: { name: string; value: number; percent: number }) =>
        `${params.name}: ${formatMoney(params.value)} (${params.percent}%)`,
    },
    series: [
      {
        name: "Today's income and expenses",
        type: "pie",
        startAngle: 225,
        endAngle: -45,
        clockwise: true,
        radius: ["68%", "86%"],
        center: ["50%", "50%"],
        padAngle: 5,
        avoidLabelOverlap: true,
        itemStyle: {
          borderColor: "transparent",
          borderWidth: 0,
          borderRadius: 6,
        },
        label: { show: false },
        emphasis: {
          scale: true,
          scaleSize: 5,
        },
        data: [
          {
            name: "Income",
            value: positiveIncome,
            itemStyle: { color: "#2563EB" },
          },
          {
            name: "Expenses",
            value: positiveExpenses,
            itemStyle: { color: "#F59E0B" },
          },
        ],
      },
    ],
  };

  return (
    <div
      role="img"
      aria-label={`${dateLabel} income is ${formatMoney(income)} and expenses are ${formatMoney(expenses)}`}
      className="relative mx-auto my-1 h-40 w-40 sm:h-44 sm:w-44"
    >
      <ReactECharts
        option={option}
        notMerge
        lazyUpdate
        autoResize
        style={{ height: "100%", width: "100%" }}
      />
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="text-xs text-slate-500">
          Income today
        </span>

        <strong className="max-w-36 break-words text-lg font-bold text-slate-950 dark:text-white">
          {formatMoney(income)}
        </strong>
      </div>
    </div>
  );
}

export function FinancialChartCard({
  projectId,
  selectedDateKey,
  isToday,
}: {
  projectId: string;
  selectedDateKey: string;
  isToday: boolean;
}) {
  const { data, loading, error } = useLedger(projectId);

  const totals = useMemo(
    () => getFinancialTotalsForDate(data ?? [], selectedDateKey),
    [data, selectedDateKey],
  );
  const selectedDateLabel = isToday
    ? "Today's"
    : `${new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString("en-GH", {
        weekday: "short",
        day: "numeric",
        month: "short",
      })}'s`;

  return (
    <section className={`${cardClass} flex h-full min-h-[330px] flex-col border-orange-100/80 bg-orange-50/35 dark:border-orange-500/15 dark:bg-orange-500/[0.03]`}>
      <CardTitle
        title={`${selectedDateLabel} breakdown`}
        subtitle="Income and expenses"
        icon={Wallet}
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : totals.income === 0 && totals.expenses === 0 ? (
        <div className="mt-auto flex min-h-40 flex-col items-center justify-end pb-1 pt-3">
          <div
            role="status"
            className="mx-auto inline-flex items-center justify-center rounded-full border border-dashed border-orange-200 bg-white/70 px-4 py-2 text-xs font-medium text-slate-500 dark:border-orange-500/25 dark:bg-slate-900/40 dark:text-slate-400"
          >
            No income or expenses recorded {isToday ? "today" : "for this date"}
          </div>
        </div>
      ) : (
        <div className="mt-auto">
          <FinanceDonut
            income={totals.income}
            expenses={totals.expenses}
            dateLabel={`${selectedDateLabel} `}
          />

          <div className="mt-2 grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                Income
              </div>

              <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                {formatMoney(totals.income)}
              </p>
            </div>

            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                Expenses
              </div>

              <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                {formatMoney(totals.expenses)}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function DailyIncomeExpenseChart({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useLedger(projectId);
  const daily = getDailyFinancials(data ?? []);

  return (
    <section className={`${cardClass} h-full border-blue-100/80 bg-blue-50/35 dark:border-blue-500/15 dark:bg-blue-500/[0.03]`}>
      <CardTitle
        title="Daily income and expenses"
        subtitle="Compare income and spending over the last seven days"
        icon={TrendingUp}
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : (
        <AreaChart
          values={daily.map((item) => ({
            label: item.label,
            income: item.income,
            expenses: item.expenses,
          }))}
          series={[
            { key: "income", label: "Income", color: "#2563EB" },
            { key: "expenses", label: "Expenses", color: "#F59E0B" },
          ]}
        />
      )}
    </section>
  );
}

// =====================================================
// 8. RECENT TRANSACTIONS
// =====================================================

const transactionStyles: Record<string, string> = {
  sale: "bg-green-50 text-green-600 dark:bg-green-500/10",
  income: "bg-blue-50 text-blue-600 dark:bg-blue-500/10",
  capital: "bg-blue-50 text-blue-600 dark:bg-blue-500/10",
  expense: "bg-red-50 text-red-600 dark:bg-red-500/10",
  debt: "bg-orange-50 text-orange-600 dark:bg-orange-500/10",
};

function TransactionRow({ item }: { item: BusinessLedgerRow }) {
  const positive =
    item.type === "sale" ||
    item.type === "income" ||
    item.type === "capital";

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="flex min-w-0 items-center gap-3">
        <div
          className={`rounded-xl p-2.5 ${
            transactionStyles[item.type] ?? transactionStyles.debt
          }`}
        >
          {positive ? (
            <ArrowUpRight size={17} />
          ) : (
            <ArrowDownRight size={17} />
          )}
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold capitalize text-slate-900 dark:text-white">
            {item.type}
          </p>
          <p className={`truncate text-xs ${mutedClass}`}>
            {item.description || "No description"}
          </p>
          <p className="mt-1 text-[10px] text-slate-400">
            {new Date(item.created_at).toLocaleString("en-GH")}
          </p>
        </div>
      </div>
      <p
        className={`shrink-0 text-sm font-bold ${
          positive ? "text-green-600" : "text-red-500"
        }`}
      >
        {positive ? "+" : "-"}
        {formatMoney(Number(item.amount))}
      </p>
    </li>
  );
}

export function RecentTransactionsCard({
  projectId,
}: {
  projectId: string;
}) {
  const { data, loading, error } = useLedger(projectId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const closeDialog = useCallback(() => setDialogOpen(false), []);
  const transactions = data ?? [];

  return (
    <section className={`${cardClass} h-full`}>
      <CardTitle
        title="Recent activity"
        subtitle="Latest business transactions"
        icon={Receipt}
        action={
          transactions.length > 6 && (
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <ArrowUpRight size={13} />
            </button>
          )
        }
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : !transactions.length ? (
        <EmptyBlock message="No transactions recorded yet." />
      ) : (
        <ol className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
          {transactions.slice(0, 6).map((item) => (
            <TransactionRow key={item.id} item={item} />
          ))}
        </ol>
      )}

      {dialogOpen && (
        <FinanceListDialog
          title="All recent activity"
          subtitle={`${transactions.length} transactions · newest first`}
          onClose={closeDialog}
        >
          <ol className="divide-y divide-slate-100 dark:divide-slate-800">
            {transactions.map((item) => (
              <TransactionRow key={item.id} item={item} />
            ))}
          </ol>
        </FinanceListDialog>
      )}
    </section>
  );
}

// =====================================================
// 9. CUSTOMER DEBTS
// =====================================================

function CustomerDebtRow({
  debt,
  previewMode,
  onRecordPayment,
}: {
  debt: BusinessDebtsRow;
  previewMode: boolean;
  onRecordPayment: (debt: BusinessDebtsRow) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [ghanaCardUrl, setGhanaCardUrl] = useState<string | null>(null);
  const [ghanaCardLoading, setGhanaCardLoading] = useState(false);
  const [ghanaCardError, setGhanaCardError] = useState("");

  const viewGhanaCard = async () => {
    if (!debt.ghana_card_image) return;
    setGhanaCardLoading(true);
    setGhanaCardError("");
    try {
      if (debt.ghana_card_image.startsWith("buzaid/")) {
        setGhanaCardUrl(
          await getPrivateCloudinaryUrl(debt.ghana_card_image),
        );
      } else {
        const { data, error: signedUrlError } = await supabase.storage
          .from(privateDebtDocumentBucket)
          .createSignedUrl(debt.ghana_card_image, 60);
        if (signedUrlError) throw signedUrlError;
        setGhanaCardUrl(data.signedUrl);
      }
    } catch (viewError) {
      console.error("Could not open the private Ghana Card image:", viewError);
      setGhanaCardError(
        getFinanceErrorMessage(viewError, "Could not open the private image."),
      );
    } finally {
      setGhanaCardLoading(false);
    }
  };

  return (
    <li className="rounded-xl border border-slate-100 p-3 dark:border-slate-800">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {debt.image_url ? (
            <a
              href={debt.image_url}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open debt image for ${debt.full_name}`}
              className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800"
            >
              <NextImage
                src={debt.image_url}
                alt=""
                fill
                unoptimized
                sizes="48px"
                className="object-cover"
              />
            </a>
          ) : (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400 dark:bg-slate-800">
              <ImageIcon size={18} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
              {debt.full_name}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {debt.phone_number || "No phone number"}
            </p>
            {debt.ghana_card_image && (
              <button
                type="button"
                onClick={() => void viewGhanaCard()}
                disabled={ghanaCardLoading}
                className="mt-1 text-left text-[10px] font-medium text-emerald-700 underline underline-offset-2 disabled:opacity-60 dark:text-emerald-300"
              >
                {ghanaCardLoading ? "Loading private ID..." : "View private Ghana Card"}
              </button>
            )}
            {ghanaCardError && (
              <p role="alert" className="mt-1 text-[10px] text-red-600 dark:text-red-300">
                {ghanaCardError}
              </p>
            )}
          </div>
        </div>
        <span className="rounded-full bg-orange-50 px-2.5 py-1 text-[10px] font-semibold text-orange-600 dark:bg-orange-500/10">
          {debt.status.replace("_", " ")}
        </span>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">Remaining balance</p>
          <p className="mt-1 font-bold text-orange-600">
            {formatMoney(getDebtBalance(debt))}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onRecordPayment(debt)}
          disabled={previewMode}
          className="rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {previewMode ? "Sample only" : "Add payment"}
        </button>
      </div>
      {ghanaCardUrl && (
        <Dialog
          title={`Private Ghana Card · ${debt.full_name}`}
          onClose={() => setGhanaCardUrl(null)}
          compact
        >
          <div className="relative min-h-48 w-full overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-900">
            <NextImage
              src={ghanaCardUrl}
              alt={`Private Ghana Card image for ${debt.full_name}`}
              fill
              unoptimized
              sizes="(max-width: 640px) 90vw, 480px"
              className="object-contain"
            />
          </div>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            This private preview link expires after one minute.
          </p>
        </Dialog>
      )}
    </li>
  );
}

export function CustomerDebtsCard({
  projectId,
  onRecordPayment,
}: {
  projectId: string;
  onRecordPayment: (debt: BusinessDebtsRow) => void;
}) {
  const { data, loading, error } = useDebts(projectId);
  const { previewMode } = useFinanceDashboardState();
  const [dialogOpen, setDialogOpen] = useState(false);
  const closeDialog = useCallback(() => setDialogOpen(false), []);
  const handleRecordPayment = useCallback(
    (debt: BusinessDebtsRow) => {
      setDialogOpen(false);
      onRecordPayment(debt);
    },
    [onRecordPayment],
  );

  const owing = (data ?? []).filter(
    (debt) => getDebtBalance(debt) > 0
  );

  return (
    <section className={`${cardClass} h-full`}>
      <CardTitle
        title="Customers who owe"
        subtitle="Outstanding customer balances"
        icon={HandCoins}
        action={
          owing.length > 3 && (
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <ArrowUpRight size={13} />
            </button>
          )
        }
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : !owing.length ? (
        <EmptyBlock message="All customer debts are cleared." />
      ) : (
        <ol className="mt-5 space-y-3">
          {owing.slice(0, 3).map((debt) => (
            <CustomerDebtRow
              key={debt.id}
              debt={debt}
              previewMode={previewMode}
              onRecordPayment={handleRecordPayment}
            />
          ))}
        </ol>
      )}

      {dialogOpen && (
        <FinanceListDialog
          title="Customers who owe"
          subtitle={`${owing.length} outstanding ${
            owing.length === 1 ? "customer" : "customers"
          }`}
          onClose={closeDialog}
        >
          <ol className="space-y-3">
            {owing.map((debt) => (
              <CustomerDebtRow
                key={debt.id}
                debt={debt}
                previewMode={previewMode}
                onRecordPayment={handleRecordPayment}
              />
            ))}
          </ol>
        </FinanceListDialog>
      )}
    </section>
  );
}

// =====================================================
// 10. RECENT DEBT PAYMENTS
// =====================================================

type DebtPaymentActivity = DebtPaymentsRow & { customer: string };

function DebtPaymentRow({ payment }: { payment: DebtPaymentActivity }) {
  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
          {payment.customer}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {new Date(payment.created_at).toLocaleDateString("en-GH")}
        </p>
      </div>
      <p className="shrink-0 font-semibold text-green-600">
        +{formatMoney(Number(payment.amount))}
      </p>
    </li>
  );
}

export function RecentDebtPaymentsCard({
  projectId,
}: {
  projectId: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [dialogOpen, setDialogOpen] = useState(false);
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  const load = useCallback(async () => {
    const { data: debts, error: debtError } = await supabase
      .from("business_debts")
      .select("id,full_name")
      .eq("project_id", projectId);

    if (debtError) throw debtError;

    if (!debts?.length) return [];

    const { data: payments, error } = await supabase
      .from("debt_payments")
      .select("*")
      .in("debt_id", debts.map((debt) => debt.id))
      .order("created_at", { ascending: false });

    if (error) throw error;

    return (payments ?? []).map((payment) => ({
      ...payment,
      customer: debts.find(
        (debt) => debt.id === payment.debt_id
      )?.full_name ?? "Customer",
    })) as DebtPaymentActivity[];
  }, [projectId, supabase]);

  const previewData = useMemo<DebtPaymentActivity[]>(
    () => [
      {
        id: "preview-payment-1",
        debt_id: "preview-debt-1",
        amount: 150,
        payment_method: "cash",
        note: "Part payment",
        created_at: getFinancePreviewDate(0),
        customer: "Ama Osei",
      },
      {
        id: "preview-payment-2",
        debt_id: "preview-debt-2",
        amount: 80,
        payment_method: "mobile_money",
        note: null,
        created_at: getFinancePreviewDate(2),
        customer: "Kofi Mensah",
      },
      {
        id: "preview-payment-3",
        debt_id: "preview-debt-3",
        amount: 125,
        payment_method: "cash",
        note: null,
        created_at: getFinancePreviewDate(3),
        customer: "Esi Boateng",
      },
      {
        id: "preview-payment-4",
        debt_id: "preview-debt-4",
        amount: 90,
        payment_method: "mobile_money",
        note: "Installment",
        created_at: getFinancePreviewDate(4),
        customer: "Kojo Addo",
      },
    ],
    [],
  );
  const { data, loading, error } = useFinanceQuery(load, previewData);
  const payments = data ?? [];

  return (
    <section className={`${cardClass} h-full`}>
      <CardTitle
        title="Recent debt payments"
        subtitle="Latest customer repayments"
        icon={CreditCard}
        action={
          payments.length > 3 && (
            <button
              type="button"
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <ArrowUpRight size={13} />
            </button>
          )
        }
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : !payments.length ? (
        <EmptyBlock message="No debt payments recorded yet." />
      ) : (
        <ol className="mt-5 divide-y divide-slate-100 dark:divide-slate-800">
          {payments.slice(0, 3).map((payment) => (
            <DebtPaymentRow key={payment.id} payment={payment} />
          ))}
        </ol>
      )}

      {dialogOpen && (
        <FinanceListDialog
          title="All debt payments"
          subtitle={`${payments.length} repayments · newest first`}
          onClose={closeDialog}
        >
          <ol className="divide-y divide-slate-100 dark:divide-slate-800">
            {payments.map((payment) => (
              <DebtPaymentRow key={payment.id} payment={payment} />
            ))}
          </ol>
        </FinanceListDialog>
      )}
    </section>
  );
}

// =====================================================
// 11. FINANCIAL ACTION DIALOGS
// =====================================================

function Dialog({
  title,
  children,
  onClose,
  compact = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  compact?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111827] ${
          compact
            ? "max-h-[min(85dvh,38rem)] max-w-lg p-4 sm:p-5"
            : "max-h-[90vh] max-w-md p-5"
        }`}
      >
        <div className={`flex items-center justify-between ${compact ? "mb-4" : "mb-5"}`}>
          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
            {title}
          </h3>

          <button
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={19} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

function FormField({
  label,
  wrapperClassName = "",
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  wrapperClassName?: string;
}) {
  return (
    <label className={`block space-y-2 ${wrapperClassName}`}>
      <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </span>

      <input
        {...props}
        className={`w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-900 dark:text-white ${props.className ?? ""}`}
      />
    </label>
  );
}

function FormMessage({ message }: { message: string }) {
  return (
    <p className="rounded-xl bg-red-50 p-3 text-sm text-red-600 dark:bg-red-500/10 dark:text-red-400">
      {message}
    </p>
  );
}

function getFinanceErrorMessage(error: unknown, fallback: string) {
  return getFriendlyErrorMessage(error, fallback, "FinanceCards");
}

function FormButton({
  loading,
  children,
}: {
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      disabled={loading}
      type="submit"
      className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading && <Loader2 size={17} className="animate-spin" />}
      {children}
    </button>
  );
}

export function AddSaleDialog({
  projectId,
  open,
  onClose,
  isToday = true,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
  isToday?: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { notifyLedgerChange } = useFinanceDashboardState();

  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    if (!isToday) {
      setError("You can only add a sale for today. Switch the date to today to continue.");
      return;
    }

    const value = Number(amount);

    if (!Number.isFinite(value) || value <= 0) {
      setError("Enter a valid amount greater than zero.");
      return;
    }

    setLoading(true);

    try {
      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!auth.user) {
        throw new Error("Please sign in again.");
      }

      const { error: insertError } = await supabase
        .from("business_ledger")
        .insert({
          project_id: projectId,
          user_id: auth.user.id,
          type: "sale",
          amount: value,
          description: description.trim() || null,
          service_mode: null,
        });

      if (insertError) throw insertError;

      notifyLedgerChange(["sale"]);
      setAmount("");
      setDescription("");
      onClose();
    } catch (err) {
      setError(getFinanceErrorMessage(err, "Unable to record the sale."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog title="Add sale" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormField
          label="Amount (GH₵)"
          type="number"
          min="0.01"
          step="0.01"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
        />

        <FormField
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="e.g. Service or product sale"
        />

        {error && <FormMessage message={error} />}

        <FormButton loading={loading}>
          Save sale
        </FormButton>
      </form>
    </Dialog>
  );
}

export function CreateDebtDialog({
  projectId,
  open,
  onClose,
  isToday = true,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
  isToday?: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { notifyLedgerChange } = useFinanceDashboardState();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [ghanaCardFile, setGhanaCardFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState("");
  const [ghanaCardError, setGhanaCardError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    if (!isToday) {
      setError("You can only create a debt for today. Switch the date to today to continue.");
      return;
    }

    const value = Number(amount);

    if (!name.trim() || !Number.isFinite(value) || value <= 0) {
      setError("Enter a customer name and a valid debt amount.");
      return;
    }
    if (!imageFile) {
      setImageError("Upload an image for this debt record.");
      return;
    }
    if (
      !debtImageExtensions[imageFile.type] ||
      imageFile.size > maxDebtImageSize
    ) {
      setImageError("Choose a JPG, PNG or WebP image smaller than 5 MB.");
      return;
    }
    if (ghanaCardError) {
      setError("Fix the Ghana Card image before creating this debt.");
      return;
    }
    if (
      ghanaCardFile &&
      (!debtImageExtensions[ghanaCardFile.type] ||
        ghanaCardFile.size > maxDebtImageSize)
    ) {
      setGhanaCardError("Choose a JPG, PNG or WebP image smaller than 5 MB.");
      return;
    }

    setLoading(true);
    const uploadedFiles: CloudinaryAsset[] = [];
    let preserveUploadedFiles = false;

    try {
      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!auth.user) {
        throw new Error("Please sign in again.");
      }

      const publicImage = await uploadToCloudinary(imageFile, "debt-image");
      uploadedFiles.push(publicImage);
      if (!publicImage.secureUrl) {
        throw new Error("Cloudinary did not return a debt image URL.");
      }

      let ghanaCardPath: string | null = null;
      if (ghanaCardFile) {
        const privateImage = await uploadToCloudinary(
          ghanaCardFile,
          "ghana-card",
        );
        uploadedFiles.push(privateImage);
        ghanaCardPath = privateImage.publicId;
      }

      // Record borrowed debt as both an expense and a sale.
      const { data: debt, error: debtError } = await supabase
        .from("business_debts")
        .insert({
          project_id: projectId,
          full_name: name.trim(),
          phone_number: phone.trim() || null,
          amount: value,
          amount_paid: 0,
          image_url: publicImage.secureUrl,
          ghana_card_image: ghanaCardPath,
          description: description.trim() || null,
          due_date: dueDate || null,
          status: "pending",
          service_mode: null,
        })
        .select("id")
        .single();

      if (debtError) throw debtError;

      const { error: ledgerError } = await supabase
        .from("business_ledger")
        .insert([
          {
            project_id: projectId,
            user_id: auth.user.id,
            type: "expense",
            amount: value,
            description: `Borrowed debt: ${name.trim()}`,
            service_mode: null,
          },
          {
            project_id: projectId,
            user_id: auth.user.id,
            type: "sale",
            amount: value,
            description: `Debt amount for ${name.trim()}`,
            service_mode: null,
          },
        ]);

      if (ledgerError) {
        const { error: rollbackError } = await supabase
          .from("business_debts")
          .delete()
          .eq("id", debt.id)
          .eq("project_id", projectId);

        if (rollbackError) {
          preserveUploadedFiles = true;
          throw new Error(
            `${ledgerError.message} The debt record could not be rolled back: ${rollbackError.message}`,
          );
        }
        throw ledgerError;
      }

      preserveUploadedFiles = true;
      notifyLedgerChange(["expense", "sale"]);
      setName("");
      setPhone("");
      setAmount("");
      setDescription("");
      setDueDate("");
      setImageFile(null);
      setGhanaCardFile(null);
      setImageError("");
      setGhanaCardError("");
      onClose();
    } catch (err) {
      let message = getFinanceErrorMessage(err, "Unable to create debt.");
      if (!preserveUploadedFiles && uploadedFiles.length > 0) {
        try {
          await deleteCloudinaryAssets(uploadedFiles);
        } catch (cleanupError) {
          message += ` Uploaded images could not all be removed: ${
            cleanupError instanceof Error
              ? cleanupError.message
              : "Unknown cleanup error."
          }`;
        }
      }
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  const closeDialog = () => {
    if (loading) return;
    setImageFile(null);
    setGhanaCardFile(null);
    setImageError("");
    setGhanaCardError("");
    onClose();
  };

  return (
    <Dialog title="Record borrowed debt" onClose={closeDialog} compact>
      <form onSubmit={submit} className="space-y-4">
        <AnimatedDebtSection
          title="Debt details"
          description="Record an amount your business has borrowed and needs to repay."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField
              wrapperClassName="sm:col-span-2 !space-y-1"
              label="Lender / creditor full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Lender or creditor name"
              required
            />

            <FormField
              wrapperClassName="!space-y-1"
              label="Lender phone number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Lender phone"
            />

            <FormField
              wrapperClassName="!space-y-1"
              label="Borrowed amount (GH₵)"
              type="number"
              min="0.01"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              required
            />

            <FormField
              wrapperClassName="!space-y-1"
              label="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What was borrowed?"
            />

            <FormField
              wrapperClassName="!space-y-1"
              label="Due date"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
            />
          </div>
        </AnimatedDebtSection>

        <AnimatedDebtSection
          title="Supporting images"
          description="Attach proof for this debt. The Ghana Card image is stored privately."
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DebtImageField
              label="Debt evidence image"
              file={imageFile}
              onChange={setImageFile}
              required
              error={imageError}
              onError={setImageError}
            />
            <DebtImageField
              label="Ghana Card image"
              file={ghanaCardFile}
              onChange={setGhanaCardFile}
              privateDocument
              error={ghanaCardError}
              onError={setGhanaCardError}
            />
          </div>
        </AnimatedDebtSection>

        {error && (
          <FormMessage message={error} />
        )}

        <FormButton loading={loading}>Record debt</FormButton>
      </form>
    </Dialog>
  );
}

export function RecordDebtPaymentDialog({
  projectId,
  debt,
  onClose,
}: {
  projectId: string;
  debt: BusinessDebtsRow | null;
  onClose: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { notifyLedgerChange } = useFinanceDashboardState();

  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!debt) return null;

  const activeDebt = debt;
  const balance = getDebtBalance(activeDebt);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError("");

    const value = Number(amount);

    if (!Number.isFinite(value) || value <= 0 || value > balance) {
      setError("Enter a payment greater than zero and not above the remaining balance.");
      return;
    }

    setLoading(true);

    try {
      // Re-read the debt to avoid using an outdated balance.
      const { data: current, error: fetchError } = await supabase
        .from("business_debts")
        .select("*")
        .eq("id", activeDebt.id)
        .eq("project_id", projectId)
        .single();

      if (fetchError) throw fetchError;

      const currentBalance = getDebtBalance(current as BusinessDebtsRow);

      if (value > currentBalance) {
        throw new Error("The customer's balance has changed. Please try again.");
      }

      const nextPaid = Math.round((Number(current.amount_paid) + value) * 100) / 100;
      const nextBalance = Math.max(
        0,
        Math.round((currentBalance - value) * 100) / 100,
      );
      const isFullyPaid = nextBalance === 0;

      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError) throw authError;
      if (!auth.user) {
        throw new Error("Please sign in again.");
      }

      const { data: income, error: incomeError } = await supabase
        .from("business_ledger")
        .insert({
          project_id: projectId,
          user_id: auth.user.id,
          type: "income",
          amount: value,
          description: `Debt payment from ${activeDebt.full_name}${method.trim() ? ` (${method.trim()})` : ""}`,
          service_mode: null,
        })
        .select("id")
        .single();

      if (incomeError) throw incomeError;

      // Save the actual repayment.
      const { data: payment, error: paymentError } = await supabase
        .from("debt_payments")
        .insert({
          debt_id: activeDebt.id,
          amount: value,
          payment_method: method.trim() || null,
          note: note.trim() || null,
        })
        .select("id")
        .single();

      if (paymentError) {
        await supabase
          .from("business_ledger")
          .delete()
          .eq("id", income.id)
          .eq("project_id", projectId);
        throw paymentError;
      }

      // Update the debt's outstanding balance and stamp paid_at once fully paid.
      const nowIso = new Date().toISOString();
      const { error: updateError } = await supabase
        .from("business_debts")
        .update({
          amount_paid: nextPaid,
          status: isFullyPaid ? "paid" : "partially_paid",
          paid_at: isFullyPaid ? nowIso : null,
          updated_at: nowIso,
        })
        .eq("id", activeDebt.id)
        .eq("project_id", projectId);

      if (updateError) {
        await supabase
          .from("debt_payments")
          .delete()
          .eq("id", payment.id);
        await supabase
          .from("business_ledger")
          .delete()
          .eq("id", income.id)
          .eq("project_id", projectId);
        throw new Error(
          `Payment was recorded, but the debt balance update failed: ${updateError.message}. Please reconcile this payment before recording another.`,
        );
      }

      notifyLedgerChange(["income"]);
      setAmount("");
      setMethod("");
      setNote("");
      setError("");
      onClose();
    } catch (err) {
      setError(getFinanceErrorMessage(err, "Unable to record payment."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog title="Record debt payment" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {activeDebt.full_name}
          </p>

          <p className="mt-2 text-xs text-slate-500">
            Remaining balance
          </p>

          <p className="text-2xl font-bold text-orange-600">
            {formatMoney(balance)}
          </p>
        </div>

        <FormField
          label="Payment amount (GH₵)"
          type="number"
          min="0.01"
          max={balance}
          step="0.01"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="0.00"
          required
        />

        <FormField
          label="Payment method"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
          placeholder="e.g. Cash, Mobile Money"
        />

        <FormField
          label="Note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Optional note"
        />

        {error && <FormMessage message={error} />}

        <FormButton loading={loading}>
          Record payment
        </FormButton>
      </form>
    </Dialog>
  );
}

// =====================================================
// FINANCIAL ACTIONS CARD
// =====================================================

export function FinancialActionsCard({
  projectId,
  onCreateDebt,
  onAddSale,
}: {
  projectId: string;
  onCreateDebt: () => void;
  onAddSale: () => void;
}) {
  return (
    <section className={`${cardClass} h-full`}>
      <CardTitle
        title="Financial actions"
        subtitle="Manage your business finances"
        icon={BriefcaseBusiness}
      />

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          onClick={onAddSale}
          className="flex items-center gap-3 rounded-xl border border-blue-100 bg-blue-50 p-4 text-left transition hover:border-blue-300 hover:bg-blue-100 dark:border-blue-500/20 dark:bg-blue-500/10 dark:hover:bg-blue-500/20"
        >
          <div className="rounded-xl bg-blue-600 p-2.5 text-white">
            <Plus size={20} />
          </div>

          <div>
            <p className="font-semibold text-slate-900 dark:text-white">
              Add sale
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Record a business sale
            </p>
          </div>
        </button>

        <button
          onClick={onCreateDebt}
          className="flex items-center gap-3 rounded-xl border border-orange-100 bg-orange-50 p-4 text-left transition hover:border-orange-300 hover:bg-orange-100 dark:border-orange-500/20 dark:bg-orange-500/10 dark:hover:bg-orange-500/20"
        >
          <div className="rounded-xl bg-orange-500 p-2.5 text-white">
            <HandCoins size={20} />
          </div>

          <div>
            <p className="font-semibold text-slate-900 dark:text-white">
              Create debt
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Record a credit sale
            </p>
          </div>
        </button>
      </div>

      <p className="mt-4 text-xs text-slate-500">
        Debt repayments can be recorded directly from the customer debt section.
      </p>
    </section>
  );
}

// =====================================================
// 12. BUSINESS PROFILE
// =====================================================

export function BusinessProfileCard({
  projectId,
}: {
  projectId: string;
}) {
  const supabase = useMemo(() => createClient(), []);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("project")
      .select("*")
      .eq("id", projectId)
      .single();

    if (error) throw error;

    return data as ProjectRow;
  }, [projectId, supabase]);

  const { data, loading, error } = useFinanceQuery(load);

  return (
    <section className={`${cardClass} h-full`}>
      <CardTitle
        title="Business profile"
        subtitle="Your registered business"
        icon={BriefcaseBusiness}
      />

      {loading ? (
        <LoadingBlock />
      ) : error ? (
        <ErrorBlock message={error} />
      ) : !data ? (
        <EmptyBlock message="Business profile unavailable." />
      ) : (
        <div className="mt-5">
          <div className="flex items-center gap-3">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-600 text-xl font-bold text-white">
              {data.business_name?.charAt(0).toUpperCase() || "B"}
            </div>

            <div className="min-w-0">
              <h4 className="truncate font-bold text-slate-900 dark:text-white">
                {data.business_name}
              </h4>

              <p className="mt-1 text-xs text-slate-500">
                {data.category}
              </p>
            </div>
          </div>

          {data.description && (
            <p className="mt-4 line-clamp-3 text-sm text-slate-500">
              {data.description}
            </p>
          )}

          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <MapPin size={16} className="shrink-0 text-blue-600" />

            <span>
              {[
                data.village,
                data.town,
                data.city,
                data.country,
              ]
                .filter(Boolean)
                .join(", ") || "Location not provided"}
            </span>
          </div>

          <div className="mt-4 flex items-center gap-2 text-xs text-slate-400">
            <CalendarDays size={15} />

            Registered{" "}
            {data.created_at
              ? new Date(data.created_at).toLocaleDateString("en-GH")
              : "Date unavailable"}
          </div>
        </div>
      )}
    </section>
  );
}

// =====================================================
// ACTION CONTROLLER
// =====================================================

export function FinanceActionDialogs({
  projectId,
  saleOpen,
  debtOpen,
  isToday = true,
  selectedDebt,
  onCloseSale,
  onCloseDebt,
  onClosePayment,
}: {
  projectId: string;
  saleOpen: boolean;
  debtOpen: boolean;
  isToday?: boolean;
  selectedDebt: BusinessDebtsRow | null;
  onCloseSale: () => void;
  onCloseDebt: () => void;
  onClosePayment: () => void;
}) {
  return (
    <>
      <AddSaleDialog
        projectId={projectId}
        open={saleOpen}
        onClose={onCloseSale}
        isToday={isToday}
      />

      <CreateDebtDialog
        projectId={projectId}
        open={debtOpen}
        onClose={onCloseDebt}
        isToday={isToday}
      />

      <RecordDebtPaymentDialog
        key={selectedDebt?.id ?? "none"}
        projectId={projectId}
        debt={selectedDebt}
        onClose={onClosePayment}
      />
    </>
  );
}