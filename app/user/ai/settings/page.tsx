"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { ArrowLeft, Settings } from "lucide-react";

import AiSettingsSection from "@/components/ai/AiSettingsSection";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import LoadingState from "@/components/ui/LoadingState";

export default function UserAiSettingsPage() {
  const router = useRouter();
  const { project, loadProject } = useUserWorkspace();

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push("/user/ai");
  };

  if (project.status === "idle" || project.status === "loading") {
    return (
      <main className="flex min-h-dvh flex-col bg-slate-50 dark:bg-[#0B1220]">
        <LoadingState
          variant="section"
          label="Loading BuzAid ai settings"
          description="Connecting to your business workspace…"
          className="flex-1"
        />
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-slate-50 dark:bg-[#0B1220]">
      <div className="mx-auto flex min-h-dvh max-w-3xl flex-col bg-white shadow-sm dark:bg-[#111C2E] sm:my-0">
        <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-200 bg-slate-50/95 px-4 py-3 backdrop-blur-sm dark:border-[#253247] dark:bg-[#080F1C]/95 sm:px-6">
          <button
            type="button"
            onClick={handleBack}
            aria-label="Go back"
            className="shrink-0 rounded-full p-2 text-slate-600 transition hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-300 dark:hover:bg-[#253247]"
          >
            <ArrowLeft size={21} aria-hidden="true" />
          </button>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
            <Settings size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-base font-bold text-slate-900 dark:text-white">
              BuzAid ai settings
            </h1>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              Model, response style, and privacy preferences
            </p>
          </div>
        </header>

        <div className="flex-1 p-4 sm:p-6">
          <AiSettingsSection showOpenChatLink />
        </div>
      </div>
    </main>
  );
}
