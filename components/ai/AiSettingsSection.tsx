"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  History,
  Loader2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";

import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import CustomerMessageMonitoringToggle from "@/components/ai/CustomerMessageMonitoringToggle";
import {
  ALLOWED_AI_MODELS,
  DEFAULT_AI_SETTINGS,
  clearStoredAiHistory,
  readStoredAiSettings,
  writeStoredAiSettings,
  type AiResponseStyle,
  type AiSettings,
  type AiStatusResponse,
  type AllowedAiModel,
} from "@/lib/ai/config";

const RESPONSE_STYLES: Array<{
  id: AiResponseStyle;
  label: string;
  description: string;
}> = [
  { id: "concise", label: "Concise", description: "Quick key figures" },
  { id: "balanced", label: "Balanced", description: "Clear summary" },
  { id: "detailed", label: "Detailed", description: "Deep insights" },
];

export default function AiSettingsSection({
  showOpenChatLink = true,
}: {
  showOpenChatLink?: boolean;
}) {
  const { project } = useUserWorkspace();
  const userId = project.data?.user_id ?? "";
  const projectId = project.data?.id ?? "";

  const [settings, setSettings] = useState<AiSettings>(DEFAULT_AI_SETTINGS);
  const [status, setStatus] = useState<AiStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [historyCleared, setHistoryCleared] = useState(false);

  useEffect(() => {
    if (!userId || !projectId) return;
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setSettings(readStoredAiSettings(userId, projectId));
      }
    });
    return () => {
      active = false;
    };
  }, [projectId, userId]);

  useEffect(() => {
    if (!projectId) return;
    let active = true;
    const loadStatus = async () => {
      try {
        const response = await fetch("/api/ai/status", {
          method: "GET",
          cache: "no-store",
        });
        if (!response.ok) {
          if (active) setStatus(null);
          return;
        }
        const data = (await response.json()) as AiStatusResponse;
        if (active) setStatus(data);
      } catch {
        if (active) setStatus(null);
      } finally {
        if (active) setStatusLoading(false);
      }
    };
    void loadStatus();
    return () => {
      active = false;
    };
  }, [projectId]);

  const updateSettings = (patch: Partial<AiSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    if (userId && projectId) {
      writeStoredAiSettings(userId, projectId, next);
      if (patch.saveHistory === false) {
        clearStoredAiHistory(userId, projectId);
      }
    }
  };

  const handleClearHistory = () => {
    if (!userId || !projectId) return;
    clearStoredAiHistory(userId, projectId);
    setHistoryCleared(true);
    window.setTimeout(() => setHistoryCleared(false), 2000);
  };

  return (
    <div className="space-y-4">
      {/* Group 1: Assistant */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-[#253247] dark:bg-[#0B1220]">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-[#253247]">
          <Sparkles size={14} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Assistant
          </h3>
        </div>
        <div className="divide-y divide-slate-200/70 dark:divide-[#253247]">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Connection status
              </p>
              {statusLoading ? (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 size={13} className="animate-spin text-blue-600" aria-hidden="true" />
                  Checking server configuration…
                </p>
              ) : status?.configured ? (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 size={14} aria-hidden="true" />
                  Connected and ready
                </p>
              ) : (
                <p className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <AlertCircle size={14} aria-hidden="true" />
                  Awaiting server environment key
                </p>
              )}
            </div>

            {showOpenChatLink && (
              <Link
                href="/user/ai"
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <Sparkles size={14} aria-hidden="true" />
                Open BuzAid ai
              </Link>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Enable BuzAid ai
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Turn the assistant on or pause it for this business workspace.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.enabled}
              aria-label="Enable BuzAid ai"
              onClick={() => updateSettings({ enabled: !settings.enabled })}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                settings.enabled ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  settings.enabled ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="px-4 py-3.5">
            <CustomerMessageMonitoringToggle />
          </div>
        </div>
      </section>

      {/* Group 2: Model & Response */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-[#253247] dark:bg-[#0B1220]">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-[#253247]">
          <Cpu size={14} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Model &amp; response
          </h3>
        </div>
        <div className="space-y-4 px-4 py-3.5">
          <div>
            <label
              htmlFor="buzaid-ai-model"
              className="block text-sm font-semibold text-slate-900 dark:text-white"
            >
              Assistant model
            </label>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Choose the speed and reasoning balance for your business questions.
            </p>
            <select
              id="buzaid-ai-model"
              value={settings.model}
              onChange={(event) =>
                updateSettings({ model: event.target.value as AllowedAiModel })
              }
              className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-[#253247] dark:bg-[#111C2E] dark:text-white"
            >
              {ALLOWED_AI_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label} — {model.description}
                </option>
              ))}
            </select>
          </div>

          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Response style
            </p>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {RESPONSE_STYLES.map((style) => {
                const active = settings.responseStyle === style.id;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => updateSettings({ responseStyle: style.id })}
                    className={`rounded-xl border px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                      active
                        ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-500/15 dark:text-blue-300"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
                    }`}
                  >
                    <span className="block text-xs font-semibold">{style.label}</span>
                    <span className="mt-0.5 block text-[11px] opacity-80">
                      {style.description}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Group 3: Privacy & History */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-[#253247] dark:bg-[#0B1220]">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-[#253247]">
          <History size={14} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Privacy &amp; history
          </h3>
        </div>
        <div className="divide-y divide-slate-200/70 dark:divide-[#253247]">
          <div className="flex items-center justify-between gap-4 px-4 py-3.5">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Save chat history on this device
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Stored strictly per signed-in business account in this browser.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.saveHistory}
              aria-label="Save conversation history"
              onClick={() => updateSettings({ saveHistory: !settings.saveHistory })}
              className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                settings.saveHistory ? "bg-blue-600" : "bg-slate-300 dark:bg-slate-700"
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                  settings.saveHistory ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Clear saved chats
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Remove stored BuzAid ai conversations from this browser.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClearHistory}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
            >
              <Trash2 size={13} aria-hidden="true" />
              {historyCleared ? "Cleared" : "Clear history"}
            </button>
          </div>
        </div>
      </section>

      {/* Group 4: Server Configuration Notice (no API key input UI) */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50/70 dark:border-[#253247] dark:bg-[#0B1220]">
        <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-2.5 dark:border-[#253247]">
          <ShieldCheck size={14} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
            Security &amp; server setup
          </h3>
        </div>
        <p className="px-4 py-3.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          For security, BuzAid ai reads{" "}
          <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] dark:bg-[#111C2E]">
            XAI_API_KEY
          </code>{" "}
          (and optional{" "}
          <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] dark:bg-[#111C2E]">
            XAI_MODEL
          </code>
          ) strictly from your server environment variables for the chat assistant, while AI Search continues to use{" "}
          <code className="rounded bg-white px-1 py-0.5 font-mono text-[11px] dark:bg-[#111C2E]">
            GERMINI_API_KEY
          </code>
          . Secret keys are never stored in browser storage or regular database tables.
        </p>
      </section>
    </div>
  );
}
