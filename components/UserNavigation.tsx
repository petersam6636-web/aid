"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ListChecks,
  MessageCircle,
  Settings,
  Sparkles,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";

const navigationItems = [
  { name: "Queue", href: "/user/queue", icon: ListChecks },
  { name: "Sales", href: "/user/sales", icon: TrendingUp },
  { name: "Services", href: "/user/service", icon: Wrench },
  { name: "Inbox", href: "/user/inbox", icon: MessageCircle },
  { name: "Settings", href: "/user/settings", icon: Settings },
];

const desktopNavigationItems = [
  ...navigationItems,
  { name: "BuzAid ai", href: "/user/ai", icon: Sparkles },
];

function isRouteOrChild(pathname: string, route: string) {
  return pathname === route || pathname.startsWith(`${route}/`);
}

export default function UserNavigation() {
  const pathname = usePathname();
  const { project, inbox, inboxRealtimeError, loadInbox } =
    useUserWorkspace();
  const [mobileNavigationVisibility, setMobileNavigationVisibility] =
    useState({ pathname: "", isVisible: true });
  const [pendingNavigation, setPendingNavigation] = useState<{
    pathname: string;
    href: string;
  } | null>(null);
  const activePathname =
    pendingNavigation?.pathname === pathname
      ? pendingNavigation.href
      : pathname;
  const activeIndex = Math.max(
    0,
    navigationItems.findIndex((item) =>
      isRouteOrChild(activePathname, item.href)
    )
  );
  const desktopActiveIndex = Math.max(
    0,
    desktopNavigationItems.findIndex((item) =>
      isRouteOrChild(activePathname, item.href)
    )
  );
  const activeItem = navigationItems[activeIndex];
  const ActiveIcon = activeItem.icon;
  const mobileNavigationVisibilityRef = useRef(mobileNavigationVisibility);
  const isMobileNavigationVisible =
    mobileNavigationVisibility.pathname === pathname
      ? mobileNavigationVisibility.isVisible
      : true;

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  useEffect(() => {
    let previousScrollY = window.scrollY;
    let visible = true;

    const handleScroll = () => {
      const currentScrollY = window.scrollY;

      if (currentScrollY <= 20) {
        visible = true;
      } else if (currentScrollY > previousScrollY + 6) {
        visible = false;
      } else if (currentScrollY < previousScrollY - 6) {
        visible = true;
      }

      if (
        mobileNavigationVisibilityRef.current.pathname !== pathname ||
        mobileNavigationVisibilityRef.current.isVisible !== visible
      ) {
        const nextVisibility = { pathname, isVisible: visible };
        mobileNavigationVisibilityRef.current = nextVisibility;
        setMobileNavigationVisibility(nextVisibility);
      }
      previousScrollY = currentScrollY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname]);

  return (
    <>
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col overflow-y-auto border-r border-blue-500 bg-blue-600 px-5 py-8 lg:flex">
        <Link
          href="/user/queue"
          prefetch
          className="px-3 text-xl font-bold tracking-tight text-white"
        >
          Buzaid
        </Link>
        <p
          className="mt-1 truncate px-3 text-xs font-medium text-blue-100"
          title={project.error ?? project.data?.business_name ?? "Business dashboard"}
        >
          {project.status === "error"
            ? "Business profile unavailable"
            : project.data?.business_name ?? "Business dashboard"}
        </p>

        <nav
          aria-label="Business navigation"
          className="relative mt-10 flex flex-col"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-12 rounded-xl bg-blue-700 shadow-lg shadow-blue-950/25 transition-transform duration-[30ms] ease-out motion-reduce:transition-none"
            style={{ transform: `translateY(${desktopActiveIndex * 48}px)` }}
          />
          {desktopNavigationItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = index === desktopActiveIndex;

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                onClick={() => setPendingNavigation({ pathname, href: item.href })}
                aria-current={isActive ? "page" : undefined}
                className={`group relative z-10 flex h-12 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors duration-[30ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  isActive
                    ? "text-white"
                    : "text-white/90 hover:bg-blue-700/70 hover:text-white"
                }`}
              >
                <span
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    isActive
                      ? "bg-white text-blue-700 shadow-sm"
                      : "bg-blue-500 text-white transition-colors group-hover:bg-blue-400"
                  }`}
                >
                  <Icon size={19} strokeWidth={isActive ? 2.1 : 1.8} />
                </span>
                {item.name}
              </Link>
            );
          })}
        </nav>

        <section className="mt-auto pt-4" aria-label="Unread inbox messages">
          <div className="rounded-2xl border border-white/20 bg-blue-700/80 p-3 shadow-inner shadow-blue-950/10">
            {inboxRealtimeError && (
              <p
                role="status"
                className="mb-3 rounded-lg bg-amber-400/15 px-2.5 py-2 text-[11px] text-amber-100"
              >
                {inboxRealtimeError}
              </p>
            )}
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
                <MessageCircle size={16} aria-hidden="true" />
                <span className="truncate">Unread inbox</span>
              </div>
              {inbox.data.unreadCount > 0 && (
                <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700">
                  {inbox.data.unreadCount > 5 ? "5+" : inbox.data.unreadCount}
                </span>
              )}
            </div>

            {inbox.status === "loading" ? (
              <p className="text-xs text-blue-100">Checking your inbox…</p>
            ) : inbox.status === "error" ? (
              <button
                type="button"
                onClick={() => void loadInbox()}
                className="text-left text-xs text-blue-100 underline decoration-white/40 underline-offset-2"
              >
                Inbox unavailable. Try again.
              </button>
            ) : inbox.data.messages.length === 0 ? (
              <p className="rounded-xl bg-blue-600/70 px-2.5 py-3 text-xs text-blue-100">
                {inbox.data.unreadCount > 0
                  ? "Unread messages have no text preview. Open your inbox to view them."
                  : "You’re all caught up. New messages will appear here."}
              </p>
            ) : (
              <div className="space-y-1.5">
                {inbox.data.messages.slice(0, 3).map((message) => (
                  <Link
                    key={message.id}
                    href={`/user/inbox?conversationId=${encodeURIComponent(message.conversationId)}`}
                    className="block min-w-0 rounded-xl bg-blue-600/70 px-2.5 py-2 transition hover:bg-blue-500"
                  >
                    <span className="block truncate whitespace-nowrap text-xs text-blue-100">
                      {message.preview}
                    </span>
                  </Link>
                ))}
              </div>
            )}

            <Link
              href="/user/inbox"
              className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-white underline decoration-white/40 underline-offset-2"
            >
              Open inbox
            </Link>
          </div>
        </section>
      </aside>

      <div
        className="pointer-events-none fixed inset-x-0 bottom-[calc(14px+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none lg:hidden"
        style={{
          opacity: isMobileNavigationVisible ? 1 : 0,
          transform: isMobileNavigationVisible
            ? "translateY(0)"
            : "translateY(calc(100% + 24px))",
        }}
        aria-hidden={!isMobileNavigationVisible}
      >
        <nav
          aria-label="Business navigation"
          className="pointer-events-auto relative isolate grid h-[74px] w-full max-w-[420px] grid-cols-5 overflow-hidden rounded-[30px] border border-white/80 bg-white/80 p-1.5 shadow-[0_8px_24px_rgba(30,64,175,0.10),inset_0_1px_1px_rgba(255,255,255,0.95)] backdrop-blur-[16px] backdrop-saturate-[150%] dark:border-white/10 dark:bg-[#101B2D]/85 dark:shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.08)]"
        >
          <div className="pointer-events-none absolute inset-x-5 top-0 h-7 rounded-full bg-gradient-to-b from-white/90 via-white/30 to-transparent blur-[5px] dark:from-white/20 dark:via-white/5" />
          <div className="pointer-events-none absolute left-8 right-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent dark:via-white/30" />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-[6px] top-[6px] z-20 h-[60px] w-[calc((100%-12px)/5)] transition-transform duration-300 ease-out motion-reduce:transition-none"
            style={{ transform: `translateX(${activeIndex * 100}%)` }}
          >
            <div className="relative flex h-full w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-[23px] border border-white/90 bg-gradient-to-b from-white/95 via-[#EFF6FF]/90 to-[#DBEAFE]/75 text-blue-700 shadow-[0_5px_18px_rgba(37,99,235,0.13),inset_0_1px_2px_white] dark:border-white/15 dark:from-[#355071]/90 dark:via-[#1C3552]/90 dark:to-[#14243A]/95 dark:text-blue-200 dark:shadow-[0_5px_20px_rgba(0,0,0,0.3),inset_0_1px_2px_rgba(255,255,255,0.15)]">
              <div className="absolute left-3 right-3 top-0 h-4 rounded-full bg-white/90 blur-md dark:bg-blue-200/20" />
              <ActiveIcon size={23} strokeWidth={2.1} />
              <span className="relative z-10 text-[10px] font-semibold tracking-wide">
                {activeItem.name}
              </span>
              <div className="absolute bottom-0 left-4 right-4 h-px bg-blue-300/70 dark:bg-blue-300/30" />
            </div>
          </div>

          {navigationItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = index === activeIndex;

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                onClick={() => setPendingNavigation({ pathname, href: item.href })}
                aria-label={item.name}
                aria-current={isActive ? "page" : undefined}
                tabIndex={isMobileNavigationVisible ? 0 : -1}
                className={`relative z-10 flex h-full items-center justify-center rounded-2xl transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                  isActive
                    ? "text-transparent"
                    : "text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300"
                }`}
              >
                <Icon size={23} strokeWidth={isActive ? 2.1 : 1.8} />
                <span className="sr-only">{item.name}</span>
                {item.href === "/user/inbox" && inbox.data.unreadCount > 0 && (
                  <span className="absolute right-1 top-1 z-30 flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-blue-600 px-1 text-[10px] font-bold leading-none text-white dark:border-[#101B2D]">
                    {inbox.data.unreadCount > 99
                      ? "99+"
                      : inbox.data.unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>
    </>
  );
}
