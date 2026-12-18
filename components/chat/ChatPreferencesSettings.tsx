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
    <section
      aria-labelledby="chat-preferences-heading"
      className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-700"
    >
      <h2
        id="chat-preferences-heading"
        className="text-base font-semibold text-slate-900 dark:text-white"
      >
        Chat preferences
      </h2>
      <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-700">
        {options.map(({ key, title, description, icon: Icon }) => (
          <label
            key={key}
            className="flex cursor-pointer items-center gap-3 py-3"
          >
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
            <input
              type="checkbox"
              checked={preferences[key]}
              onChange={(event) => {
                const next = updateChatPreferences({
                  [key]: event.target.checked,
                });
                setPreferences(next);
              }}
              className="h-5 w-5 shrink-0 accent-blue-600"
            />
          </label>
        ))}
      </div>
    </section>
  );
}
