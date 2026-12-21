"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  Download,
  LogOut,
  Monitor,
  Moon,
  QrCode,
  Share2,
  Sun,
  X,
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
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const [shareError, setShareError] = useState("");
  const qrContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const openBusinessShare = () => {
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
    setIsShareOpen(true);
  };

  useEffect(() => {
    if (!isShareOpen) return;

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsShareOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [isShareOpen]);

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

  const downloadA4QrSheet = () => {
    const qrSvg = qrContainerRef.current?.querySelector("svg");
    if (!qrSvg || !shareUrl) {
      setShareError("The QR code is not ready to download yet.");
      return;
    }

    try {
      const qrSize = qrSvg.viewBox.baseVal.width;
      if (!qrSize) throw new Error("The QR code has no printable dimensions.");

      const printedQrSize = 172;
      const offsetX = (210 - printedQrSize) / 2;
      const offsetY = (297 - printedQrSize) / 2;
      const svgDocument = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297">',
        '<rect width="210" height="297" fill="#ffffff"/>',
        `<g transform="translate(${offsetX} ${offsetY}) scale(${printedQrSize / qrSize})">${qrSvg.innerHTML}</g>`,
        "</svg>",
      ].join("");
      const objectUrl = URL.createObjectURL(
        new Blob([svgDocument], { type: "image/svg+xml;charset=utf-8" }),
      );
      const link = document.createElement("a");
      const businessFileName =
        project.data?.business_name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "buzaid-business";
      link.href = objectUrl;
      link.download = `${businessFileName}-qr-a4.svg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
      setShareFeedback("A4 QR sheet downloaded.");
      setShareError("");
    } catch (error) {
      setShareError(
        error instanceof Error
          ? `Could not download the A4 QR sheet: ${error.message}`
          : "Could not download the A4 QR sheet.",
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
                Share your business page with a QR code or a link.
              </p>
            </div>
          </div>

          {project.status === "loading" || project.status === "idle" ? (
            <p role="status" className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              Loading your business…
            </p>
          ) : project.status === "error" || !project.data ? (
            <div className="mt-4">
              <p role="alert" className="text-sm text-red-600 dark:text-red-300">
                {project.error ?? "Your business could not be loaded."}
              </p>
              <button
                type="button"
                onClick={() => void loadProject(true)}
                className="mt-2 text-sm font-semibold text-blue-700 underline underline-offset-2 dark:text-blue-300"
              >
                Try again
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={openBusinessShare}
              className="mt-4 flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-left transition hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-900/50 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/10"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white">
                <QrCode size={18} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                  Share business
                </span>
                <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">
                  {project.data.business_name}
                </span>
              </span>
              <Share2 size={17} className="shrink-0 text-blue-700 dark:text-blue-300" />
            </button>
          )}

          {shareError && !isShareOpen && (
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

      {isShareOpen && shareUrl && project.data && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-blue-950/75 p-4 backdrop-blur-md"
          onClick={() => setIsShareOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="business-share-title"
            className="w-full max-w-lg overflow-hidden rounded-3xl border border-white/30 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-blue-700 to-blue-900 px-5 py-5 text-white sm:px-7">
              <div className="pointer-events-none absolute -right-8 -top-14 h-40 w-40 rounded-full border-[18px] border-white/10" />
              <div className="relative flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-blue-100">
                    Buzaid business
                  </p>
                  <h2 id="business-share-title" className="mt-1 text-xl font-bold">
                    Share {project.data.business_name}
                  </h2>
                  <p className="mt-1 text-sm text-blue-100">
                    Scan to view this business and join its queue.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsShareOpen(false)}
                  aria-label="Close share business dialog"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <X size={18} />
                </button>
              </div>
            </header>

            <div className="p-5 sm:p-7">
              <div
                ref={qrContainerRef}
                className="mx-auto flex w-fit items-center justify-center rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"
              >
                <QRCodeSVG
                  value={shareUrl}
                  size={216}
                  level="M"
                  marginSize={3}
                  title={`QR code for ${project.data.business_name}`}
                />
              </div>
              <p className="mx-auto mt-3 max-w-sm break-all text-center text-xs text-slate-500 dark:text-slate-400">
                {shareUrl}
              </p>

              <div className="mt-5 grid gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => void copyBusinessLink()}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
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
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Share2 size={16} aria-hidden="true" />
                  Share link
                </button>
                <button
                  type="button"
                  onClick={downloadA4QrSheet}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-3 text-sm font-semibold text-white transition hover:bg-blue-700"
                >
                  <Download size={16} aria-hidden="true" />
                  Download A4
                </button>
              </div>
              <p className="mt-3 text-center text-xs text-slate-500 dark:text-slate-400">
                The A4 sheet has a large QR code centered for printing and display.
              </p>
              {shareFeedback && (
                <p role="status" className="mt-3 text-center text-sm text-green-700 dark:text-green-400">
                  {shareFeedback}
                </p>
              )}
              {shareError && (
                <p role="alert" className="mt-3 text-center text-sm text-red-600 dark:text-red-300">
                  {shareError}
                </p>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
