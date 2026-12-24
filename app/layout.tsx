import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import AppProvider from "@/lib/ContextFile";
import BottomNavigation from "@/components/BottomNavigation";
import CustomerHeader from "@/components/CustomerHeader";
import InboxMemberPrefetcher from "@/components/InboxMemberPrefetcher";
import PushNotificationListener from "@/components/PushNotificationListener";
import QueueServiceApprovalListener from "@/components/customer/QueueServiceApprovalListener";
import NavigationHistoryTracker from "@/components/NavigationHistoryTracker";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Buzaid | Business and Queue Management",
    template: "%s | Buzaid",
  },
  description:
    "Discover nearby businesses, join queues, and manage your business with Buzaid.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AppProvider>
          <InboxMemberPrefetcher />
          <PushNotificationListener />
          <QueueServiceApprovalListener />
          <Suspense fallback={null}>
            <NavigationHistoryTracker />
          </Suspense>
          <Suspense fallback={null}>
            <CustomerHeader />
          </Suspense>
          {children}
          <Suspense fallback={null}>
            <BottomNavigation />
          </Suspense>
        </AppProvider>
      </body>
    </html>
  );
}
