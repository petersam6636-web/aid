"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  BellRing,
  Check,
  Code2,
  Copy,
  Download,
  Lock,
  LogOut,
  MessageSquare,
  Monitor,
  Palette,
  QrCode,
  Share2,
  ShieldCheck,
  Smartphone,
  Store,
  Unlock,
  UserRound,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";

import { createClient } from "@/lib/supabase/client";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import ThemeSwitcher from "@/components/ThemeSwitcher";
import ChatPreferencesSettings from "@/components/chat/ChatPreferencesSettings";
import EnableNotifications from "@/components/EnableNotifications";
import PWAInstallCard from "@/components/pwa/PWAInstallCard";
import { AboutDeveloperCard } from "@/components/shared/AboutDeveloperModal";
import ProfileSettingsCard from "@/components/profile/ProfileSettingsCard";
import { downloadCenteredA4QrSheet } from "@/lib/queue/download-a4-qr";
import {
  clearShareQueueLock,
  saveShareQueueLock,
} from "@/lib/queue/share-queue-lock";

const cardClass =
  "rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-[#253247] dark:bg-[#111C2E]";

const navSections = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "business", label: "Business", icon: Store },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "messaging", label: "Messaging", icon: MessageSquare },
  { id: "notifications", label: "Notifications", icon: BellRing },
  { id: "app", label: "Install app", icon: Smartphone },
  { id: "developer", label: "Developer", icon: Code2 },
  { id: "account", label: "Account", icon: ShieldCheck },
] as const;

function SettingsCard({
  id,
  headingId,
  icon: Icon,
  iconTone = "blue",
  title,
  description,
  children,
}: {
  id: string;
  headingId: string;
  icon: typeof Store;
  iconTone?: "blue" | "danger";
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={`${cardClass} scroll-mt-24 overflow-hidden`}
    >
      <div className="flex items-start gap-3.5 border-b border-slate-100 px-5 py-4 dark:border-[#253247] sm:px-6">
        <span
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
            iconTone === "danger"
              ? "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400"
              : "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400"
          }`}
        >
          <Icon size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id={headingId}
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {description}
          </p>
        </div>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

export default function UserSettingsPage() {
  const { project, loadProject } = useUserWorkspace();
  const router = useRouter();
  const [activeSection, setActiveSection] = useState<string>("profile");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [copiedInline, setCopiedInline] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareFeedback, setShareFeedback] = useState("");
  const [shareError, setShareError] = useState("");
  const qrContainerRef = useRef<HTMLDivElement>(null);

  // Share queue display lock modal state
  const [shareQueueStep, setShareQueueStep] = useState<"closed" | "choose" | "password">("closed");
  const [lockPassword, setLockPassword] = useState("");
  const [lockPasswordConfirm, setLockPasswordConfirm] = useState("");
  const [lockError, setLockError] = useState("");
  const [lockBusy, setLockBusy] = useState(false);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const buildShareUrl = () => {
    if (!project.data?.id || typeof window === "undefined") return "";
    return new URL(
      `/registercustomer/${encodeURIComponent(project.data.id)}`,
      window.location.origin,
    ).toString();
  };

  const openBusinessShare = () => {
    if (!project.data?.id) {
      setShareError(
        project.error ?? "Your business link is not available yet. Try again shortly.",
      );
      return;
    }

    setShareUrl(buildShareUrl());
    setShareFeedback("");
    setShareError("");
    setIsShareOpen(true);
  };

  const copyInlineLink = async () => {
    const url = buildShareUrl();
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInline(true);
      window.setTimeout(() => setCopiedInline(false), 2_000);
    } catch {
      openBusinessShare();
    }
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
    if (!shareUrl) {
      setShareError("The QR code is not ready to download yet.");
      return;
    }

    try {
      downloadCenteredA4QrSheet({
        container: qrContainerRef.current,
        fileName: `${project.data?.business_name || "buzaid-business"}-qr-a4`,
      });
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

  const openShareQueuePrompt = () => {
    if (!project.data?.id) {
      setShareError(
        project.error ?? "Your business queue is not available yet. Try again shortly.",
      );
      return;
    }
    setLockPassword("");
    setLockPasswordConfirm("");
    setLockError("");
    setShareQueueStep("choose");
  };

  const openShareQueueUnlocked = () => {
    if (!project.data?.id) return;
    clearShareQueueLock(project.data.id);
    setShareQueueStep("closed");
    router.push(`/share-queue/${encodeURIComponent(project.data.id)}`);
  };

  const handleSaveQueueLockAndOpen = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!project.data?.id || lockBusy) return;
    if (lockPassword.length < 4) {
      setLockError("Use a password with at least 4 characters.");
      return;
    }
    if (lockPassword !== lockPasswordConfirm) {
      setLockError("Passwords do not match.");
      return;
    }
    setLockBusy(true);
    setLockError("");
    try {
      await saveShareQueueLock(project.data.id, lockPassword);
      const targetProjectId = project.data.id;
      setShareQueueStep("closed");
      setLockPassword("");
      setLockPasswordConfirm("");
      router.push(`/share-queue/${encodeURIComponent(targetProjectId)}`);
    } catch {
      setLockError("Could not save the lock password in this browser.");
    } finally {
      setLockBusy(false);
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

  useEffect(() => {
    const sectionIds = navSections.map((section) => section.id);
    const elements = sectionIds
      .map((id) => document.getElementById(id))
      .filter((element): element is HTMLElement => Boolean(element));
    if (elements.length === 0) return;

    let frameId: number | null = null;
    const updateActiveFromScroll = () => {
      const scrollPosition = window.scrollY;
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;

      if (maxScroll > 0 && scrollPosition >= maxScroll - 24) {
        setActiveSection(sectionIds[sectionIds.length - 1]);
        return;
      }

      const activationLine = 140;
      let nextActive: string = sectionIds[0];
      for (const element of elements) {
        const top = element.getBoundingClientRect().top;
        if (top <= activationLine) {
          nextActive = element.id;
        }
      }
      setActiveSection(nextActive);
    };

    const scheduleUpdate = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        updateActiveFromScroll();
      });
    };

    const observer = new IntersectionObserver(scheduleUpdate, {
      rootMargin: "-15% 0px -60% 0px",
      threshold: [0, 0.25, 0.5, 0.75, 1],
    });
    elements.forEach((element) => observer.observe(element));
    window.addEventListener("scroll", scheduleUpdate, { passive: true });
    window.addEventListener("resize", scheduleUpdate, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, []);

  const jumpToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const element = document.getElementById(sectionId);
    element?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <div className="mx-auto max-w-5xl">
        {/* Page Header */}
        <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200/80 pb-6 dark:border-[#253247]">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
              Settings
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Manage your business link, theme, messaging, alerts and account.
            </p>
          </div>
          {project.data?.business_name && (
            <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-sm dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200">
              <span className="h-2 w-2 rounded-full bg-green-500" aria-hidden="true" />
              <span className="max-w-[200px] truncate">{project.data.business_name}</span>
            </div>
          )}
        </header>

        {/* Mobile Quick Section Tabs */}
        <nav
          aria-label="Settings sections"
          className="scrollbar-hide mt-5 flex gap-2 overflow-x-auto pb-1 lg:hidden"
        >
          {navSections.map(({ id, label, icon: Icon }) => {
            const isActive = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => jumpToSection(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  isActive
                    ? "bg-blue-600 text-white shadow-sm shadow-blue-600/20"
                    : "border border-slate-200 bg-white text-slate-600 hover:text-slate-900 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300"
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </nav>

        {/* Two-column SaaS Layout */}
        <div className="mt-6 grid gap-6 lg:mt-8 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-8">
          {/* Desktop Sticky Sidebar Nav */}
          <aside className="hidden lg:block">
            <nav
              aria-label="Settings navigation"
              className="sticky top-24 space-y-1"
            >
              {navSections.map(({ id, label, icon: Icon }) => {
                const isActive = activeSection === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => jumpToSection(id)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-blue-50 font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-[#111C2E] dark:hover:text-slate-100"
                    }`}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Settings Stack */}
          <div className="min-w-0 space-y-6">
            {/* Profile & Contact */}
            <SettingsCard
              id="profile"
              headingId="profile-settings-heading"
              icon={UserRound}
              title="Profile & contact"
              description="Update your profile photo, display name and phone number shown in chats."
            >
              <ProfileSettingsCard embedded />
            </SettingsCard>

            {/* Business Page & QR */}
            <SettingsCard
              id="business"
              headingId="share-business-heading"
              icon={QrCode}
              title="Business page & QR code"
              description="Share a direct link or printable QR sheet so customers can join your queue."
            >
              {project.status === "loading" || project.status === "idle" ? (
                <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
                  Loading your business details…
                </p>
              ) : project.status === "error" || !project.data ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p role="alert" className="text-sm text-red-600 dark:text-red-300">
                    {project.error ?? "Your business could not be loaded."}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadProject(true)}
                    className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46]"
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#253247] dark:bg-[#0B1220] sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Public queue link
                      </p>
                      <p className="mt-1 truncate font-mono text-xs text-slate-700 dark:text-slate-300">
                        /registercustomer/{project.data.id}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyInlineLink()}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
                      >
                        {copiedInline ? (
                          <Check size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                        ) : (
                          <Copy size={14} aria-hidden="true" />
                        )}
                        {copiedInline ? "Copied" : "Copy link"}
                      </button>
                      <button
                        type="button"
                        onClick={openBusinessShare}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                      >
                        <Share2 size={14} aria-hidden="true" />
                        QR code
                      </button>
                    </div>
                  </div>

                  {/* Share live queue display */}
                  <div className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-[#253247] dark:bg-[#0B1220] sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Share queue
                      </p>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        Open a live full-screen queue board so waiting customers can see their turn.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openShareQueuePrompt}
                      className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-500/30 dark:bg-[#111C2E] dark:text-blue-300 dark:hover:bg-blue-500/10"
                    >
                      <Monitor size={14} aria-hidden="true" />
                      Share queue
                    </button>
                  </div>
                </div>
              )}

              {shareError && !isShareOpen && (
                <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">
                  {shareError}
                </p>
              )}
            </SettingsCard>

            {/* Appearance */}
            <SettingsCard
              id="appearance"
              headingId="appearance-heading"
              icon={Palette}
              title="Appearance"
              description="Choose light mode, dark mode, or sync automatically with your device."
            >
              <ThemeSwitcher />
            </SettingsCard>

            {/* Messaging & Chat Preferences */}
            <SettingsCard
              id="messaging"
              headingId="chat-settings-heading"
              icon={MessageSquare}
              title="Messaging preferences"
              description="Manage your online visibility and message sound alerts."
            >
              <ChatPreferencesSettings embedded />
            </SettingsCard>

            {/* Push Notifications */}
            <SettingsCard
              id="notifications"
              headingId="notifications-heading"
              icon={BellRing}
              title="Push notifications"
              description="Receive instant device alerts for new messages and announcements."
            >
              <EnableNotifications />
            </SettingsCard>

            {/* Install App (PWA) */}
            <SettingsCard
              id="app"
              headingId="install-app-heading"
              icon={Smartphone}
              title="Install Buzaid app"
              description="Add Buzaid to your home screen or desktop for faster access and offline support."
            >
              <PWAInstallCard embedded />
            </SettingsCard>

            {/* About Developer */}
            <SettingsCard
              id="developer"
              headingId="about-developer-heading"
              icon={Code2}
              title="About developer"
              description="Meet the software developer behind Buzaid and explore more DevCraft apps."
            >
              <AboutDeveloperCard embedded />
            </SettingsCard>

            {/* Account */}
            <SettingsCard
              id="account"
              headingId="account-heading"
              icon={ShieldCheck}
              iconTone="danger"
              title="Account session"
              description="Manage your active sign-in session on this device."
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Sign out of your business workspace on this browser.
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={isSigningOut}
                  className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10"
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
            </SettingsCard>
          </div>
        </div>
      </div>

      {/* Share & QR Modal */}
      {isShareOpen && shareUrl && project.data && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setIsShareOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="business-share-title"
            className={`${cardClass} max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto p-6 shadow-2xl`}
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
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-[#172A46]"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div
              ref={qrContainerRef}
              className="mx-auto mt-5 w-fit rounded-2xl border border-slate-200 bg-white p-3 shadow-sm"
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

            <div className="mt-5 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-1 pl-3 dark:border-[#253247] dark:bg-[#0B1220]">
              <p title={shareUrl} className="min-w-0 flex-1 truncate font-mono text-xs text-slate-500 dark:text-slate-400">
                {shareUrl}
              </p>
              <button
                type="button"
                onClick={() => void copyBusinessLink()}
                className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-200 dark:hover:bg-[#172A46]"
              >
                {shareFeedback === "Business link copied." ? (
                  <Check size={14} className="text-green-600 dark:text-green-400" aria-hidden="true" />
                ) : (
                  <Copy size={14} aria-hidden="true" />
                )}
                Copy
              </button>
            </div>

            <button
              type="button"
              onClick={downloadA4QrSheet}
              className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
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

      {/* Share queue lock choice / password setup modal */}
      {shareQueueStep !== "closed" && project.data && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!lockBusy) setShareQueueStep("closed");
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="share-queue-modal-title"
            className={`${cardClass} max-h-[calc(100dvh-2rem)] w-full max-w-sm overflow-y-auto p-6 shadow-2xl`}
            onClick={(event) => event.stopPropagation()}
          >
            {shareQueueStep === "choose" ? (
              <>
                <header className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2
                      id="share-queue-modal-title"
                      className="text-base font-semibold text-slate-900 dark:text-white"
                    >
                      Share queue display
                    </h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Do you want to lock the screen with a password before showing the queue to customers?
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShareQueueStep("closed")}
                    aria-label="Close share queue dialog"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-[#172A46]"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>

                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setLockError("");
                      setShareQueueStep("password");
                    }}
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-left transition hover:bg-blue-50 dark:border-blue-500/30 dark:bg-blue-500/10 dark:hover:bg-blue-500/20"
                  >
                    <Lock size={18} className="shrink-0 text-blue-600 dark:text-blue-300" aria-hidden="true" />
                    <span>
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                        Lock with password
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        Require your password to exit back to settings.
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={openShareQueueUnlocked}
                    className="flex min-h-14 w-full items-center gap-3 rounded-xl border border-slate-200 px-4 py-3 text-left transition hover:bg-slate-50 dark:border-[#253247] dark:hover:bg-[#172A46]"
                  >
                    <Unlock size={18} className="shrink-0 text-slate-500 dark:text-slate-300" aria-hidden="true" />
                    <span>
                      <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                        Open without lock
                      </span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        Visit the live queue display directly.
                      </span>
                    </span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <header className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h2
                      id="share-queue-modal-title"
                      className="text-base font-semibold text-slate-900 dark:text-white"
                    >
                      Set unlock password
                    </h2>
                    <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                      Enter and confirm a password to lock the queue display on this device.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={lockBusy}
                    onClick={() => setShareQueueStep("closed")}
                    aria-label="Close set password dialog"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:hover:bg-[#172A46]"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                </header>

                <form onSubmit={handleSaveQueueLockAndOpen} className="mt-5 space-y-3.5">
                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Password
                    </span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={4}
                      value={lockPassword}
                      onChange={(event) => {
                        setLockPassword(event.target.value);
                        setLockError("");
                      }}
                      placeholder="Enter password"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Confirm password
                    </span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={4}
                      value={lockPasswordConfirm}
                      onChange={(event) => {
                        setLockPasswordConfirm(event.target.value);
                        setLockError("");
                      }}
                      placeholder="Re-enter password"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white"
                    />
                  </label>

                  {lockError && (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-300">
                      {lockError}
                    </p>
                  )}

                  <div className="flex gap-2 pt-1">
                    <button
                      type="button"
                      disabled={lockBusy}
                      onClick={() => setShareQueueStep("choose")}
                      className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={lockBusy || !lockPassword || !lockPasswordConfirm}
                      className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Lock size={14} aria-hidden="true" />
                      {lockBusy ? "Saving..." : "Lock & open"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}