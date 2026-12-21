
import Image from "next/image";
import {
  ArrowUpRight,
  Sparkles,
  UserRound,
} from "lucide-react";

import CurrentQueueCard from "./CurrentQueueCard";
import ActiveQueuesCard from "./ActiveQueuesCard";
import CompletedQueuesCard from "./CompletedQueuesCard";
import CancelledQueuesCard from "./CancelledQueuesCard";
import QueueActivityChart from "./QueueActivityChart";
import QueueStatusChart from "./QueueStatusChart";
import DiscoverBusinessesCard from "./DiscoverBusinessesCard";
import PopularServicesChart from "./PopularServicesChart";
import SavedBusinessesCard from "./SavedBusinessCard";
import MessagesCard from "./MessagesCard";
import CustomerActivityCard from "./CustomerActivityCard";
import {
  CalledCustomersCard,
  DailyOperationsCard,
  QueueWaitCard,
} from "./BusinessOwnerCards";

import type { CustomerDashboardProps } from "./types";

export default function CustomerDashboard({
  profile,
  inboxHref,
  isBusinessOwner,
  businessName,
  businessProjectId,
  businessServices,
  activeQueues,
  completedQueues,
  servedQueueHistory,
  cancelledQueueHistory,
  queueCustomers,
  queueCustomersLoading,
  queueCustomersError,
  queueActivity,
  queueStatus,
  businesses,
  popularServices,
  savedBusinesses,
  messages,
  unreadMessages,
  recentActivity,
  businessOperations,
}: CustomerDashboardProps) {
  const firstName = profile.name.trim().split(/\s+/)[0] || "Customer";

  return (
    <main className={`min-h-screen px-2.5 pt-4 sm:px-4 sm:pt-6 lg:px-6 ${
      isBusinessOwner ? "pb-12" : "pb-28 lg:pb-12"
    }`}>
      <div className="mx-auto w-full max-w-[1600px]">

        {/* DASHBOARD INTRODUCTION */}
        <div className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-[10px] font-bold text-blue-700 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">
              <Sparkles size={12} />
              {isBusinessOwner ? "BUSINESS DASHBOARD" : "CUSTOMER DASHBOARD"}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
              Welcome back, {firstName}
            </h1>

            <p className="mt-1.5 max-w-xl text-sm text-slate-500 dark:text-slate-400">
              {isBusinessOwner
                ? `Here’s how ${businessName || "your business"} is running today.`
                : "Manage your queues, discover businesses and stay connected with Buz|Aid."}
            </p>
          </div>

          {/* CUSTOMER PROFILE */}
          <div className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-2.5 pr-4 shadow-sm dark:border-slate-800 dark:bg-[#101827]">
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
              {profile.photo ? (
                <Image
                  src={profile.photo}
                  alt={profile.name}
                  width={40}
                  height={40}
                  unoptimized
                  className="h-full w-full object-cover"
                />
              ) : (
                <UserRound size={19} />
              )}
            </div>

            <div className="min-w-0">
              <p className="max-w-[145px] truncate text-xs font-bold text-slate-900 dark:text-white">
                {profile.name}
              </p>

              <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">
                {isBusinessOwner ? "Business owner" : "Customer account"}
              </p>
            </div>

            <ArrowUpRight
              size={15}
              className="ml-1 text-slate-400"
            />
          </div>
        </div>

        {/* BENTO GRID */}
        <div className="grid grid-cols-1 gap-4 sm:gap-5 md:grid-cols-2 xl:grid-cols-12 xl:gap-6">

          {/* 01. CURRENT QUEUE */}
          <div className="mb-8 min-w-0 md:col-span-2 md:order-1 xl:order-none xl:col-span-12">
            <CurrentQueueCard
              customers={queueCustomers}
              services={businessServices}
              projectId={businessProjectId}
              loading={queueCustomersLoading}
              error={queueCustomersError}
            />
          </div>

          {/* 02. ACTIVE QUEUES */}
          <div className="min-w-0 md:order-2 xl:order-none xl:col-span-6">
            <ActiveQueuesCard
              count={activeQueues}
              isBusinessOwner={isBusinessOwner}
            />
          </div>

          {/* 03. COMPLETED QUEUES */}
          <div className="min-w-0 md:order-3 xl:order-none xl:col-span-6">
            <CompletedQueuesCard
              count={completedQueues}
              isBusinessOwner={isBusinessOwner}
              history={servedQueueHistory}
            />
          </div>

          {/* 04. QUEUE ACTIVITY */}
          <div className="min-w-0 md:col-span-2 md:order-4 xl:order-none xl:col-span-7">
            {isBusinessOwner ? (
              <CancelledQueuesCard history={cancelledQueueHistory} />
            ) : (
              <QueueActivityChart data={queueActivity} />
            )}
          </div>

          {/* 05. QUEUE STATUS */}
          <div className="min-w-0 md:order-5 xl:order-none xl:col-span-5">
            <QueueStatusChart
              counts={queueStatus}
              showCalled={!isBusinessOwner}
            />
          </div>

          {/* 06. DISCOVER BUSINESSES */}
          {!isBusinessOwner && (
            <div className="min-w-0 md:col-span-2 md:order-7 xl:order-none xl:col-span-6">
              <DiscoverBusinessesCard businesses={businesses} />
            </div>
          )}

          {/* 07. POPULAR SERVICES */}
          <div
            className={`min-w-0 md:col-span-2 md:order-8 xl:order-none ${
              isBusinessOwner ? "xl:col-span-12" : "xl:col-span-6"
            }`}
          >
            <PopularServicesChart data={popularServices} />
          </div>

          {/* 08. TODAY'S OPERATIONS */}
          <div className="min-w-0 md:order-9 xl:order-none xl:col-span-4">
            {isBusinessOwner ? (
              <DailyOperationsCard summary={businessOperations} />
            ) : (
              <SavedBusinessesCard businesses={savedBusinesses} />
            )}
          </div>

          <div className="min-w-0 md:order-10 xl:order-none xl:col-span-4">
            {isBusinessOwner ? (
              <CalledCustomersCard customers={queueCustomers} />
            ) : (
              <MessagesCard
                messages={messages}
                unreadCount={unreadMessages}
                inboxHref={inboxHref}
              />
            )}
          </div>

          {/* 10. SERVICE DEMAND / CUSTOMER ACTIVITY */}
          <div className="min-w-0 md:order-6 xl:order-none xl:col-span-4">
            {isBusinessOwner ? (
              <QueueWaitCard customers={queueCustomers} />
            ) : (
              <CustomerActivityCard activities={recentActivity} />
            )}
          </div>

        </div>
      </div>
    </main>
  );
}