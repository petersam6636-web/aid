"use client";

import { useEffect, useState } from "react";
import { Bell, ChevronDown, Eye, MessageCircle, Volume2 } from "lucide-react";
import {
  defaultChatPreferences,
  getChatPreferences,
  subscribeToChatPreferences,
  updateChatPreferences,
  type ChatPreferences,
} from "@/lib/chat/preferences";

const options: Array<{
  key: keyof ChatPreferences;
  title: string;
  description: string;
  icon: typeof Eye;
}> = [
  {
    key: "showOnlineStatus",
    title: "Show my online status",
    description: "Let chat members see when you are online.",
    icon: Eye,
  },
  {
    key: "sendSound",
    title: "Message sent sound",
    description: "Play a tone when one of your messages is sent.",
    icon: Volume2,
  },
  {
    key: "receiveSound",
    title: "New message sound",
    description: "Play a tone when you receive a new message.",
    icon: Bell,
  },
];

export default function ChatPreferencesSettings() {
  const [preferences, setPreferences] = useState(defaultChatPreferences);

  useEffect(() => {
    const sync = () => setPreferences(getChatPreferences());
    sync();
    return subscribeToChatPreferences(sync);
  }, []);

  return (
    <details className="group mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-[#111C2E]">
      <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden sm:p-5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
          <MessageCircle size={18} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900 dark:text-white">
            Chat preferences
          </span>
          <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
            Online visibility and message sounds
          </span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className="shrink-0 text-slate-500 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="border-t border-slate-100 px-4 dark:border-slate-700 sm:px-5">
        {options.map(({ key, title, description, icon: Icon }) => (
          <div key={key} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              <Icon size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-slate-900 dark:text-white">
                {title}
              </span>
              <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">
                {description}
              </span>
            </span>
            <div className="grid grid-cols-2 gap-2 sm:flex">
              {[
                { value: true, label: "On" },
                { value: false, label: "Off" },
              ].map((choice) => (
                <label
                  key={choice.label}
                  className={`flex min-h-9 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition ${
                    preferences[key] === choice.value
                      ? "border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-500/10 dark:text-blue-300"
                      : "border-slate-200 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:text-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name={key}
                    checked={preferences[key] === choice.value}
                    onChange={() => {
                      const next = updateChatPreferences({ [key]: choice.value });
                      setPreferences(next);
                    }}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  {choice.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
