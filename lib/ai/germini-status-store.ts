import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  GerminiErrorCategory,
  GerminiKeyId,
  GerminiKeyStatus,
} from "@/lib/ai/germini-manager";

/**
 * Optional shared status storage for multi-instance / serverless GERMINI coordination.
 *
 * Strictly stores SAFE operational metadata only:
 *   key_id, status, cooldown_until, timestamps, counters, avg_latency_ms, updated_at.
 * NEVER stores API keys, prefixes, hashes, prompts, or customer records.
 *
 * Fails open with a backoff window so missing migrations or transient DB outages
 * never slow down startup, login, navigation, or AI responses.
 */

export type GerminiSharedSlotMetadata = {
  id: GerminiKeyId;
  status: GerminiKeyStatus;
  cooldownUntil: number;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  lastFailureCategory: GerminiErrorCategory | null;
  successCount: number;
  failureCount: number;
  rateLimitCount: number;
  quotaCount: number;
  avgLatencyMs: number;
  updatedAt: number;
};

export interface GerminiSharedStatusStore {
  readonly enabled: boolean;
  loadAll(): Promise<GerminiSharedSlotMetadata[]>;
  saveAll(entries: GerminiSharedSlotMetadata[]): Promise<boolean>;
}

type StatusRow = {
  key_id: string;
  status: string;
  cooldown_until: string | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  last_failure_category: string | null;
  success_count: number | null;
  failure_count: number | null;
  rate_limit_count: number | null;
  quota_count: number | null;
  avg_latency_ms: number | null;
  updated_at: string | null;
};

const TABLE_NAME = "ai_key_pool_status";
const ERROR_BACKOFF_MS = 5 * 60_000;
const ALLOWED_KEY_IDS = new Set<string>([
  "KEY 1",
  "KEY 2",
  "KEY 3",
  "KEY 4",
  "KEY 5",
  "KEY 6",
  "KEY 7",
]);
const ALLOWED_STATUSES = new Set<string>([
  "healthy",
  "cooldown",
  "recovering",
  "missing",
]);
const ALLOWED_CATEGORIES = new Set<string>([
  "rate_limit",
  "quota",
  "auth_key",
  "provider_transient",
  "timeout",
  "invalid_request",
  "not_configured",
  "unknown",
]);

function parseTimestamp(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

class SupabaseGerminiStatusStore implements GerminiSharedStatusStore {
  private client: SupabaseClient | null = null;
  private backoffUntil = 0;
  private warnedOnce = false;
  public readonly enabled: boolean;

  constructor() {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const apiKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY
    )?.trim();
    this.enabled = Boolean(supabaseUrl && apiKey);
  }

  private getClient(): SupabaseClient | null {
    if (!this.enabled) return null;
    if (Date.now() < this.backoffUntil) return null;
    if (this.client) return this.client;

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const apiKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY
    )?.trim();
    if (!supabaseUrl || !apiKey) return null;

    this.client = createClient(supabaseUrl, apiKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
    return this.client;
  }

  private handleFailure(reason: string): void {
    this.backoffUntil = Date.now() + ERROR_BACKOFF_MS;
    if (!this.warnedOnce) {
      this.warnedOnce = true;
      console.warn("[BuzaidAI] shared_key_pool_store_paused", {
        reason,
        retryAfterMs: ERROR_BACKOFF_MS,
      });
    }
  }

  public async loadAll(): Promise<GerminiSharedSlotMetadata[]> {
    const client = this.getClient();
    if (!client) return [];

    try {
      const { data, error } = await client
        .from(TABLE_NAME)
        .select(
          "key_id,status,cooldown_until,last_success_at,last_failure_at,last_failure_category,success_count,failure_count,rate_limit_count,quota_count,avg_latency_ms,updated_at",
        )
        .limit(7);

      if (error) {
        this.handleFailure(error.code || "load_error");
        return [];
      }

      const rows = (Array.isArray(data) ? data : []) as StatusRow[];
      const result: GerminiSharedSlotMetadata[] = [];

      for (const row of rows) {
        if (!ALLOWED_KEY_IDS.has(row.key_id)) continue;
        if (!ALLOWED_STATUSES.has(row.status)) continue;

        const category =
          row.last_failure_category &&
          ALLOWED_CATEGORIES.has(row.last_failure_category)
            ? (row.last_failure_category as GerminiErrorCategory)
            : null;

        result.push({
          id: row.key_id as GerminiKeyId,
          status: row.status as GerminiKeyStatus,
          cooldownUntil: parseTimestamp(row.cooldown_until) ?? 0,
          lastSuccessAt: parseTimestamp(row.last_success_at),
          lastFailureAt: parseTimestamp(row.last_failure_at),
          lastFailureCategory: category,
          successCount: Math.max(0, Number(row.success_count ?? 0) || 0),
          failureCount: Math.max(0, Number(row.failure_count ?? 0) || 0),
          rateLimitCount: Math.max(0, Number(row.rate_limit_count ?? 0) || 0),
          quotaCount: Math.max(0, Number(row.quota_count ?? 0) || 0),
          avgLatencyMs: Math.max(0, Math.round(Number(row.avg_latency_ms ?? 0) || 0)),
          updatedAt: parseTimestamp(row.updated_at) ?? 0,
        });
      }

      this.warnedOnce = false;
      return result;
    } catch {
      this.handleFailure("load_exception");
      return [];
    }
  }

  public async saveAll(entries: GerminiSharedSlotMetadata[]): Promise<boolean> {
    if (entries.length === 0) return false;
    const client = this.getClient();
    if (!client) return false;

    try {
      const payload = entries.map((entry) => ({
        key_id: entry.id,
        status: entry.status,
        cooldown_until:
          entry.cooldownUntil > 0
            ? new Date(entry.cooldownUntil).toISOString()
            : null,
        last_success_at: entry.lastSuccessAt
          ? new Date(entry.lastSuccessAt).toISOString()
          : null,
        last_failure_at: entry.lastFailureAt
          ? new Date(entry.lastFailureAt).toISOString()
          : null,
        last_failure_category: entry.lastFailureCategory,
        success_count: Math.max(0, Math.round(entry.successCount)),
        failure_count: Math.max(0, Math.round(entry.failureCount)),
        rate_limit_count: Math.max(0, Math.round(entry.rateLimitCount)),
        quota_count: Math.max(0, Math.round(entry.quotaCount)),
        avg_latency_ms: Math.max(0, Math.round(entry.avgLatencyMs)),
        updated_at: new Date(entry.updatedAt || Date.now()).toISOString(),
      }));

      const { error } = await client
        .from(TABLE_NAME)
        .upsert(payload, { onConflict: "key_id" });

      if (error) {
        this.handleFailure(error.code || "save_error");
        return false;
      }

      this.warnedOnce = false;
      return true;
    } catch {
      this.handleFailure("save_exception");
      return false;
    }
  }
}

export function createSupabaseGerminiStatusStore(): GerminiSharedStatusStore {
  return new SupabaseGerminiStatusStore();
}
