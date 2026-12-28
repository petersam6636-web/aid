"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  History,
  Home,
  ListChecks,
  MessageCircle,
  Settings,
} from "lucide-react";

const navigationItems = [
  { name: "Home", href: "/home", icon: Home },
  { name: "Queue", href: "/queue", icon: ListChecks },
  { name: "Inbox", href: "/indox", icon: MessageCircle },
  { name: "History", href: "/history", icon: History },
  { name: "Settings", href: "/settings", icon: Settings },
];

const hiddenRouteRoots = [
  "/register",
  "/registercustomer",
  "/forget",
  "/auth",
  "/admin",
  "/user",
  "/qrcode",
  "/share-queue",
];

function isRouteOrChild(pathname: string, route: string) {
  if (route === "/home") {
    return (
      pathname === "/" ||
      pathname === "/home" ||
      pathname.startsWith("/home/")
    );
  }

  return pathname === route || pathname.startsWith(`${route}/`);
}

export default function BottomNavigation() {
  const pathname = usePathname();
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadCountUnavailable, setUnreadCountUnavailable] = useState(false);
  const [navigationVisibility, setNavigationVisibility] = useState({
    pathname: "",
    isVisible: true,
  });
  const [pendingNavigation, setPendingNavigation] = useState<{
    pathname: string;
    href: string;
  } | null>(null);
  const visibilityRef = useRef(navigationVisibility);
  const isVisible =
    navigationVisibility.pathname === pathname
      ? navigationVisibility.isVisible
      : true;

  useEffect(() => {
    const clearPendingNavigation = () => setPendingNavigation(null);
    window.addEventListener("popstate", clearPendingNavigation);
    window.addEventListener("buzaid:return-navigation", clearPendingNavigation);
    return () => {
      window.removeEventListener("popstate", clearPendingNavigation);
      window.removeEventListener(
        "buzaid:return-navigation",
        clearPendingNavigation,
      );
    };
  }, []);

  useEffect(() => {
    const handleUnreadCount = (event: Event) => {
      const detail = (event as CustomEvent<{
        count: number;
        unavailable: boolean;
      }>).detail;
      setUnreadCount(detail.count);
      setUnreadCountUnavailable(detail.unavailable);
    };

    window.addEventListener("buzaid:unread-count", handleUnreadCount);
    return () => {
      window.removeEventListener("buzaid:unread-count", handleUnreadCount);
    };
  }, []);

  useEffect(() => {
    if (pathname === "/indox" || pathname === "/inbox") {
      return;
    }

    if (hiddenRouteRoots.some((route) => isRouteOrChild(pathname, route))) {
      return;
    }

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
        visibilityRef.current.pathname !== pathname ||
        visible !== visibilityRef.current.isVisible
      ) {
        const nextVisibility = { pathname, isVisible: visible };
        visibilityRef.current = nextVisibility;
        setNavigationVisibility(nextVisibility);
      }

      previousScrollY = currentScrollY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname]);

  if (
    pathname === "/indox" ||
    pathname === "/inbox" ||
    hiddenRouteRoots.some((route) => isRouteOrChild(pathname, route))
  ) {
    return null;
  }

  const activePathname =
    pendingNavigation?.pathname === pathname
      ? pendingNavigation.href
      : pathname.startsWith("/profile")
        ? "/settings"
        : pathname;
  const currentIndex = navigationItems.findIndex((item) =>
    isRouteOrChild(activePathname, item.href)
  );
  const activeIndex =
    currentIndex >= 0
      ? currentIndex
      : -1;
  const activeItem = navigationItems[activeIndex];
  const ActiveIcon = activeItem?.icon;

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(14px+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none"
      style={{
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? "translateY(0)" : "translateY(calc(100% + 24px))",
      }}
      aria-hidden={!isVisible}
    >
      <nav
        aria-label="Main navigation"
        className="relative isolate grid h-[74px] w-full max-w-[460px] grid-cols-5 overflow-hidden rounded-[30px] border border-white/80 bg-white/80 p-1.5 shadow-[0_8px_24px_rgba(30,64,175,0.10),inset_0_1px_1px_rgba(255,255,255,0.95)] backdrop-blur-[16px] backdrop-saturate-[150%] pointer-events-auto dark:border-white/10 dark:bg-[#101B2D]/85 dark:shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.08)]"
      >
        <div className="pointer-events-none absolute inset-x-5 top-0 h-7 rounded-full bg-gradient-to-b from-white/90 via-white/30 to-transparent blur-[5px] dark:from-white/20 dark:via-white/5" />
        <div className="pointer-events-none absolute left-8 right-8 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent dark:via-white/30" />

        {ActiveIcon && (
          <div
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
        )}

        {navigationItems.map((item, index) => {
          const Icon = item.icon;
          const isActive = index === activeIndex;

          return (
            <Link
              key={item.href}
              href={item.href}
              prefetch
              onClick={() => setPendingNavigation({ pathname, href: item.href })}
              aria-label={
                item.href === "/indox" && unreadCount > 0
                  ? `${item.name}, ${unreadCount} unread messages`
                  : item.href === "/indox" && unreadCountUnavailable
                    ? `${item.name}, unread count unavailable`
                    : item.name
              }
              aria-current={isActive ? "page" : undefined}
              tabIndex={isVisible ? 0 : -1}
              className={`relative z-30 flex h-full items-center justify-center rounded-2xl transition-colors duration-150 ease-out motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                isActive
                  ? "text-transparent"
                  : "text-slate-500 hover:text-blue-600 dark:text-slate-400 dark:hover:text-blue-300"
              }`}
            >
              <Icon size={23} strokeWidth={isActive ? 2.1 : 1.8} />
              <span className="sr-only">{item.name}</span>
              {item.href === "/indox" && unreadCount > 0 && (
                <span className="absolute right-1 top-1 z-30 flex min-h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-blue-600 px-1 text-[10px] font-bold leading-none text-white dark:border-[#101B2D]">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
              {item.href === "/indox" &&
                unreadCount === 0 &&
                unreadCountUnavailable && (
                  <span
                    className="absolute right-1 top-1 z-30 h-2.5 w-2.5 rounded-full bg-amber-500"
                    aria-hidden="true"
                  />
                )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
