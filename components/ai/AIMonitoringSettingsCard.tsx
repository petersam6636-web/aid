"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  AlertTriangle,
  Bell,
  Clock,
  MessageSquareText,
  Monitor,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  getAIMonitoringSettings,
  subscribeToAIMonitoringSettings,
  updateAIMonitoringSettings,
} from "@/lib/ai/settings";
import {
  defaultAIMonitoringSettings,
  REMINDER_TIMING_OPTIONS,
  type AIMonitoringSettings,
} from "@/lib/ai/types";

type BooleanSettingKey = Exclude<keyof AIMonitoringSettings, "reminderMinutes">;

type ToggleItem = {
  key: BooleanSettingKey;
  title: string;
  description: string;
  icon: typeof Sparkles;
};

const alertOptions: ToggleItem[] = [
  {
    key: "highPriorityAlerts",
    title: "High-priority message alerts",
    description:
      "Pop up complaints, urgent payment issues, and repeated follow-ups.",
    icon: AlertTriangle,
  },
  {
    key: "normalPriorityAlerts",
    title: "Normal-priority message alerts",
    description:
      "Pop up ordinary service, price, hours, or availability inquiries.",
    icon: MessageSquareText,
  },
  {
    key: "unansweredReminders",
    title: "Unanswered conversation reminders",
    description:
      "Gently remind you when important customer messages are still waiting for a reply.",
    icon: Clock,
  },
];

const assistantOptions: ToggleItem[] = [
  {
    key: "replySuggestions",
    title: "AI reply suggestions",
    description:
      "Prepare draft replies for your review. Nothing is ever sent without your approval.",
    icon: Sparkles,
  },
  {
    key: "inAppPopups",
    title: "In-app pop-ups",
    description: "Show priority message alerts while Buzaid is open.",
    icon: Monitor,
  },
  {
    key: "browserNotifications",
    title: "Browser notifications",
    description:
      "Also show desktop/browser alerts when notification permission is granted.",
    icon: Bell,
  },
  {
    key: "pushNotifications",
    title: "Push notifications",
    description:
      "Relay high-attention alerts through your existing device push setup when enabled.",
    icon: Smartphone,
  },
];

function SwitchRow({
  title,
  description,
  icon: Icon,
  checked,
  disabled = false,
  note,
  onToggle,
}: {
  title: string;
  description: string;
  icon: typeof Sparkles;
  checked: boolean;
  disabled?: boolean;
  note?: string;
  onToggle: () => void;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-4 py-3.5 first:pt-2 last:pb-1 ${
        disabled ? "opacity-55" : ""
      }`}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 dark:bg-[#0B1220] dark:text-slate-300">
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-900 dark:text-white">
            {title}
          </p>
          <p className="mt-0.5 text-xs leading-5 text-slate-500 dark:text-slate-400">
            {description}
          </p>
          {note && (
            <p className="mt-1 text-[11px] font-medium text-amber-600 dark:text-amber-400">
              {note}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={title}
        disabled={disabled}
        onClick={onToggle}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed dark:focus-visible:ring-offset-[#111C2E] ${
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

function getPermissionSnapshot(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export default function AIMonitoringSettingsCard() {
  const { project } = useUserWorkspace();
  const userId = project.data?.user_id ?? null;
  const [settings, setSettings] = useState<AIMonitoringSettings>(
    defaultAIMonitoringSettings,
  );
  const notificationPermission = useSyncExternalStore(
    () => () => {},
    getPermissionSnapshot,
    () => "unsupported" as const,
  );

  useEffect(() => {
    if (!userId) return;
    const sync = () => setSettings(getAIMonitoringSettings(userId));
    sync();
    return subscribeToAIMonitoringSettings(sync);
  }, [userId]);

  const handleToggle = (key: BooleanSettingKey) => {
    if (!userId) return;
    const next = updateAIMonitoringSettings(userId, { [key]: !settings[key] });
    setSettings(next);
  };

  const handleReminderMinutes = (
    minutes: AIMonitoringSettings["reminderMinutes"],
  ) => {
    if (!userId) return;
    const next = updateAIMonitoringSettings(userId, {
      reminderMinutes: minutes,
    });
    setSettings(next);
  };

  const browserNote =
    settings.browserNotifications && notificationPermission !== "granted"
      ? notificationPermission === "unsupported"
        ? "This browser does not support desktop notifications."
        : "Permission is not granted yet. Enable notifications in the section below."
      : undefined;

  const pushNote =
    settings.pushNotifications && notificationPermission !== "granted"
      ? "Background push only delivers after you enable Push notifications below and register this device."
      : settings.pushNotifications
        ? "Uses your existing Buzaid push registration; closed-app delivery depends on FCM setup."
        : undefined;

  const isDisabled = !userId;

  return (
    <div className="space-y-5">
      {/* Master Toggle */}
      <div className="rounded-xl border border-blue-200/70 bg-blue-50/50 px-4 py-1 dark:border-blue-500/20 dark:bg-blue-500/10">
        <SwitchRow
          title="AI Customer Message Monitoring"
          description="Let BuzAid AI analyze customer conversations, identify messages requiring attention, and prepare suggested replies."
          icon={Sparkles}
          checked={settings.enabled}
          disabled={isDisabled}
          onToggle={() => handleToggle("enabled")}
        />
      </div>

      {!settings.enabled ? (
        <p className="rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-300">
          AI monitoring is paused. New AI message analysis, priority pop-ups,
          and reply suggestions are turned off. Normal messaging, queue alerts,
          and manual replies continue working as usual.
        </p>
      ) : (
        <>
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Priority alerts &amp; reminders
            </p>
            <div className="mt-1.5 divide-y divide-slate-100 dark:divide-[#253247]">
              {alertOptions.map((item) => (
                <SwitchRow
                  key={item.key}
                  title={item.title}
                  description={item.description}
                  icon={item.icon}
                  checked={settings[item.key]}
                  disabled={isDisabled}
                  onToggle={() => handleToggle(item.key)}
                />
              ))}
            </div>

            {settings.unansweredReminders && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/80 px-4 py-3 dark:border-[#253247] dark:bg-[#0B1220]">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Remind me after a message waits
                </span>
                <div
                  className="flex items-center gap-1.5"
                  role="group"
                  aria-label="Reminder timing"
                >
                  {REMINDER_TIMING_OPTIONS.map((option) => {
                    const active = settings.reminderMinutes === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleReminderMinutes(option.value)}
                        className={`min-h-8 rounded-lg px-2.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                          active
                            ? "bg-blue-600 text-white shadow-sm"
                            : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300 dark:hover:bg-[#172A46]"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-4 dark:border-[#253247]">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Reply drafts &amp; delivery
            </p>
            <div className="mt-1.5 divide-y divide-slate-100 dark:divide-[#253247]">
              {assistantOptions.map((item) => (
                <SwitchRow
                  key={item.key}
                  title={item.title}
                  description={item.description}
                  icon={item.icon}
                  checked={settings[item.key]}
                  disabled={isDisabled}
                  note={
                    item.key === "browserNotifications"
                      ? browserNote
                      : item.key === "pushNotifications"
                        ? pushNote
                        : undefined
                  }
                  onToggle={() => handleToggle(item.key)}
                />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
