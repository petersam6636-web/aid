"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertCircle, RefreshCw, ShieldCheck } from "lucide-react";
import type { GerminiHealthSnapshot } from "@/lib/ai/germini-manager";

const STATUS_STYLES: Record<string, string> = {
  healthy:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30",
  recovering:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30",
  cooldown:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-500/30",
  missing:
    "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700",
};

export default function GerminiPoolMonitor() {
  const [snapshot, setSnapshot] = useState<GerminiHealthSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/ai-health", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error || "Could not load GERMINI status.");
      }
      const data = (await res.json()) as GerminiHealthSnapshot;
      setSnapshot(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load GERMINI status.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadHealth();
    });
    return () => {
      active = false;
    };
  }, [loadHealth]);

  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-[#253247] dark:bg-[#111C2E] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC]">
            <ShieldCheck size={20} className="text-[#2563EB] dark:text-blue-400" aria-hidden="true" />
            GERMINI API Key Pool
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
            Proactive backup readiness and automatic failover across 3 server-side keys (KEY 1–KEY 2 ChatPage, KEY 3 AI Search). Secret values are never shown.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHealth()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-[#EFF6FF] hover:text-[#2563EB] disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {error && (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
          <AlertCircle size={14} aria-hidden="true" />
          {error}
        </p>
      )}

      {snapshot && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-[#253247] dark:bg-[#0B1220]">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Configured / Eligible</p>
              <p className="mt-1 text-lg font-bold text-[#0F172A] dark:text-white">
                {snapshot.configuredKeyCount} / {snapshot.eligibleKeyCount}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-[#253247] dark:bg-[#0B1220]">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Preferred / Backup</p>
              <p className="mt-1 text-sm font-bold text-[#2563EB] dark:text-blue-400">
                {snapshot.preferredKeyId ?? "None"} · {snapshot.nextBackupKeyId ?? "None"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-[#253247] dark:bg-[#0B1220]">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Requests (OK / Fail)</p>
              <p className="mt-1 text-lg font-bold text-[#0F172A] dark:text-white">
                {snapshot.totalRequests}
                <span className="ml-1.5 text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  ({snapshot.successfulRequests}/{snapshot.failedRequests})
                </span>
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-[#253247] dark:bg-[#0B1220]">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Switches / Avg ms</p>
              <p className="mt-1 flex items-center gap-1.5 text-lg font-bold text-[#0F172A] dark:text-white">
                <Activity size={14} className="text-[#2563EB] dark:text-blue-400" aria-hidden="true" />
                {snapshot.keySwitches}
                <span className="text-xs font-medium text-[#64748B] dark:text-[#94A3B8]">
                  · {snapshot.avgResponseTimeMs}ms
                </span>
              </p>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#253247] dark:bg-[#0B1220]/70">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Avg First Token (TTFT)</p>
              <p className="mt-1 text-base font-bold text-[#0F172A] dark:text-white">
                {snapshot.avgTtftMs > 0 ? `${snapshot.avgTtftMs}ms` : "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#253247] dark:bg-[#0B1220]/70">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Avg Tool Latency</p>
              <p className="mt-1 text-base font-bold text-[#0F172A] dark:text-white">
                {snapshot.avgToolMs > 0 ? `${snapshot.avgToolMs}ms` : "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#253247] dark:bg-[#0B1220]/70">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Avg Failover Switch</p>
              <p className="mt-1 text-base font-bold text-[#0F172A] dark:text-white">
                {snapshot.avgFailoverMs > 0 ? `${snapshot.avgFailoverMs}ms` : "—"}
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 dark:border-[#253247] dark:bg-[#0B1220]/70">
              <p className="text-[11px] font-medium text-[#64748B] dark:text-[#94A3B8]">Streamed Replies</p>
              <p className="mt-1 text-base font-bold text-[#2563EB] dark:text-blue-400">
                {snapshot.streamingRequests ?? 0}
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
            {snapshot.featureMetrics &&
              (
                [
                  ["business_chat", "BuzAid AI Chat"],
                  ["ai_search", "AI Search"],
                  ["message_alert", "Message Alerts"],
                ] as const
              ).map(([key, label]) => {
                const metric = snapshot.featureMetrics[key];
                return (
                  <span
                    key={key}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300"
                  >
                    <span className="font-semibold text-[#0F172A] dark:text-white">{label}:</span>
                    <span>{metric?.requests ?? 0} req</span>
                    <span className="text-[#64748B] dark:text-[#94A3B8]">
                      ({metric?.avgLatencyMs ? `${metric.avgLatencyMs}ms avg` : "—"})
                    </span>
                  </span>
                );
              })}
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300">
              <span className="font-semibold text-[#0F172A] dark:text-white">Key Select:</span>
              <span>
                {snapshot.keySelectionSamples > 0
                  ? `${snapshot.avgKeySelectionUs.toFixed(1)}µs avg`
                  : "—"}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300">
              <span className="font-semibold text-[#0F172A] dark:text-white">Background Init:</span>
              <span>
                {snapshot.initialized ? "Ready" : "Pending"} · {snapshot.prewarmedClientCount} warm
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1 text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300">
              <span className="font-semibold text-[#0F172A] dark:text-white">Shared Sync:</span>
              <span className="capitalize">{snapshot.sharedStorageStatus}</span>
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[#64748B] dark:border-[#253247] dark:text-[#94A3B8]">
                  <th className="pb-2 font-semibold">Key ID</th>
                  <th className="pb-2 font-semibold">Status</th>
                  <th className="pb-2 font-semibold">Role</th>
                  <th className="pb-2 font-semibold">OK / Fail</th>
                  <th className="pb-2 font-semibold">429 / Quota</th>
                  <th className="pb-2 font-semibold">Avg Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#253247]/70">
                {snapshot.keys.map((key) => (
                  <tr key={key.id}>
                    <td className="py-2.5 font-semibold text-[#0F172A] dark:text-white">
                      {key.id}
                    </td>
                    <td className="py-2.5">
                      <span
                        className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-semibold capitalize ${
                          STATUS_STYLES[key.status] ?? STATUS_STYLES.missing
                        }`}
                      >
                        {key.status}
                        {key.status === "cooldown" && key.cooldownRemainingSeconds > 0
                          ? ` (${key.cooldownRemainingSeconds}s)`
                          : ""}
                      </span>
                    </td>
                    <td className="py-2.5 text-[#64748B] dark:text-[#94A3B8]">
                      {key.id === "KEY 3"
                        ? key.configured
                          ? "AI Search only"
                          : "AI Search (not set)"
                        : key.preferred
                          ? "ChatPage primary"
                          : key.nextBackup
                            ? "ChatPage backup"
                            : key.configured
                              ? "ChatPage standby"
                              : "Not set"}
                    </td>
                    <td className="py-2.5 text-[#0F172A] dark:text-slate-200">
                      {key.successCount} / {key.failureCount}
                    </td>
                    <td className="py-2.5 text-[#0F172A] dark:text-slate-200">
                      {key.rateLimitCount} / {key.quotaCount}
                    </td>
                    <td className="py-2.5 text-[#64748B] dark:text-[#94A3B8]">
                      {key.avgLatencyMs > 0 ? `${key.avgLatencyMs}ms` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
