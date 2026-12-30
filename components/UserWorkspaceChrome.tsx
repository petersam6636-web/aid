"use client";

import { useEffect, useState, type ReactNode } from "react";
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
import UserNavigation from "@/components/UserNavigation";
import UserHeader, { type SearchQuickRoute } from "@/components/ui/UserHeader";
import BuzaidAiLogo from "@/components/ai/BuzaidAiLogo";

const businessQuickRoutes: SearchQuickRoute[] = [
  {
    label: "Queue",
    href: "/user/queue",
    description: "Manage active queues and waiting customers",
    icon: ListChecks,
    keywords: ["wait", "customers", "serve", "qr", "ticket"],
  },
  {
    label: "Sales",
    href: "/user/sales",
    description: "Daily sales, income, net cash and debts",
    icon: TrendingUp,
    keywords: ["sale", "finance", "debt", "income", "expenses", "cash", "ledger"],
  },
  {
    label: "Services",
    href: "/user/service",
    description: "Add and organize your business services",
    icon: Wrench,
    keywords: ["service", "price", "pricing", "menu", "options"],
  },
  {
    label: "BuzAid ai",
    href: "/user/ai",
    description: "Ask questions about sales, debts, queues and services",
    icon: Sparkles,
    keywords: ["ai", "assistant", "gemini", "summary", "insights", "chat", "ask"],
  },
  {
    label: "Inbox",
    href: "/user/inbox",
    description: "Chat with your customers and announcements",
    icon: MessageCircle,
    keywords: ["chat", "messages", "customers", "unread", "notifications"],
  },
  {
    label: "Settings",
    href: "/user/settings",
    description: "Business details, theme and notifications",
    icon: Settings,
    keywords: ["profile", "theme", "dark", "light", "push", "account"],
  },
];

export default function UserWorkspaceChrome({
  children,
  profileImage,
  userName,
  userGender,
}: {
  children: ReactNode;
  profileImage: string | null;
  userName: string;
  userGender: "male" | "female" | null;
}) {
  const pathname = usePathname();
  const [isScrolling, setIsScrolling] = useState(false);

  const isFullScreenRoute =
    pathname === "/user/inbox" ||
    pathname === "/user/ai" ||
    pathname.startsWith("/user/ai/");

  useEffect(() => {
    if (isFullScreenRoute) return;

    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let lastScrollY = window.scrollY;

    const handleScroll = () => {
      const currentY = window.scrollY;
      if (currentY <= 16) {
        if (idleTimer) clearTimeout(idleTimer);
        setIsScrolling(false);
        lastScrollY = currentY;
        return;
      }

      if (Math.abs(currentY - lastScrollY) >= 4) {
        setIsScrolling(true);
        if (idleTimer) clearTimeout(idleTimer);
        idleTimer = setTimeout(() => {
          setIsScrolling(false);
        }, 480);
      }
      lastScrollY = currentY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [isFullScreenRoute]);

  if (isFullScreenRoute) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen">
      <UserNavigation />
      <div className="min-w-0 flex-1 lg:pl-64">
        <UserHeader
          profileImage={profileImage}
          userName={userName}
          userGender={userGender}
          homeHref="/user/queue"
          searchAction="/explore"
          searchPlaceholder="Search or jump to a page..."
          quickRoutes={businessQuickRoutes}
          inboxHref="/user/inbox"
          profileHref="/user/settings"
        />
        <div className="mx-auto w-full max-w-6xl px-2.5 pb-28 sm:px-4 lg:px-6 lg:pb-10">
          {children}
        </div>
      </div>

      <Link
        href="/user/ai"
        prefetch
        aria-label="Open BuzAid ai"
        title="BuzAid ai"
        className={`fixed bottom-[calc(102px+env(safe-area-inset-bottom))] right-4 z-40 flex h-14 w-14 items-center justify-center overflow-hidden rounded-full border-2 border-blue-400/50 bg-[#0B1220] shadow-[0_10px_28px_rgba(37,99,235,0.45)] transition-[opacity,transform,box-shadow] duration-200 hover:scale-105 hover:opacity-100 hover:shadow-[0_12px_32px_rgba(37,99,235,0.6)] active:scale-95 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/40 dark:border-blue-300/35 dark:shadow-[0_10px_28px_rgba(0,0,0,0.55)] lg:bottom-6 lg:right-6 ${
          isScrolling ? "opacity-30" : "opacity-100"
        }`}
      >
        <BuzaidAiLogo size={56} priority className="h-full w-full" alt="BuzAid ai" />
      </Link>
    </div>
  );
}
