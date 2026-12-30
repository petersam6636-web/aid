import {
  defaultAIMonitoringSettings,
  type AIMonitoringSettings,
  type QuickReplyDraftPayload,
} from "./types";

const SETTINGS_EVENT = "buzaid:ai-monitoring-settings-changed";
const DRAFT_KEY_PREFIX = "buzaid:ai-reply-draft:";
const DISMISSED_KEY_PREFIX = "buzaid:ai-dismissed-messages:";
const REMINDED_KEY_PREFIX = "buzaid:ai-reminded-conversations:";
const VALID_REMINDER_MINUTES = new Set([5, 15, 30, 60]);
const MAX_TRACKED_IDS = 300;

function settingsStorageKey(userId: string): string {
  return `buzaid:ai-monitoring-settings:${userId}`;
}

export function getAIMonitoringSettings(
  userId?: string | null,
): AIMonitoringSettings {
  if (typeof window === "undefined" || !userId) {
    return defaultAIMonitoringSettings;
  }

  try {
    const raw = window.localStorage.getItem(settingsStorageKey(userId));
    if (!raw) return defaultAIMonitoringSettings;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return defaultAIMonitoringSettings;
    }

    const values = parsed as Partial<AIMonitoringSettings>;
    const reminderMinutes =
      typeof values.reminderMinutes === "number" &&
      VALID_REMINDER_MINUTES.has(values.reminderMinutes)
        ? (values.reminderMinutes as AIMonitoringSettings["reminderMinutes"])
        : defaultAIMonitoringSettings.reminderMinutes;

    return {
      enabled: values.enabled !== false,
      highPriorityAlerts: values.highPriorityAlerts !== false,
      normalPriorityAlerts: values.normalPriorityAlerts !== false,
      unansweredReminders: values.unansweredReminders !== false,
      reminderMinutes,
      replySuggestions: values.replySuggestions !== false,
      inAppPopups: values.inAppPopups !== false,
      browserNotifications: values.browserNotifications === true,
      pushNotifications: values.pushNotifications === true,
    };
  } catch (error) {
    console.error("Could not read AI monitoring settings:", error);
    return defaultAIMonitoringSettings;
  }
}

export function updateAIMonitoringSettings(
  userId: string,
  updates: Partial<AIMonitoringSettings>,
): AIMonitoringSettings {
  const next: AIMonitoringSettings = {
    ...getAIMonitoringSettings(userId),
    ...updates,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        settingsStorageKey(userId),
        JSON.stringify(next),
      );
    } catch (error) {
      console.error("Could not save AI monitoring settings:", error);
    }
    window.dispatchEvent(new Event(SETTINGS_EVENT));
  }
  return next;
}

export function subscribeToAIMonitoringSettings(
  listener: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(SETTINGS_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(SETTINGS_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function readIdSet(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return new Set();
  }
}

function writeIdSet(key: string, values: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    const list = [...values];
    const bounded =
      list.length > MAX_TRACKED_IDS
        ? list.slice(list.length - MAX_TRACKED_IDS)
        : list;
    window.localStorage.setItem(key, JSON.stringify(bounded));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function isMessageDismissed(userId: string, messageId: string): boolean {
  if (!userId || !messageId) return false;
  return readIdSet(`${DISMISSED_KEY_PREFIX}${userId}`).has(messageId);
}

export function markMessageDismissed(userId: string, messageId: string): void {
  if (!userId || !messageId) return;
  const key = `${DISMISSED_KEY_PREFIX}${userId}`;
  const set = readIdSet(key);
  set.add(messageId);
  writeIdSet(key, set);
}

export function hasRemindedForKey(userId: string, reminderKey: string): boolean {
  if (!userId || !reminderKey) return false;
  return readIdSet(`${REMINDED_KEY_PREFIX}${userId}`).has(reminderKey);
}

export function markRemindedForKey(userId: string, reminderKey: string): void {
  if (!userId || !reminderKey) return;
  const key = `${REMINDED_KEY_PREFIX}${userId}`;
  const set = readIdSet(key);
  set.add(reminderKey);
  writeIdSet(key, set);
}

export function savePendingReplyDraft(
  conversationId: string,
  draft: string,
): void {
  if (typeof window === "undefined" || !conversationId || !draft.trim()) return;
  const payload: QuickReplyDraftPayload = {
    conversationId,
    draft: draft.trim(),
    createdAt: Date.now(),
  };
  try {
    window.sessionStorage.setItem(
      `${DRAFT_KEY_PREFIX}${conversationId}`,
      JSON.stringify(payload),
    );
  } catch {
    // Ignore sessionStorage errors
  }
}

export function consumePendingReplyDraft(
  conversationId: string,
): string | null {
  if (typeof window === "undefined" || !conversationId) return null;
  const key = `${DRAFT_KEY_PREFIX}${conversationId}`;
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    window.sessionStorage.removeItem(key);
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const payload = parsed as Partial<QuickReplyDraftPayload>;
    if (
      typeof payload.draft !== "string" ||
      !payload.draft.trim() ||
      (typeof payload.createdAt === "number" &&
        Date.now() - payload.createdAt > 10 * 60 * 1000)
    ) {
      return null;
    }
    return payload.draft;
  } catch {
    return null;
  }
}
