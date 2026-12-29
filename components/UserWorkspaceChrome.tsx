"use client";

import type { ReactNode } from "react";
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
    label: "BuzAid AI",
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

  if (pathname === "/user/inbox") {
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
    </div>
  );
}
