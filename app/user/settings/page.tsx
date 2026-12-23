"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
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
import EnableNotifications from "@/components/EnableNotifications";

const themeOptions: {
  value: ThemePreference;
  label: string;
  icon: typeof Sun;
}[] = [
  { value: "light", label: "Light", icon: Sun },
  { value: "system", label: "Auto", icon: Monitor },
  { value: "dark", label: "Dark", icon: Moon },
];

const cardClass =
  "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-[#111C2E]";

function MiniScreen({ dark }: { dark: boolean }) {
  const line = dark ? "bg-slate-600" : "bg-slate-300";
  return (
    <span
      className={`absolute inset-0 flex flex-col gap-1.5 p-2 ${
        dark ? "bg-[#0B1220]" : "bg-slate-100"
      }`}
    >
      <span className={`h-1.5 w-1/2 rounded-full ${line}`} />
      <span
        className={`flex flex-1 flex-col gap-1.5 rounded-lg p-2 ${
          dark ? "bg-[#1B2A44]" : "bg-white"
        }`}
      >
        <span className="h-1.5 w-3/4 rounded-full bg-blue-500" />
        <span className={`h-1.5 w-1/2 rounded-full ${line}`} />
      </span>
    </span>
  );
}

function SettingsSection({
  id,
  title,
  description,
  children,
}: {
  id: string;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-3 py-5 sm:py-6 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-6"
    >
      <div>
        <h2 id={id} className="text-sm font-semibold text-slate-900 dark:text-white">
          {title}
        </h2>
        <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
          {description}
        </p>
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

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
    <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
      <div className="mx-auto max-w-6xl">
        <header className="pb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Manage your business, preferences and account.
          </p>
        </header>

        <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          <SettingsSection
            id="share-business-heading"
            title="Business page"
            description="Let customers find you with a link or QR code."
          >
            <div className={`${cardClass} p-4 sm:p-5`}>
              {project.status === "loading" || project.status === "idle" ? (
                <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
                  Loading your business…
                </p>
              ) : project.status === "error" || !project.data ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="alert" className="text-sm text-red-600 dark:text-red-300">
                    {project.error ?? "Your business could not be loaded."}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadProject(true)}
                    className="min-h-10 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                    <QrCode size={20} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {project.data.business_name}
                    </p>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Customers can scan to join your queue.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openBusinessShare}
                    className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 sm:w-auto"
                  >
                    <Share2 size={16} aria-hidden="true" />
                    Share business
                  </button>
                </div>
              )}

              {shareError && !isShareOpen && (
                <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">
                  {shareError}
                </p>
              )}
            </div>
          </SettingsSection>

          <SettingsSection
            id="appearance-heading"
            title="Appearance"
            description="Choose a theme, or follow your device setting."
          >
            <div className={`${cardClass} flex flex-col gap-3 p-4 sm:p-5`}>
              <p className="text-sm font-medium text-slate-900 dark:text-white">Theme</p>
              <div
                role="group"
                aria-label="Theme preference"
                className="grid grid-cols-3 gap-3"
              >
                {themeOptions.map(({ value, label, icon: Icon }) => {
                  const isSelected = theme === value;

                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setTheme(value)}
                      className={`relative rounded-xl border-2 p-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                        isSelected
                          ? "border-blue-600 bg-blue-50 dark:border-blue-400 dark:bg-blue-500/10"
                          : "border-slate-200 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-[#111C2E]"
                      }`}
                    >
                      <span aria-hidden="true" className="relative block aspect-[4/3] overflow-hidden rounded-lg">
                        <MiniScreen dark={value === "dark"} />
                        {value === "system" && (
                          <span
                            className="absolute inset-0"
                            style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}
                          >
                            <MiniScreen dark />
                          </span>
                        )}
                      </span>
                      <span className="flex items-center justify-center gap-1.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        <Icon size={14} aria-hidden="true" />
                        {label}
                      </span>
                      {isSelected && (
                        <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-white">
                          <Check size={12} strokeWidth={3} aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </SettingsSection>

          <SettingsSection
            id="chat-settings-heading"
            title="Chat"
            description="Control how chat works for your account."
          >
            <div className={`${cardClass} p-4 sm:p-5`}>
              <ChatPreferencesSettings />
              <div className="mt-3 border-t border-slate-200 pt-4 dark:border-slate-700">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Push notifications
                </p>
                <p className="mt-1 mb-3 text-sm text-slate-500 dark:text-slate-400">
                  Receive device alerts for new chat and announcement messages.
                </p>
                <EnableNotifications />
              </div>
            </div>
          </SettingsSection>

          <SettingsSection
            id="account-heading"
            title="Account"
            description="Manage your sign-in session."
          >
            <div className={`${cardClass} p-4 sm:p-5`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Sign out of your business account.
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isSigningOut}
                  className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-red-600 transition hover:border-red-200 hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:text-red-300 dark:hover:bg-red-500/10"
                >
                  <LogOut size={16} aria-hidden="true" />
                  {isSigningOut ? "Signing out..." : "Sign out"}
                </button>
              </div>
              {signOutError && (
                <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">
                  Could not sign out: {signOutError}
                </p>
              )}
            </div>
          </SettingsSection>
        </div>
      </div>

      {isShareOpen && shareUrl && project.data && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setIsShareOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="business-share-title"
            className={`${cardClass} max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto p-5 shadow-2xl`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="business-share-title" className="text-base font-semibold text-slate-900 dark:text-white">
                  Share {project.data.business_name}
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Scan to view this business and join its queue.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsShareOpen(false)}
                aria-label="Close share business dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div
              ref={qrContainerRef}
              className="mx-auto mt-5 w-fit rounded-xl border border-slate-200 bg-white p-3"
            >
              <QRCodeSVG
                value={shareUrl}
                size={192}
                className="h-[min(48vw,12rem)] w-[min(48vw,12rem)]"
                level="M"
                marginSize={3}
                title={`QR code for ${project.data.business_name}`}
              />
            </div>

            <div className="mt-5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1 pl-3 dark:border-slate-700 dark:bg-slate-900">
              <p title={shareUrl} className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400">
                {shareUrl}
              </p>
              <button
                type="button"
                onClick={() => void copyBusinessLink()}
                className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {shareFeedback === "Business link copied." ? (
                  <Check size={15} aria-hidden="true" />
                ) : (
                  <Copy size={15} aria-hidden="true" />
                )}
                Copy
              </button>
            </div>

            <button
              type="button"
              onClick={downloadA4QrSheet}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
            >
              <Download size={16} aria-hidden="true" />
              Download A4 QR sheet
            </button>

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
          </section>
        </div>
      )}
    </main>
  );
}