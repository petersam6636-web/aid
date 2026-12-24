"use client";

import { useEffect, useState } from "react";
import { Bell, Eye, Volume2 } from "lucide-react";
import {
  defaultChatPreferences,
  getChatPreferences,
  subscribeToChatPreferences,
  updateChatPreferences,
  type ChatPreferences,
} from "@/lib/chat/preferences";

type PreferenceItem = {
  key: keyof ChatPreferences;
  title: string;
  description: string;
  icon: typeof Eye;
};

const privacyOptions: PreferenceItem[] = [
  {
    key: "showOnlineStatus",
    title: "Show online status",
    description: "Let chat members see when you are active in a conversation.",
    icon: Eye,
  },
];

const soundOptions: PreferenceItem[] = [
  {
    key: "sendSound",
    title: "Message sent sound",
    description: "Play a subtle tone when your message is delivered.",
    icon: Volume2,
  },
  {
    key: "receiveSound",
    title: "New message sound",
    description: "Play a gentle alert tone when you receive a new message.",
    icon: Bell,
  },
];

function ToggleRow({
  item,
  checked,
  onToggle,
}: {
  item: PreferenceItem;
  checked: boolean;
  onToggle: () => void;
}) {
  const Icon = item.icon;
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 first:pt-2 last:pb-1">
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-[#0B1220] dark:text-slate-300">
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            {item.title}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {item.description}
          </p>
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={item.title}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E] ${
          checked
            ? "border-blue-600 bg-blue-600 dark:border-blue-500 dark:bg-blue-500"
            : "border-slate-300 bg-slate-200 dark:border-slate-600 dark:bg-slate-700"
        }`}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-block h-4.5 w-4.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
            checked ? "translate-x-[21px]" : "translate-x-[2px]"
          }`}
        />
      </button>
    </div>
  );
}

export default function ChatPreferencesSettings({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const [preferences, setPreferences] = useState(defaultChatPreferences);

  useEffect(() => {
    const sync = () => setPreferences(getChatPreferences());
    sync();
    return subscribeToChatPreferences(sync);
  }, []);

  const handleToggle = (key: keyof ChatPreferences) => {
    const next = updateChatPreferences({ [key]: !preferences[key] });
    setPreferences(next);
  };

  const content = (
    <div className="space-y-5">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Privacy
        </p>
        <div className="mt-1.5 divide-y divide-slate-100 dark:divide-[#253247]">
          {privacyOptions.map((item) => (
            <ToggleRow
              key={item.key}
              item={item}
              checked={preferences[item.key]}
              onToggle={() => handleToggle(item.key)}
            />
          ))}
        </div>
      </div>

      <div className="border-t border-slate-100 pt-4 dark:border-[#253247]">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Sound alerts
        </p>
        <div className="mt-1.5 divide-y divide-slate-100 dark:divide-[#253247]">
          {soundOptions.map((item) => (
            <ToggleRow
              key={item.key}
              item={item}
              checked={preferences[item.key]}
              onToggle={() => handleToggle(item.key)}
            />
          ))}
        </div>
      </div>
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <section
      aria-labelledby="chat-preferences-card-heading"
      className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-[#253247] dark:bg-[#111C2E] sm:p-6"
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <h2
            id="chat-preferences-card-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            Chat preferences
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Control your visibility and audio feedback during conversations.
          </p>
        </div>
      </div>
      {content}
    </section>
  );
}
