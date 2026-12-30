import "server-only";

import type { AuthorizedBusinessContext } from "./auth";

export type ServerAiMonitoringState = {
  customerMessageMonitoring: boolean;
  persistedInDatabase: boolean;
};

type MinimalQueryError = {
  code?: string;
  message?: string;
};

function isMissingTableError(error: MinimalQueryError | null | undefined): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

const SETTINGS_CACHE_TTL_MS = 30_000;
const MISSING_TABLE_TTL_MS = 5 * 60_000;
const SETTINGS_CACHE_MAX_ENTRIES = 250;

type CachedMonitoringState = {
  state: ServerAiMonitoringState;
  expiresAt: number;
};

type GlobalSettingsCache = {
  byScope: Map<string, CachedMonitoringState>;
  tableMissingUntil: number;
};

const globalForAiSettings = globalThis as typeof globalThis & {
  __buzaidAiSettingsCache?: GlobalSettingsCache;
};

function getSettingsCache(): GlobalSettingsCache {
  if (!globalForAiSettings.__buzaidAiSettingsCache) {
    globalForAiSettings.__buzaidAiSettingsCache = {
      byScope: new Map(),
      tableMissingUntil: 0,
    };
  }
  return globalForAiSettings.__buzaidAiSettingsCache;
}

function cacheScopeKey(userId: string, projectId: string): string {
  return `${userId}:${projectId}`;
}

function writeSettingsCache(
  userId: string,
  projectId: string,
  state: ServerAiMonitoringState,
): void {
  const cache = getSettingsCache();
  if (cache.byScope.size >= SETTINGS_CACHE_MAX_ENTRIES) {
    const oldestKey = cache.byScope.keys().next().value;
    if (oldestKey) cache.byScope.delete(oldestKey);
  }
  cache.byScope.set(cacheScopeKey(userId, projectId), {
    state,
    expiresAt: Date.now() + SETTINGS_CACHE_TTL_MS,
  });
}

export function invalidateAiSettingsCache(userId?: string, projectId?: string): void {
  const cache = getSettingsCache();
  if (userId && projectId) {
    cache.byScope.delete(cacheScopeKey(userId, projectId));
    cache.tableMissingUntil = 0;
  } else {
    cache.byScope.clear();
    cache.tableMissingUntil = 0;
  }
}

/**
 * Reads customer_message_monitoring from public.ai_settings when deployed.
 * Always fails closed (false) if the setting has not been explicitly enabled.
 * Uses short-TTL scoped caching plus a 5-minute negative cache when the optional
 * ai_settings table is not yet migrated so chat requests avoid wasted roundtrips.
 */
export async function getServerCustomerMessageMonitoring(
  ctx: AuthorizedBusinessContext,
): Promise<ServerAiMonitoringState> {
  const cache = getSettingsCache();
  const now = Date.now();
  if (cache.tableMissingUntil > now) {
    return { customerMessageMonitoring: false, persistedInDatabase: false };
  }

  const key = cacheScopeKey(ctx.user.id, ctx.project.id);
  const cached = cache.byScope.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.state;
  }
  if (cached) {
    cache.byScope.delete(key);
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = ctx.supabase as any;
    const { data, error } = await client
      .from("ai_settings")
      .select("customer_message_monitoring")
      .eq("user_id", ctx.user.id)
      .eq("project_id", ctx.project.id)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        cache.tableMissingUntil = Date.now() + MISSING_TABLE_TTL_MS;
        return { customerMessageMonitoring: false, persistedInDatabase: false };
      }
      console.error("[BuzaidAI] Failed to read ai_settings:", error);
      return { customerMessageMonitoring: false, persistedInDatabase: false };
    }

    const state: ServerAiMonitoringState = {
      customerMessageMonitoring: data?.customer_message_monitoring === true,
      persistedInDatabase: true,
    };
    writeSettingsCache(ctx.user.id, ctx.project.id, state);
    return state;
  } catch {
    return { customerMessageMonitoring: false, persistedInDatabase: false };
  }
}

export async function setServerCustomerMessageMonitoring(
  ctx: AuthorizedBusinessContext,
  enabled: boolean,
): Promise<ServerAiMonitoringState> {
  const cache = getSettingsCache();
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = ctx.supabase as any;
    const { error } = await client.from("ai_settings").upsert(
      {
        user_id: ctx.user.id,
        project_id: ctx.project.id,
        customer_message_monitoring: enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,project_id" },
    );

    if (error) {
      if (isMissingTableError(error)) {
        cache.tableMissingUntil = Date.now() + MISSING_TABLE_TTL_MS;
        return { customerMessageMonitoring: enabled, persistedInDatabase: false };
      }
      console.error("[BuzaidAI] Failed to save ai_settings:", error);
      return { customerMessageMonitoring: enabled, persistedInDatabase: false };
    }

    cache.tableMissingUntil = 0;
    const state: ServerAiMonitoringState = {
      customerMessageMonitoring: enabled,
      persistedInDatabase: true,
    };
    writeSettingsCache(ctx.user.id, ctx.project.id, state);
    return state;
  } catch {
    return { customerMessageMonitoring: enabled, persistedInDatabase: false };
  }
}
