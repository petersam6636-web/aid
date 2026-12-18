export type ChatPreferences = {
  showOnlineStatus: boolean;
  sendSound: boolean;
  receiveSound: boolean;
};

const storageKey = "buzaid:chat-preferences";
const preferenceEvent = "buzaid:chat-preferences-changed";

export const defaultChatPreferences: ChatPreferences = {
  showOnlineStatus: true,
  sendSound: true,
  receiveSound: true,
};

export function getChatPreferences(): ChatPreferences {
  if (typeof window === "undefined") return defaultChatPreferences;

  try {
    const stored = window.localStorage.getItem(storageKey);
    if (!stored) return defaultChatPreferences;
    const parsed: unknown = JSON.parse(stored);
    if (typeof parsed !== "object" || parsed === null) {
      return defaultChatPreferences;
    }

    const values = parsed as Partial<ChatPreferences>;
    return {
      showOnlineStatus: values.showOnlineStatus !== false,
      sendSound: values.sendSound !== false,
      receiveSound: values.receiveSound !== false,
    };
  } catch (error) {
    console.error("Could not read chat preferences:", error);
    return defaultChatPreferences;
  }
}

export function updateChatPreferences(
  updates: Partial<ChatPreferences>,
): ChatPreferences {
  const next = { ...getChatPreferences(), ...updates };
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next));
  } catch (error) {
    console.error("Could not save chat preferences:", error);
  }
  window.dispatchEvent(new Event(preferenceEvent));
  return next;
}

export function subscribeToChatPreferences(
  listener: () => void,
): () => void {
  window.addEventListener(preferenceEvent, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(preferenceEvent, listener);
    window.removeEventListener("storage", listener);
  };
}
