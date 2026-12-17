
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  MessageCircle,
  UserRound,
} from "lucide-react";

import DashboardCard from "./DashboardCard";
import type { MessagePreview } from "./types";

type Props = {
  messages: MessagePreview[];
  unreadCount: number;
  inboxHref: string;
};

export default function MessagesCard({
  messages,
  unreadCount,
  inboxHref,
}: Props) {
  return (
    <DashboardCard
      title="Messages"
      description="Latest messages received in your inbox"
      icon={<MessageCircle size={19} />}
      action={
        <div className="flex items-center gap-2">
          {unreadCount > 0 && (
            <span className="rounded-full bg-blue-600 px-2 py-1 text-[10px] font-bold text-white">
              {unreadCount > 99 ? "99+" : unreadCount} new
            </span>
          )}

          <Link
            href={inboxHref}
            aria-label="Open inbox"
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-blue-50 hover:text-blue-600 dark:hover:bg-blue-500/10"
          >
            <ArrowRight size={17} />
          </Link>
        </div>
      }
    >
      {messages.length === 0 ? (
        <div className="flex min-h-[190px] flex-col items-center justify-center text-center">
          <MessageCircle
            size={30}
            className="text-slate-300 dark:text-slate-600"
          />

          <p className="mt-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
            No messages received yet
          </p>

          <p className="mt-1 text-[11px] text-slate-400">
            Messages you receive from businesses will appear here.
          </p>

          <Link
            href="/businesses"
            className="mt-3 text-xs font-semibold text-blue-600 hover:text-blue-700 dark:text-blue-400"
          >
            Find a business
          </Link>
        </div>
      ) : (
        <div className="space-y-1">
          {messages.slice(0, 5).map((message) => (
            <Link
              key={message.id}
              href={
                message.href ??
                `${inboxHref}?conversationId=${encodeURIComponent(message.conversationId)}`
              }
              className="group flex items-center gap-3 rounded-xl p-2.5 transition hover:bg-slate-50 dark:hover:bg-slate-800/60"
            >
              <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400">
                {message.senderPhoto ? (
                  <Image
                    src={message.senderPhoto}
                    alt={message.senderName}
                    width={44}
                    height={44}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <UserRound size={19} />
                )}
              </div>

              <div className="min-w-0 flex-1">
                <p className="truncate whitespace-nowrap text-xs font-bold text-slate-900 dark:text-white">
                  {message.senderName}
                </p>

                <p className="mt-1 truncate whitespace-nowrap text-[11px] text-slate-500 dark:text-slate-400">
                  {message.preview}
                </p>
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1.5">
                {message.unreadCount !== undefined &&
                  message.unreadCount > 0 && (
                    <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[10px] font-bold text-white">
                      {message.unreadCount > 99
                        ? "99+"
                        : message.unreadCount}
                    </span>
                  )}

                <span className="text-[9px] text-slate-400">
                  {new Date(message.createdAt).toLocaleDateString(
                    "en-GH",
                    {
                      day: "numeric",
                      month: "short",
                    }
                  )}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </DashboardCard>
  );
}