import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Suspense } from "react";
import AppProvider from "@/lib/ContextFile";
import BottomNavigation from "@/components/BottomNavigation";
import CustomerHeader from "@/components/CustomerHeader";
import InboxMemberPrefetcher from "@/components/InboxMemberPrefetcher";
import PushNotificationListener from "@/components/PushNotificationListener";
import QueueServiceApprovalListener from "@/components/customer/QueueServiceApprovalListener";
import NavigationHistoryTracker from "@/components/NavigationHistoryTracker";
import PWARegister from "@/components/pwa/PWARegister";
import GoogleOneTap from "@/components/auth/GoogleOneTap";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#2563EB",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  title: {
    default: "Buzaid | Business and Queue Management",
    template: "%s | Buzaid",
  },
  description:
    "Discover nearby businesses, join queues, and manage your business with Buzaid.",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Buzaid",
  },
  icons: {
    icon: [
      { url: "/logo.png", type: "image/png" },
      { url: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/logo.png",
    apple: "/apple-touch-icon.png",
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
          <PWARegister />
          <Suspense fallback={null}>
            <GoogleOneTap />
          </Suspense>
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
