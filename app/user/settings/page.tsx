"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  LogOut,
  Monitor,
  Moon,
  QrCode,
  Share2,
  Sun,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { useApp } from "@/lib/useApp";
import type { ThemePreference } from "@/lib/appContext";
import { createClient } from "@/lib/supabase/client";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import ChatPreferencesSettings from "@/components/chat/ChatPreferencesSettings";

const themeOptions: {
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "Auto", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
];

export default function UserSettingsPage() {
  const { theme, setTheme } = useApp();
  const { project, loadProject } = useUserWorkspace();
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [shareFeedback, setShareFeedback] = useState("");
  const [shareError, setShareError] = useState("");

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const generateBusinessQr = () => {
    if (!project.data?.id) {
      setShareError(
        project.error ?? "Your business link is not available yet. Try again shortly.",
      );
      return;
    }

    const url = new URL(
      `/registercustomer/${encodeURIComponent(project.data.id)}`,
      window.location.origin,
    ).toString();
    setShareUrl(url);
    setShareFeedback("");
    setShareError("");
  };

  const copyBusinessLink = async () => {
    if (!shareUrl) return;

    setShareFeedback("");
    setShareError("");
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareFeedback("Business link copied.");
    } catch (error) {
      setShareError(
        error instanceof Error
          ? `Could not copy the business link: ${error.message}`
          : "Could not copy the business link.",
      );
    }
  };

  const shareBusinessLink = async () => {
    if (!shareUrl) return;

    setShareFeedback("");
    setShareError("");
    if (typeof navigator.share !== "function") {
      await copyBusinessLink();
      return;
    }

    try {
      await navigator.share({
        title: project.data?.business_name ?? "Visit our business",
        text: `Visit ${project.data?.business_name ?? "our business"} on Buzaid.`,
        url: shareUrl,
      });
      setShareFeedback("Business link ready to share.");
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      setShareError(
        error instanceof Error
          ? `Could not share the business link: ${error.message}`
          : "Could not share the business link.",
      );
    }
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;

    setIsSigningOut(true);
    setSignOutError("");

    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;

      router.replace("/register");
      router.refresh();
    } catch (error) {
      setSignOutError(
        error instanceof Error ? error.message : "The sign-out request failed.",
      );
      setIsSigningOut(false);
    }
  };

  return (
    <main className="px-2.5 py-5 sm:px-4 lg:px-6">
      <section className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-[#111C2E] sm:p-6">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
          Manage your appearance and business account session.
        </p>

        <section
          aria-labelledby="appearance-heading"
          className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700"
        >
          <h2
            id="appearance-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            Appearance
          </h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Choose light or dark mode, or follow your device setting.
          </p>
          <div
            className="mt-4 grid grid-cols-3 gap-2"
            role="group"
            aria-label="Theme preference"
          >
            {themeOptions.map(({ value, label, icon: Icon }) => {
              const isSelected = theme === value;

              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setTheme(value)}
                  className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                    isSelected
                      ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-200"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  }`}
                >
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </button>
              );
            })}
          </div>
        </section>

        <section
          aria-labelledby="share-business-heading"
          className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <QrCode size={19} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="share-business-heading"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Share business
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Let customers open your business page and join your queue.
              </p>
            </div>
          </div>

          {project.status === "loading" || project.status === "idle" ? (
            <p role="status" className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Loading your business…
            </p>
          ) : project.status === "error" || !project.data ? (
            <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-300">
              {project.error ?? "Your business could not be loaded."}
            </p>
          ) : (
            <>
              <button
                type="button"
                onClick={generateBusinessQr}
                className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E]"
              >
                <QrCode size={16} aria-hidden="true" />
                {shareUrl ? "Refresh QR code" : "Generate QR code"}
              </button>

              {shareUrl && (
                <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/50">
                  <div className="mx-auto flex w-fit flex-col items-center rounded-xl bg-white p-3 shadow-sm">
                    <QRCodeSVG
                      value={shareUrl}
                      size={176}
                      level="M"
                      marginSize={2}
                      title={`QR code for ${project.data.business_name}`}
                    />
                  </div>
                  <p className="mx-auto mt-3 max-w-md break-all text-center text-xs text-slate-500 dark:text-slate-400">
                    {shareUrl}
                  </p>
                  <div className="mt-4 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void copyBusinessLink()}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      {shareFeedback === "Business link copied." ? (
                        <Check size={16} aria-hidden="true" />
                      ) : (
                        <Copy size={16} aria-hidden="true" />
                      )}
                      Copy link
                    </button>
                    <button
                      type="button"
                      onClick={() => void shareBusinessLink()}
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-3.5 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <Share2 size={16} aria-hidden="true" />
                      Share
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {shareFeedback && (
            <p role="status" className="mt-3 text-sm text-green-700 dark:text-green-400">
              {shareFeedback}
            </p>
          )}
          {shareError && (
            <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">
              {shareError}
            </p>
          )}
        </section>

        <ChatPreferencesSettings />

        {signOutError && (
          <p
            role="alert"
            className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300"
          >
            Could not sign out: {signOutError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          <LogOut size={16} />
          {isSigningOut ? "Signing out..." : "Sign out"}
        </button>
      </section>
    </main>
  );
}
