
"use client";

import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { createClient } from "@/lib/supabase/client";

interface FinanceRealtimeContextType {
  revision: number;
  ledgerRevisions: {
    netCash: number;
    sale: number;
    income: number;
    expense: number;
  };
  previewMode: boolean;
  setPreviewMode: Dispatch<SetStateAction<boolean>>;
  notifyLedgerChange: (types?: readonly LedgerMetricType[]) => void;
}

type LedgerMetricType = "sale" | "income" | "expense";

export type FinanceRevisionScope =
  | "all"
  | "netCash"
  | "sale"
  | "income"
  | "expense";

const FinanceRealtimeContext =
  createContext<FinanceRealtimeContextType>({
    revision: 0,
    ledgerRevisions: {
      netCash: 0,
      sale: 0,
      income: 0,
      expense: 0,
    },
    previewMode: false,
    setPreviewMode: () => undefined,
    notifyLedgerChange: () => undefined,
  });

export function FinanceRealtimeProvider({
  projectId,
  children,
}: {
  projectId: string;
  children: ReactNode;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [revision, setRevision] = useState(0);
  const [ledgerRevisions, setLedgerRevisions] = useState({
    netCash: 0,
    sale: 0,
    income: 0,
    expense: 0,
  });
  const [previewMode, setPreviewMode] = useState(false);
  const notifyLedgerChange = useCallback(
    (types?: readonly LedgerMetricType[]) => {
      setRevision((value) => value + 1);
      setLedgerRevisions((current) => {
        const next = { ...current };
        const changedTypes = types ?? ["sale", "income", "expense"];

        if (changedTypes.includes("sale")) {
          next.netCash += 1;
          next.sale += 1;
        }
        if (changedTypes.includes("income")) {
          next.netCash += 1;
          next.income += 1;
        }
        if (changedTypes.includes("expense")) {
          next.netCash += 1;
          next.expense += 1;
        }
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    if (!projectId) return;

    const channel = supabase
      .channel(`business-finance-${projectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "business_ledger",
          filter: `project_id=eq.${projectId}`,
        },
        (payload) => {
          const entryTypes = [
            (payload.new as { type?: string } | null)?.type,
            (payload.old as { type?: string } | null)?.type,
          ].filter((type): type is string => Boolean(type));
          const relevantTypes = [
            ...new Set(
              entryTypes.filter(
                (type): type is LedgerMetricType =>
                  type === "sale" || type === "income" || type === "expense",
              ),
            ),
          ];

          if (relevantTypes.length > 0) {
            notifyLedgerChange(relevantTypes);
          } else if (entryTypes.length === 0) {
            notifyLedgerChange();
          } else {
            setRevision((value) => value + 1);
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "business_debts",
          filter: `project_id=eq.${projectId}`,
        },
        () => setRevision((value) => value + 1)
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "debt_payments",
        },
        () => setRevision((value) => value + 1)
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [notifyLedgerChange, supabase, projectId]);

  const contextValue = useMemo(
    () => ({
      revision,
      ledgerRevisions,
      previewMode,
      setPreviewMode,
      notifyLedgerChange,
    }),
    [revision, ledgerRevisions, previewMode, notifyLedgerChange],
  );

  return (
    <FinanceRealtimeContext.Provider value={contextValue}>
      {children}
    </FinanceRealtimeContext.Provider>
  );
}

export function useFinanceRevision(scope: FinanceRevisionScope = "all") {
  const { revision, ledgerRevisions } = useContext(FinanceRealtimeContext);
  return scope === "all" ? revision : ledgerRevisions[scope];
}

export function useFinanceDashboardState() {
  const { previewMode, setPreviewMode, notifyLedgerChange } =
    useContext(FinanceRealtimeContext);
  return { previewMode, setPreviewMode, notifyLedgerChange };
}