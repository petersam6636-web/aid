import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types";
import { getDemoNearbyProjects, getDemoTableRows } from "@/lib/demo-catalog";

let warned = false;

function warnOnce() {
  if (!warned) {
    warned = true;
    console.warn(
      "[AI Studio] Supabase env vars (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) are not set — serving demo catalog via offline fallback client.",
    );
  }
}

export function hasSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  return Boolean(url && key);
}

type RowRecord = Record<string, unknown>;
type FilterFn = (row: RowRecord) => boolean;
type SortSpec = { column: string; ascending: boolean };

function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return -1;
  if (b === null || b === undefined) return 1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
}

function createQueryBuilder(
  table: string,
  state?: {
    filters: FilterFn[];
    sorts: SortSpec[];
    rangeStart: number | null;
    rangeEnd: number | null;
    limitCount: number | null;
    singleMode: "none" | "single" | "maybeSingle";
  },
): unknown {
  const ctx = state ?? {
    filters: [],
    sorts: [],
    rangeStart: null,
    rangeEnd: null,
    limitCount: null,
    singleMode: "none" as const,
  };

  const evaluate = () => {
    let rows = [...getDemoTableRows(table)];

    for (const filter of ctx.filters) {
      rows = rows.filter(filter);
    }

    if (ctx.sorts.length > 0) {
      rows.sort((left, right) => {
        for (const sort of ctx.sorts) {
          const cmp = compareValues(left[sort.column], right[sort.column]);
          if (cmp !== 0) return sort.ascending ? cmp : -cmp;
        }
        return 0;
      });
    }

    const totalCount = rows.length;

    if (ctx.rangeStart !== null && ctx.rangeEnd !== null) {
      rows = rows.slice(ctx.rangeStart, ctx.rangeEnd + 1);
    } else if (ctx.limitCount !== null) {
      rows = rows.slice(0, ctx.limitCount);
    }

    if (ctx.singleMode === "single" || ctx.singleMode === "maybeSingle") {
      return { data: rows[0] ?? null, error: null };
    }

    return { data: rows, error: null, count: totalCount };
  };

  const cloneWith = (patch: Partial<typeof ctx>) =>
    createQueryBuilder(table, {
      ...ctx,
      ...patch,
      filters: patch.filters ?? ctx.filters,
      sorts: patch.sorts ?? ctx.sorts,
    });

  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        const result = evaluate();
        return (
          onfulfilled?: (value: typeof result) => unknown,
          onrejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(result).then(onfulfilled, onrejected);
      }
      if (prop === "catch") {
        const result = evaluate();
        return (onrejected?: (reason: unknown) => unknown) =>
          Promise.resolve(result).catch(onrejected);
      }
      if (prop === "finally") {
        const result = evaluate();
        return (onfinally?: () => void) =>
          Promise.resolve(result).finally(onfinally);
      }
      if (prop === "eq") {
        return (column: string, value: unknown) =>
          cloneWith({
            filters: [...ctx.filters, (row) => row[column] === value],
          });
      }
      if (prop === "neq") {
        return (column: string, value: unknown) =>
          cloneWith({
            filters: [...ctx.filters, (row) => row[column] !== value],
          });
      }
      if (prop === "in") {
        return (column: string, values: unknown[]) => {
          const allowed = new Set(Array.isArray(values) ? values : []);
          return cloneWith({
            filters: [...ctx.filters, (row) => allowed.has(row[column])],
          });
        };
      }
      if (prop === "gte") {
        return (column: string, value: unknown) =>
          cloneWith({
            filters: [
              ...ctx.filters,
              (row) => compareValues(row[column], value) >= 0,
            ],
          });
      }
      if (prop === "lte") {
        return (column: string, value: unknown) =>
          cloneWith({
            filters: [
              ...ctx.filters,
              (row) => compareValues(row[column], value) <= 0,
            ],
          });
      }
      if (prop === "ilike") {
        return (column: string, pattern: string) => {
          const needle = String(pattern).replace(/%/g, "").toLowerCase();
          return cloneWith({
            filters: [
              ...ctx.filters,
              (row) => String(row[column] ?? "").toLowerCase().includes(needle),
            ],
          });
        };
      }
      if (prop === "order") {
        return (column: string, options?: { ascending?: boolean }) =>
          cloneWith({
            sorts: [
              ...ctx.sorts,
              { column, ascending: options?.ascending !== false },
            ],
          });
      }
      if (prop === "range") {
        return (from: number, to: number) =>
          cloneWith({ rangeStart: from, rangeEnd: to });
      }
      if (prop === "limit") {
        return (count: number) => cloneWith({ limitCount: count });
      }
      if (prop === "single") {
        return () => cloneWith({ singleMode: "single" });
      }
      if (prop === "maybeSingle") {
        return () => cloneWith({ singleMode: "maybeSingle" });
      }
      return () => cloneWith({});
    },
  };

  return new Proxy({}, handler);
}

function createChannelStub() {
  const channel: Record<string, unknown> = {
    on: () => channel,
    subscribe: (cb?: (status: string) => void) => {
      if (typeof cb === "function") {
        queueMicrotask(() => cb("CLOSED"));
      }
      return channel;
    },
    unsubscribe: async () => "ok",
    track: async () => "ok",
    untrack: async () => "ok",
    send: async () => "ok",
    presenceState: () => ({}),
  };
  return channel;
}

const unconfiguredAuthError = {
  name: "AuthConfigError",
  message:
    "Sign-in is not available right now. Please try again once the service is connected.",
  status: 503,
};

export function createFallbackSupabaseClient(): SupabaseClient<Database> {
  warnOnce();

  const stub = {
    auth: {
      getUser: async () => ({ data: { user: null }, error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      getClaims: async () => ({ data: null, error: null }),
      signOut: async () => ({ error: null }),
      signInWithPassword: async () => ({
        data: { user: null, session: null },
        error: unconfiguredAuthError,
      }),
      signUp: async () => ({
        data: { user: null, session: null },
        error: unconfiguredAuthError,
      }),
      signInWithOAuth: async () => ({
        data: { provider: "google", url: null },
        error: unconfiguredAuthError,
      }),
      resetPasswordForEmail: async () => ({
        data: {},
        error: unconfiguredAuthError,
      }),
      updateUser: async () => ({
        data: { user: null },
        error: unconfiguredAuthError,
      }),
      exchangeCodeForSession: async () => ({
        data: { user: null, session: null },
        error: unconfiguredAuthError,
      }),
      verifyOtp: async () => ({
        data: { user: null, session: null },
        error: unconfiguredAuthError,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
    from: (table: string) => createQueryBuilder(table),
    rpc: async (fnName: string, params?: Record<string, unknown>) => {
      if (fnName === "get_nearby_projects") {
        return {
          data: getDemoNearbyProjects(params ?? {}),
          error: null,
        };
      }
      return { data: null, error: null };
    },
    channel: () => createChannelStub(),
    getChannels: () => [],
    removeChannel: async () => "ok",
    removeAllChannels: async () => [],
    storage: {
      from: () => ({
        getPublicUrl: (path: string) => ({
          data: { publicUrl: path?.startsWith("/") ? path : "" },
        }),
        upload: async () => ({
          data: null,
          error: new Error("File uploads are not available right now."),
        }),
        remove: async () => ({ data: [], error: null }),
        list: async () => ({ data: [], error: null }),
        createSignedUrl: async () => ({
          data: null,
          error: new Error("File access is not available right now."),
        }),
      }),
    },
    functions: {
      invoke: async () => ({
        data: null,
        error: new Error("This service is not available right now."),
      }),
    },
  };

  return stub as unknown as SupabaseClient<Database>;
}
