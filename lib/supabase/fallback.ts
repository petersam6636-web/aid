import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types";

let warned = false;

function warnOnce() {
  if (!warned) {
    warned = true;
    console.warn(
      "[AI Studio] Supabase env vars (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) are not set — using offline fallback client.",
    );
  }
}

export function hasSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  return Boolean(url && key);
}

function createQueryBuilder(isSingle = false): unknown {
  const result = isSingle
    ? { data: null, error: null }
    : { data: [], error: null, count: 0 };

  const handler: ProxyHandler<object> = {
    get(_target, prop) {
      if (prop === "then") {
        return (
          onfulfilled?: (value: typeof result) => unknown,
          onrejected?: (reason: unknown) => unknown,
        ) => Promise.resolve(result).then(onfulfilled, onrejected);
      }
      if (prop === "catch") {
        return (onrejected?: (reason: unknown) => unknown) =>
          Promise.resolve(result).catch(onrejected);
      }
      if (prop === "finally") {
        return (onfinally?: () => void) =>
          Promise.resolve(result).finally(onfinally);
      }
      if (prop === "single" || prop === "maybeSingle") {
        return () => createQueryBuilder(true);
      }
      if (prop === "abortSignal" || prop === "returns" || prop === "overrideTypes") {
        return () => createQueryBuilder(isSingle);
      }
      return () => createQueryBuilder(isSingle);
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
    "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY to your environment.",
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
    from: () => createQueryBuilder(false),
    rpc: async () => ({ data: null, error: null }),
    channel: () => createChannelStub(),
    getChannels: () => [],
    removeChannel: async () => "ok",
    removeAllChannels: async () => [],
    storage: {
      from: () => ({
        getPublicUrl: () => ({ data: { publicUrl: "" } }),
        upload: async () => ({
          data: null,
          error: new Error("Supabase storage is not configured."),
        }),
        remove: async () => ({ data: [], error: null }),
        list: async () => ({ data: [], error: null }),
        createSignedUrl: async () => ({
          data: null,
          error: new Error("Supabase storage is not configured."),
        }),
      }),
    },
    functions: {
      invoke: async () => ({
        data: null,
        error: new Error("Supabase functions are not configured."),
      }),
    },
  };

  return stub as unknown as SupabaseClient<Database>;
}
