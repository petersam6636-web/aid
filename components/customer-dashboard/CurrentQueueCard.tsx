"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Clock3,
  Phone,
  Ticket,
  UserRound,
  Users,
  X,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { QueueCustomerPreview } from "./types";

type Props = {
  customers: QueueCustomerPreview[];
  loading: boolean;
  error: string | null;
};

const rankStyles = [
  "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
  "bg-slate-200 text-slate-700 dark:bg-slate-600/40 dark:text-slate-200",
  "bg-orange-100 text-orange-800 dark:bg-orange-400/15 dark:text-orange-300",
];

function getInitials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function formatJoinedAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Join time unavailable";
  return date.toLocaleString("en-GH", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

function QueueCustomerRow({
  customer,
  index,
}: {
  customer: QueueCustomerPreview;
  index: number;
}) {
  const phoneHref = customer.phoneNumber?.replace(/[^\d+]/g, "");
  const statusClass =
    customer.status === "called"
      ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
      : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300";

  return (
    <li className="flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 transition-colors hover:border-blue-200 hover:bg-blue-50/50 sm:gap-3 dark:border-slate-800 dark:bg-slate-900/30 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/5">
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[10px] font-extrabold ${
          rankStyles[index] ??
          "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
        }`}
        aria-label={`Queue position ${index + 1}`}
      >
        {index + 1}
      </span>

      <div className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
        {customer.photoUrl ? (
          <Image
            src={customer.photoUrl}
            alt=""
            width={40}
            height={40}
            unoptimized
            className="h-full w-full object-cover"
          />
        ) : (
          getInitials(customer.customerName) || <UserRound size={18} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <p className="max-w-full truncate text-xs font-bold text-slate-900 dark:text-white">
            {customer.customerName}
          </p>
          <span
            className={`rounded-full px-2 py-0.5 text-[9px] font-bold ${statusClass}`}
          >
            {customer.status === "called" ? "Called" : "Waiting"}
          </span>
        </div>

        <p className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
          {customer.queueCode} <span aria-hidden="true">·</span>{" "}
          {customer.serviceName}
        </p>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Clock3 size={11} />
            Joined {formatJoinedAt(customer.joinedAt)}
          </span>
          {phoneHref && (
            <a
              href={`tel:${phoneHref}`}
              className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline dark:text-blue-400"
              aria-label={`Call ${customer.customerName}`}
            >
              <Phone size={11} />
              {customer.phoneNumber}
            </a>
          )}
        </div>
      </div>
    </li>
  );
}

export default function CurrentQueueCard({
  customers,
  loading,
  error,
}: Props) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogVisible, setDialogVisible] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const activeCustomers = customers.filter((customer) => !customer.served);
  const visibleCustomers = activeCustomers.slice(0, 5);

  useEffect(() => {
    if (!dialogOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      setDialogVisible(true);
      closeButtonRef.current?.focus();
    });
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDialogOpen(false);
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [dialogOpen]);

  const openDialog = () => {
    setDialogVisible(false);
    setDialogOpen(true);
  };

  return (
    <>
      <DashboardCard
        title="Current queue"
        description="Earliest joiners first, so you can serve customers in order"
        icon={<Ticket size={19} />}
        action={
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <Users size={13} />
              Top 5
            </span>
            <button
              type="button"
              onClick={openDialog}
              disabled={activeCustomers.length === 0 || loading}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] font-semibold text-blue-700 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              View all
              <ArrowUpRight size={13} />
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="space-y-3" role="status" aria-label="Loading queue">
            {Array.from({ length: 5 }, (_, index) => (
              <div
                key={index}
                className="flex items-center gap-3 rounded-xl border border-slate-100 p-2.5 dark:border-slate-800"
              >
                <span className="h-9 w-9 animate-pulse rounded-full bg-slate-100 dark:bg-slate-800" />
                <span className="h-10 flex-1 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-4 text-xs text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-300">
            Could not load the queue: {error}
          </p>
        ) : visibleCustomers.length === 0 ? (
          <div className="flex min-h-40 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-4 text-center dark:border-slate-700">
            <Users size={22} className="text-slate-400" />
            <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
              No customers waiting
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              New queue entries will appear here in join order.
            </p>
          </div>
        ) : (
          <ol
            className="space-y-3"
            aria-label="First five customers in the current queue"
          >
            {visibleCustomers.map((customer, index) => (
              <QueueCustomerRow
                key={customer.id}
                customer={customer}
                index={index}
              />
            ))}
          </ol>
        )}
      </DashboardCard>

      {dialogOpen && (
        <div
          className={`fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-2 backdrop-blur-md transition-opacity duration-200 sm:p-4 ${
            dialogVisible ? "opacity-100" : "opacity-0"
          }`}
          onClick={() => setDialogOpen(false)}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="queue-customers-title"
            tabIndex={-1}
            className={`flex max-h-[calc(100dvh-2rem)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all duration-200 sm:max-h-[80vh] sm:rounded-3xl dark:border-slate-700 dark:bg-[#101827] ${
              dialogVisible
                ? "translate-y-0 scale-100 opacity-100"
                : "translate-y-3 scale-[0.98] opacity-0"
            }`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-4 py-3 sm:px-6 sm:py-4 dark:border-slate-800">
              <div className="min-w-0">
                <h2
                  id="queue-customers-title"
                  className="truncate text-base font-bold text-slate-900 dark:text-white"
                >
                  All queue customers
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {activeCustomers.length} active{" "}
                  {activeCustomers.length === 1 ? "customer" : "customers"} ·
                  oldest joiners first
                </p>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={() => setDialogOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                aria-label="Close queue customers"
              >
                <X size={18} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
              <ol
                className="grid grid-cols-1 gap-3"
                aria-label="All active queue customers"
              >
                {activeCustomers.map((customer, index) => (
                  <QueueCustomerRow
                    key={customer.id}
                    customer={customer}
                    index={index}
                  />
                ))}
              </ol>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
