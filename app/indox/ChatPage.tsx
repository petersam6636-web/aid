
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getFriendlyErrorMessage } from "@/lib/errors";

import {
  ArrowLeft,
  Check,
  Download,
  FileText,
  MessageCircle,
  Megaphone,
  MoreHorizontal,
  Search,
  Paperclip,
  Send,
  Sparkles,
  Trash2,
  X,
  Store,
  MapPin,
  LoaderCircle,
  LogIn,
  MessageSquareText,
  CircleAlert,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { uploadToCloudinary } from "@/lib/cloudinary/client";
import UserHeader from "@/components/ui/UserHeader";
import {
  getProjectMembers,
  getLinkedMembers,
  type LinkedMember,
} from "@/lib/chat/linked-members";
import { playReceiveSound, playSendSound, unlockChatSounds } from "@/lib/chat/chat-sounds";
import {
  getChatPreferences,
  subscribeToChatPreferences,
  type ChatPreferences,
} from "@/lib/chat/preferences";
import {
  consumePendingReplyDraft,
  getAIMonitoringSettings,
  subscribeToAIMonitoringSettings,
} from "@/lib/ai/settings";
import {
  defaultAIMonitoringSettings,
  type AIMonitoringSettings,
} from "@/lib/ai/types";
import { triggerPushNotification } from "@/lib/notifications";
import type {
  ChatMessage,
  Json,
  OpenChatResponse,
  SendMultipleMessagesResponse,
} from "@/types";

type MessageAttachment = {
  name: string;
  url: string | null;
  path: string | null;
  type: string;
  size: number;
  pending: boolean;
};

type ConversationSummary = {
  unreadCount: number;
  lastMessage: string;
  lastMessageAt: string | null;
};

type OptimisticMessageAction =
  | { type: "add"; message: ChatMessage }
  | { type: "remove"; messageId: string };

const MAX_CHAT_FILES = 10;

function isJsonRecord(
  value: unknown,
): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNullableString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function readChatMessage(value: unknown): ChatMessage | null {
  if (!isJsonRecord(value)) return null;

  const id = readString(value.id);
  const conversationId = readString(value.conversation_id);
  const senderId = readString(value.sender_id);
  const createdAt = readString(value.created_at);
  if (
    !id ||
    !conversationId ||
    !senderId ||
    !createdAt
  ) {
    return null;
  }

  return {
    id,
    conversation_id: conversationId,
    sender_id: senderId,
    content: readNullableString(value.content),
    is_read: value.is_read === true,
    attachments: value.attachments ?? null,
    user_deleted: value.user_deleted === true,
    link_deleted: value.link_deleted === true,
    created_at: createdAt,
  };
}

function readOpenChatResponse(value: unknown): OpenChatResponse | null {
  if (!isJsonRecord(value)) return null;

  const conversationId = readString(value.conversation_id);
  if (
    !conversationId ||
    !Array.isArray(value.messages) ||
    !value.messages.every((message) => message === null || isJsonRecord(message))
  ) {
    return null;
  }

  return {
    conversation_id: conversationId,
    messages: value.messages.flatMap((message) => {
      const parsed = readChatMessage(message);
      return parsed ? [parsed] : [];
    }),
  };
}

function readSendMultipleMessagesResponse(
  value: unknown,
): SendMultipleMessagesResponse | null {
  if (!isJsonRecord(value)) return null;
  const { success, sent_count, failed_count, total_recipients, results } = value;
  if (
    typeof success !== "boolean" ||
    typeof sent_count !== "number" ||
    typeof failed_count !== "number" ||
    typeof total_recipients !== "number" ||
    !Array.isArray(results)
  ) {
    return null;
  }

  const parsedResults: SendMultipleMessagesResponse["results"] = [];
  for (const result of results) {
    if (!isJsonRecord(result)) return null;
    const userId = readString(result.user_id);
    if (
      !userId ||
      (result.status !== "sent" && result.status !== "failed") ||
      (result.conversation_id !== undefined &&
        typeof result.conversation_id !== "string") ||
      (result.message_id !== undefined &&
        typeof result.message_id !== "string") ||
      (result.error !== undefined && typeof result.error !== "string")
    ) {
      return null;
    }

    parsedResults.push({
      user_id: userId,
      ...(typeof result.conversation_id === "string"
        ? { conversation_id: result.conversation_id }
        : {}),
      ...(typeof result.message_id === "string"
        ? { message_id: result.message_id }
        : {}),
      status: result.status,
      ...(typeof result.error === "string" ? { error: result.error } : {}),
    });
  }

  return {
    success,
    sent_count,
    failed_count,
    total_recipients,
    results: parsedResults,
  };
}

function readMessageAttachments(value: Json | null): MessageAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!isJsonRecord(item)) return [];
    const name = readString(item.name);
    if (!name) return [];
    return [{
      name,
      url: readNullableString(item.url),
      path: readNullableString(item.path),
      type: readString(item.type) ?? "application/octet-stream",
      size: typeof item.size === "number" ? item.size : 0,
      pending: item.pending === true,
    }];
  });
}

function getMessagePreview(message: ChatMessage): string {
  if (message.content?.trim()) return message.content.trim();
  const attachments = readMessageAttachments(message.attachments);
  if (attachments.some((attachment) => attachment.type.startsWith("image/"))) {
    return "Photo";
  }
  return attachments.length > 0 ? "Sent an attachment" : "";
}

async function loadConversationSummaries(
  supabase: ReturnType<typeof createClient>,
  members: LinkedMember[],
  userId: string,
  visibilityColumn: "user_deleted" | "link_deleted",
): Promise<Record<string, ConversationSummary>> {
  const conversationIds = [
    ...new Set(
      members.flatMap((member) =>
        member.conversation_id &&
        !member.is_announcement &&
        member.conversation_id !== "announcement"
          ? [member.conversation_id]
          : [],
      ),
    ),
  ];

  const summaries = await Promise.all(
    conversationIds.map(async (conversationId) => {
      const [lastMessageResult, unreadResult] = await Promise.all([
        supabase
          .from("messages")
          .select("id,conversation_id,sender_id,content,is_read,attachments,user_deleted,link_deleted,created_at")
          .eq("conversation_id", conversationId)
          .eq(visibilityColumn, false)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from("messages")
          .select("id", { count: "exact", head: true })
          .eq("conversation_id", conversationId)
          .neq("sender_id", userId)
          .or("is_read.eq.false,is_read.is.null")
          .eq(visibilityColumn, false),
      ]);
      if (lastMessageResult.error) throw lastMessageResult.error;
      if (unreadResult.error) throw unreadResult.error;

      const message = lastMessageResult.data
        ? readChatMessage(lastMessageResult.data)
        : null;
      return [
        conversationId,
        {
          unreadCount: unreadResult.count ?? 0,
          lastMessage: message ? getMessagePreview(message) : "",
          lastMessageAt: message?.created_at ?? null,
        },
      ] as const;
    }),
  );

  return Object.fromEntries(summaries);
}

async function uploadChatFile(
  supabase: ReturnType<typeof createClient>,
  file: File,
  conversationId: string,
  userId: string,
): Promise<MessageAttachment> {
  if (file.type.startsWith("image/")) {
    const asset = await uploadToCloudinary(file, "chat-attachment");
    if (!asset.secureUrl) {
      throw new Error(`Cloudinary did not return a URL for ${file.name}.`);
    }
    return {
      name: file.name,
      url: asset.secureUrl,
      path: asset.publicId,
      type: file.type,
      size: file.size,
      pending: false,
    };
  }

  const safeName = file.name.replace(/[^\w.-]/g, "_");
  const path = `chat/${conversationId}/${userId}/${crypto.randomUUID()}-${safeName}`;
  const { error } = await supabase.storage.from("attachments").upload(path, file, {
    contentType: file.type || "application/octet-stream",
    upsert: false,
  });
  if (error) throw error;

  const { data } = supabase.storage.from("attachments").getPublicUrl(path);
  return {
    name: file.name,
    url: data.publicUrl,
    path,
    type: file.type || "application/octet-stream",
    size: file.size,
    pending: false,
  };
}


// =========================================================
// BUSINESS AVATAR
// =========================================================

function BusinessAvatar({
  member,
  size = "normal",
}: {
  member: LinkedMember;
  size?: "normal" | "large";
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const image = member.business_logo?.trim() || null;

  const showImage = Boolean(image && image !== failedUrl);

  const initials = member.business_name
    ?.trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase() || "B";

  return (
    <div
      className={`
        flex shrink-0 items-center justify-center
        overflow-hidden rounded-full
        bg-blue-50 font-bold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300
        ${size === "large"
          ? "h-14 w-14 text-lg"
          : "h-12 w-12 text-sm"}
      `}
    >
      {showImage && image ? (
        <img
          src={image}
          alt={member.business_name}
          className="h-full w-full object-cover"
          onError={() => setFailedUrl(image)}
        />
      ) : (
        initials
      )}
    </div>
  );
}


// =========================================================
// MAIN CHAT PAGE
// =========================================================

export default function ChatPage() {
  const supabase = useMemo(() => createClient(), []);
  const pathname = usePathname();
  const isCustomerInbox =
    pathname === "/indox" || pathname === "/inbox";
  const isInbox = isCustomerInbox || pathname === "/user/inbox";
  const inboxHref = isCustomerInbox
    ? pathname
    : "/user/inbox";
  const inboxHomeHref = isCustomerInbox ? "/home" : "/user/queue";
  const inboxProfileHref = isCustomerInbox ? "/settings" : "/user/settings";
  const messageVisibilityColumn = isCustomerInbox
    ? "link_deleted"
    : "user_deleted";

  // =========================================
  // MEMBER STATE
  // =========================================

  const [members, setMembers] = useState<LinkedMember[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [businessProjectId, setBusinessProjectId] = useState<string | null>(null);

  const [selectedMemberUserId, setSelectedMemberUserId] =
    useState<string | null>(null);

  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);

  const [authRequired, setAuthRequired] = useState(false);

  // =========================================
  // CHAT STATE
  // =========================================

  const [conversationId, setConversationId] =
    useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [optimisticMessages, updateOptimisticMessages] = useOptimistic(
    messages,
    (current, action: OptimisticMessageAction) => {
      if (action.type === "remove") {
        return current.filter((message) => message.id !== action.messageId);
      }
      if (current.some((message) => message.id === action.message.id)) {
        return current;
      }
      return [...current, action.message].sort(
        (left, right) =>
          new Date(left.created_at).getTime() -
          new Date(right.created_at).getTime(),
      );
    },
  );
  const [, startTransition] = useTransition();

  const [chatLoading, setChatLoading] = useState(false);

  const [chatError, setChatError] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [messageSummaries, setMessageSummaries] = useState<
    Record<string, ConversationSummary>
  >({});
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [chatPreferences, setChatPreferences] =
    useState<ChatPreferences>(() => getChatPreferences());
  const [aiSettings, setAiSettings] = useState<AIMonitoringSettings>(
    defaultAIMonitoringSettings,
  );
  const [aiDraftActive, setAiDraftActive] = useState(false);
  const [aiDraftLoading, setAiDraftLoading] = useState(false);
  const [aiDraftError, setAiDraftError] = useState<string | null>(null);
  const [openMessageActionsId, setOpenMessageActionsId] = useState<string | null>(null);
  const [deleteMessageError, setDeleteMessageError] = useState<string | null>(null);
  const [announcementMenuOpen, setAnnouncementMenuOpen] = useState(false);
  const [announcementDialogOpen, setAnnouncementDialogOpen] = useState(false);
  const [announcementDraft, setAnnouncementDraft] = useState("");
  const [announcementStatus, setAnnouncementStatus] = useState<{
    type: "pending" | "success" | "error";
    message: string;
  } | null>(null);

  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [remoteTyping, setRemoteTyping] = useState<{
    conversationId: string;
    memberId: string;
    isTyping: boolean;
  } | null>(null);
  const [presenceSnapshot, setPresenceSnapshot] = useState<{
    conversationId: string;
    memberId: string;
    online: boolean;
    available: boolean;
  } | null>(null);

  const requestId = useRef(0);
  const autoOpenedProjectId = useRef<string | null>(null);
  const refreshedConversationKey = useRef<string | null>(null);
  const selectedConversationIdRef = useRef<string | null>(null);
  const realtimeMessageIds = useRef(new Set<string>());
  const presenceChannelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);
  const lastTypingSentAtRef = useRef(0);
  const remoteTypingTimerRef = useRef<number | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const announcementInputRef = useRef<HTMLTextAreaElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const summaryRequestId = useRef(0);

  const emitTyping = useCallback(
    (isTyping: boolean) => {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }

      const channel = presenceChannelRef.current;
      const activeConversationId = selectedConversationIdRef.current;
      if (!channel || !activeConversationId || !currentUserId) return;

      const now = Date.now();
      if (isTyping) {
        if (now - lastTypingSentAtRef.current >= 1_200) {
          lastTypingSentAtRef.current = now;
          void channel.send({
            type: "broadcast",
            event: "typing",
            payload: { user_id: currentUserId, typing: true },
          });
        }
        typingStopTimerRef.current = window.setTimeout(() => {
          typingStopTimerRef.current = null;
          lastTypingSentAtRef.current = 0;
          void channel.send({
            type: "broadcast",
            event: "typing",
            payload: { user_id: currentUserId, typing: false },
          });
        }, 2_500);
      } else if (lastTypingSentAtRef.current > 0) {
        lastTypingSentAtRef.current = 0;
        void channel.send({
          type: "broadcast",
          event: "typing",
          payload: { user_id: currentUserId, typing: false },
        });
      }
    },
    [currentUserId],
  );

  useEffect(() => {
    const textarea = announcementInputRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 280)}px`;
  }, [announcementDraft, announcementDialogOpen]);

  useEffect(
    () => () => {
      if (longPressTimer.current !== null) {
        window.clearTimeout(longPressTimer.current);
      }
    },
    [],
  );

  const visibleMessages = useMemo(
    () =>
      optimisticMessages.filter(
        (message) => message[messageVisibilityColumn] !== true,
      ),
    [messageVisibilityColumn, optimisticMessages],
  );
  const lastVisibleMessageId = visibleMessages.at(-1)?.id ?? null;

  useEffect(() => {
    if (!lastVisibleMessageId) return;
    const frame = window.requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [conversationId, lastVisibleMessageId]);

  useEffect(() => {
    const syncPreferences = () => setChatPreferences(getChatPreferences());
    syncPreferences();
    return subscribeToChatPreferences(syncPreferences);
  }, []);

  useEffect(() => {
    if (isCustomerInbox || !currentUserId) return;
    const syncAI = () => setAiSettings(getAIMonitoringSettings(currentUserId));
    syncAI();
    return subscribeToAIMonitoringSettings(syncAI);
  }, [currentUserId, isCustomerInbox]);

  useEffect(() => {
    selectedConversationIdRef.current = conversationId;
  }, [conversationId]);

  useEffect(() => {
    if (!currentUserId || members.length === 0) return;
    const conversationIds = [
      ...new Set(
        members.flatMap((member) =>
          member.conversation_id &&
          !member.is_announcement &&
          member.conversation_id !== "announcement"
            ? [member.conversation_id]
            : [],
        ),
      ),
    ];
    if (conversationIds.length === 0) return;

    const channels = conversationIds.map((id) =>
      supabase
        .channel(`chat-messages:${currentUserId}:${id}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "messages",
            filter: `conversation_id=eq.${id}`,
          },
          (payload) => {
            const message = readChatMessage(payload.new);
            if (!message) return;

            if (payload.eventType === "INSERT") {
              if (realtimeMessageIds.current.has(message.id)) return;
              realtimeMessageIds.current.add(message.id);
              if (realtimeMessageIds.current.size > 500) {
                const oldestId = realtimeMessageIds.current.values().next().value;
                if (oldestId) realtimeMessageIds.current.delete(oldestId);
              }

              if (message[messageVisibilityColumn] === true) return;
              const isSelected =
                selectedConversationIdRef.current === message.conversation_id;
              const isIncoming = message.sender_id !== currentUserId;
              const shownMessage =
                isIncoming && isSelected
                  ? { ...message, is_read: true }
                  : message;

              if (isSelected) {
                setMessages((previous) =>
                  previous.some((item) => item.id === message.id)
                    ? previous
                    : [...previous, shownMessage].sort(
                        (left, right) =>
                          new Date(left.created_at).getTime() -
                          new Date(right.created_at).getTime(),
                      ),
                );
              }

              if (isIncoming && isSelected && !message.is_read) {
                void supabase
                  .from("messages")
                  .update({ is_read: true })
                  .eq("id", message.id)
                  .then(({ error: markReadError }) => {
                    if (markReadError) {
                      console.error(
                        "Could not mark incoming chat message as read:",
                        markReadError,
                      );
                    }
                  });
              }

              const isUnreadIncoming = isIncoming && message.is_read !== true;

              setMessageSummaries((previous) => ({
                ...previous,
                [message.conversation_id]: {
                  unreadCount: isIncoming
                    ? isSelected
                      ? 0
                      : isUnreadIncoming
                        ? (previous[message.conversation_id]?.unreadCount ?? 0) + 1
                        : previous[message.conversation_id]?.unreadCount ?? 0
                    : previous[message.conversation_id]?.unreadCount ?? 0,
                  lastMessage: getMessagePreview(message),
                  lastMessageAt: message.created_at,
                },
              }));
              if (isIncoming) {
                void unlockChatSounds().then(playReceiveSound);
              }
              window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
              return;
            }

            if (payload.eventType === "UPDATE") {
              if (message[messageVisibilityColumn] === true) {
                setMessages((previous) =>
                  previous.filter((item) => item.id !== message.id),
                );
              } else {
                setMessages((previous) =>
                  previous.map((item) =>
                    item.id === message.id ? message : item,
                  ),
                );
              }

              void loadConversationSummaries(
                supabase,
                members,
                currentUserId,
                messageVisibilityColumn,
              )
                .then((summaries) => {
                  setMessageSummaries((previous) => ({
                    ...previous,
                    ...summaries,
                  }));
                  window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
                })
                .catch((summaryError: unknown) => {
                  console.error("Could not refresh chat unread counts:", summaryError);
                });
            }
          },
        )
        .subscribe(),
    );

    return () => {
      channels.forEach((channel) => {
        void supabase.removeChannel(channel);
      });
    };
  }, [
    currentUserId,
    members,
    messageVisibilityColumn,
    supabase,
  ]);


  // =========================================
  // FETCH LINKED BUSINESSES
  // =========================================

  const fetchMembers = useCallback(async (forceRefresh = false, silent = false) => {
    try {
      const {
        data: sessionData,
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;
      if (!silent) setLoading(true);
      setError(null);
      setAuthRequired(false);
      if (!sessionData.session) {
        setCurrentUserId(null);
        setBusinessProjectId(null);
        setMembers([]);
        setMessageSummaries({});
        setAuthRequired(true);
        return;
      }

      const {
        data: authData,
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!authData.user) {
        setCurrentUserId(null);
        setBusinessProjectId(null);
        setMembers([]);
        setMessageSummaries({});
        setAuthRequired(true);
        return;
      }

      setAuthRequired(false);
      setCurrentUserId(authData.user.id);

      let loadedMembers: LinkedMember[];
      if (isCustomerInbox) {
        setBusinessProjectId(null);
        loadedMembers = await getLinkedMembers(
          supabase,
          authData.user.id,
          forceRefresh,
        );
      } else {
        const { data: project, error: projectError } = await supabase
          .from("project")
          .select("id")
          .eq("user_id", authData.user.id)
          .maybeSingle();
        if (projectError) throw projectError;
        if (!project) {
          throw new Error("The business project could not be found.");
        }
        setBusinessProjectId(project.id);
        loadedMembers = await getProjectMembers(
          supabase,
          authData.user.id,
          project.id,
          forceRefresh,
        );
      }
      setMembers(loadedMembers);
      const request = ++summaryRequestId.current;
      void loadConversationSummaries(
        supabase,
        loadedMembers,
        authData.user.id,
        messageVisibilityColumn,
      )
        .then((summaries) => {
          if (summaryRequestId.current === request) {
            if (isCustomerInbox) {
              setMessageSummaries(summaries);
              window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
              return;
            }

            void Promise.all([
              supabase
                .from("user_messages")
                .select("id,content,attachments,is_read,created_at")
                .eq("user_id", authData.user.id)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle(),
              supabase
                .from("user_messages")
                .select("id", { count: "exact", head: true })
                .eq("user_id", authData.user.id)
                .or("is_read.eq.false,is_read.is.null"),
            ]).then(([latestResult, unreadResult]) => {
              if (summaryRequestId.current !== request) return;
              if (latestResult.error || unreadResult.error) {
                console.error(
                  "Could not load announcement previews:",
                  latestResult.error ?? unreadResult.error,
                );
                setMessageSummaries(summaries);
                window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
                return;
              }
              const latest = latestResult.data;
              const hasAttachment =
                Array.isArray(latest?.attachments) &&
                latest.attachments.length > 0;
              setMessageSummaries({
                ...summaries,
                announcement: {
                  unreadCount: unreadResult.count ?? 0,
                  lastMessage:
                    latest?.content?.trim() ||
                    (hasAttachment ? "Announcement attachment" : "") ||
                    "No announcements yet",
                  lastMessageAt: latest?.created_at ?? null,
                },
              });
              window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
            });
          }
        })
        .catch((summaryError: unknown) => {
          console.error("Could not load inbox message previews:", summaryError);
        });
    } catch (fetchError) {
      setAuthRequired(false);
      console.error("Could not load linked chat members:", fetchError);
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Could not load your connected businesses.",
      );
      setMembers([]);
      setMessageSummaries({});
    } finally {
      if (!silent) setLoading(false);
    }
  }, [isCustomerInbox, messageVisibilityColumn, supabase]);


  // =========================================
  // INITIAL FETCH
  // =========================================

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  useEffect(() => {
    if (!currentUserId) return;
    let active = true;
    let refreshTimer: number | null = null;
    const refreshMembers = () => {
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        if (active) void fetchMembers(true, true);
      }, 100);
    };
    const linkColumn = isCustomerInbox ? "link_user_id" : "user_id";
    const channel = supabase
      .channel(`chat-links:${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "links",
          filter: `${linkColumn}=eq.${currentUserId}`,
        },
        refreshMembers,
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live linked-chat updates are unavailable:", status);
        }
      });

    window.addEventListener("buzaid:linked-members-updated", refreshMembers);
    return () => {
      active = false;
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
      window.removeEventListener("buzaid:linked-members-updated", refreshMembers);
      void supabase.removeChannel(channel);
    };
  }, [currentUserId, fetchMembers, isCustomerInbox, supabase]);

  useEffect(() => {
    if (!currentUserId || isCustomerInbox) return;

    const announcementChannel = supabase
      .channel(`chat-announcements:${currentUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_messages",
          filter: `user_id=eq.${currentUserId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as {
              id?: string;
              conversation_id?: string | null;
              content?: string | null;
              attachments?: unknown;
              is_read?: boolean | null;
              created_at?: string;
            };
            const rowId = typeof row?.id === "string" ? row.id : "";
            const isSelected =
              selectedConversationIdRef.current === "announcement";
            const isUnread = row.is_read !== true;
            const createdAt =
              typeof row.created_at === "string"
                ? row.created_at
                : new Date().toISOString();
            const hasAttachment =
              Array.isArray(row.attachments) && row.attachments.length > 0;
            const preview =
              (typeof row.content === "string" && row.content.trim()) ||
              (hasAttachment ? "Announcement attachment" : "") ||
              "New announcement";

            if (rowId && !realtimeMessageIds.current.has(`ann:${rowId}`)) {
              realtimeMessageIds.current.add(`ann:${rowId}`);

              if (isSelected) {
                const liveMessage: ChatMessage = {
                  id: rowId,
                  conversation_id:
                    typeof row.conversation_id === "string"
                      ? row.conversation_id
                      : "announcement",
                  sender_id: "announcement",
                  content: typeof row.content === "string" ? row.content : "",
                  is_read: true,
                  attachments: Array.isArray(row.attachments)
                    ? row.attachments
                    : null,
                  user_deleted: false,
                  link_deleted: false,
                  created_at: createdAt,
                };
                setMessages((previous) =>
                  previous.some((item) => item.id === rowId)
                    ? previous
                    : [...previous, liveMessage].sort(
                        (left, right) =>
                          new Date(left.created_at).getTime() -
                          new Date(right.created_at).getTime(),
                      ),
                );
                if (isUnread) {
                  void supabase
                    .from("user_messages")
                    .update({ is_read: true })
                    .eq("id", rowId)
                    .eq("user_id", currentUserId)
                    .then(({ error: markReadError }) => {
                      if (markReadError) {
                        console.error(
                          "Could not mark announcement as read:",
                          markReadError,
                        );
                      }
                    });
                }
              }

              setMessageSummaries((previous) => ({
                ...previous,
                announcement: {
                  unreadCount: isSelected
                    ? 0
                    : (previous.announcement?.unreadCount ?? 0) +
                      (isUnread ? 1 : 0),
                  lastMessage: preview,
                  lastMessageAt: createdAt,
                },
              }));

              if (isUnread) {
                void unlockChatSounds().then(playReceiveSound);
              }
            }
          }

          void fetchMembers(true, true);
          window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        },
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Live announcement updates are unavailable:", status);
        }
      });

    return () => {
      void supabase.removeChannel(announcementChannel);
    };
  }, [currentUserId, fetchMembers, isCustomerInbox, supabase]);

  // =========================================
  // FILTER BUSINESSES
  // =========================================

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return members
      .filter((member) => {
        const summaryKey = member.is_announcement
          ? "announcement"
          : member.conversation_id;
        const summary = summaryKey ? messageSummaries[summaryKey] : undefined;
        if (unreadOnly && (!summary || summary.unreadCount === 0)) {
          return false;
        }
        if (!query) return true;

        const location = [
          member.city,
          member.town,
          member.suburb,
          member.country,
        ]
          .filter(Boolean)
          .join(" ");

        return (
          member.business_name?.toLowerCase().includes(query) ||
          member.category?.toLowerCase().includes(query) ||
          member.description?.toLowerCase().includes(query) ||
          location.toLowerCase().includes(query) ||
          summary?.lastMessage.toLowerCase().includes(query)
        );
      })
      .sort((left, right) => {
        const leftKey = left.is_announcement
          ? "announcement"
          : left.conversation_id;
        const rightKey = right.is_announcement
          ? "announcement"
          : right.conversation_id;
        const leftSummary = leftKey ? messageSummaries[leftKey] : undefined;
        const rightSummary = rightKey ? messageSummaries[rightKey] : undefined;
        const leftHasUnread = (leftSummary?.unreadCount ?? 0) > 0;
        const rightHasUnread = (rightSummary?.unreadCount ?? 0) > 0;
        if (rightHasUnread !== leftHasUnread) {
          return rightHasUnread ? 1 : -1;
        }
        const leftMessageMs = new Date(
          leftSummary?.lastMessageAt ?? left.linked_at,
        ).getTime();
        const rightMessageMs = new Date(
          rightSummary?.lastMessageAt ?? right.linked_at,
        ).getTime();
        const safeLeftMs = Number.isFinite(leftMessageMs) ? leftMessageMs : 0;
        const safeRightMs = Number.isFinite(rightMessageMs) ? rightMessageMs : 0;
        if (safeRightMs !== safeLeftMs) {
          return safeRightMs - safeLeftMs;
        }
        return (
          (rightSummary?.unreadCount ?? 0) -
          (leftSummary?.unreadCount ?? 0)
        );
      });
  }, [members, messageSummaries, search, unreadOnly]);
  const unreadConversationCount = useMemo(
    () =>
      Object.values(messageSummaries).filter(
        (summary) => summary.unreadCount > 0,
      ).length,
    [messageSummaries],
  );
  const totalUnreadMessageCount = useMemo(
    () =>
      Object.values(messageSummaries).reduce(
        (sum, summary) => sum + Math.max(summary.unreadCount, 0),
        0,
      ),
    [messageSummaries],
  );


  // =========================================
  // SELECTED BUSINESS
  // =========================================

  const selectedMember = useMemo(() => {
    return members.find(
      (member) => member.user_id === selectedMemberUserId
    ) ?? null;
  }, [members, selectedMemberUserId]);

  useEffect(() => {
    if (!selectedMemberUserId || selectedMember) return;
    requestId.current += 1;
    selectedConversationIdRef.current = null;
    setSelectedMemberUserId(null);
    setConversationId(null);
    setMessages([]);
    setMessageDraft("");
    setSelectedFiles([]);
    setMobileChatOpen(false);
    setChatLoading(false);
  }, [selectedMember, selectedMemberUserId]);

  const selectedPresence =
    presenceSnapshot?.conversationId === conversationId &&
    presenceSnapshot.memberId === selectedMember?.user_id
      ? presenceSnapshot
      : null;
  const selectedMemberOnline = selectedPresence?.online ?? false;
  const isSelectedMemberTyping =
    Boolean(
      remoteTyping?.isTyping &&
        remoteTyping.conversationId === conversationId &&
        remoteTyping.memberId === selectedMember?.user_id,
    );
  const selectedPresenceLabel = !chatPreferences.showOnlineStatus
    ? "Online status hidden"
    : selectedPresence
      ? selectedPresence.available
        ? selectedMemberOnline
          ? "Online"
          : "Offline"
        : "Status unavailable"
      : "Checking status...";

  useEffect(() => {
    if (!conversationId || !currentUserId || !selectedMember) {
      presenceChannelRef.current = null;
      return;
    }

    const activeMemberId = selectedMember.user_id;
    const channel = supabase.channel(`chat-presence:${conversationId}`, {
      config: {
        presence: { key: currentUserId },
        broadcast: { self: false },
      },
    });
    presenceChannelRef.current = channel;

    const clearRemoteTyping = () => {
      if (remoteTypingTimerRef.current !== null) {
        window.clearTimeout(remoteTypingTimerRef.current);
        remoteTypingTimerRef.current = null;
      }
      setRemoteTyping(null);
    };

    const updatePresence = () => {
      if (!chatPreferences.showOnlineStatus) return;
      const state = channel.presenceState();
      setPresenceSnapshot({
        conversationId,
        memberId: activeMemberId,
        online: Boolean(state[activeMemberId]?.length),
        available: true,
      });
    };

    channel.on("broadcast", { event: "typing" }, (event) => {
      const payload = event.payload as { user_id?: unknown; typing?: unknown } | undefined;
      if (!payload || payload.user_id !== activeMemberId) return;
      const typing = payload.typing === true;
      if (remoteTypingTimerRef.current !== null) {
        window.clearTimeout(remoteTypingTimerRef.current);
        remoteTypingTimerRef.current = null;
      }
      setRemoteTyping({
        conversationId,
        memberId: activeMemberId,
        isTyping: typing,
      });
      if (typing) {
        remoteTypingTimerRef.current = window.setTimeout(() => {
          remoteTypingTimerRef.current = null;
          setRemoteTyping(null);
        }, 3_500);
      }
    });

    if (chatPreferences.showOnlineStatus) {
      channel.on("presence", { event: "sync" }, updatePresence);
    }

    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        if (chatPreferences.showOnlineStatus) {
          void channel
            .track({
              user_id: currentUserId,
              online_at: new Date().toISOString(),
            })
            .then((trackStatus) => {
              if (trackStatus !== "ok") {
                console.error("Could not publish chat presence:", trackStatus);
                setPresenceSnapshot({
                  conversationId,
                  memberId: activeMemberId,
                  online: false,
                  available: false,
                });
              }
            });
        } else {
          setPresenceSnapshot({
            conversationId,
            memberId: activeMemberId,
            online: false,
            available: false,
          });
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Chat presence is unavailable:", status);
        setPresenceSnapshot({
          conversationId,
          memberId: activeMemberId,
          online: false,
          available: false,
        });
      }
    });

    return () => {
      if (typingStopTimerRef.current !== null) {
        window.clearTimeout(typingStopTimerRef.current);
        typingStopTimerRef.current = null;
      }
      if (lastTypingSentAtRef.current > 0) {
        lastTypingSentAtRef.current = 0;
        void channel.send({
          type: "broadcast",
          event: "typing",
          payload: { user_id: currentUserId, typing: false },
        });
      }
      clearRemoteTyping();
      if (presenceChannelRef.current === channel) {
        presenceChannelRef.current = null;
      }
      void supabase.removeChannel(channel);
    };
  }, [
    chatPreferences.showOnlineStatus,
    conversationId,
    currentUserId,
    selectedMember,
    supabase,
  ]);


  // =========================================
  // OPEN OR CREATE CONVERSATION
  // =========================================

  const handleSelectMember = useCallback(async (member: LinkedMember) => {

    // Track each selection to prevent old requests
    // from replacing a newer selected conversation.

    const currentRequest = ++requestId.current;

    emitTyping(false);
    setSelectedMemberUserId(member.user_id);

    setMobileChatOpen(true);

    selectedConversationIdRef.current = null;
    setConversationId(null);

    setMessages([]);

    setChatError(null);
    setSendError(null);
    setMessageDraft("");
    setOpenMessageActionsId(null);

    setChatLoading(true);


    try {

      let loginUserId = currentUserId;

      // Get authenticated user if not already loaded.

      if (!loginUserId) {

        const { data: authData, error: authError } =
          await supabase.auth.getUser();

        if (authError || !authData.user) {
          throw new Error(
            authError?.message || "Please sign in to continue."
          );
        }

        loginUserId = authData.user.id;

        setCurrentUserId(loginUserId);
      }

      if (member.is_announcement) {
        if (isCustomerInbox) {
          setChatLoading(false);
          return;
        }
        const { data, error: announcementError } = await supabase
          .from("user_messages")
          .select("*")
          .eq("user_id", loginUserId)
          .order("created_at", { ascending: true });
        if (announcementError) throw announcementError;
        if (currentRequest !== requestId.current) return;

        const announcementMessages = (data ?? []).flatMap((row, index) => {
          if (!row || typeof row !== "object") return [];
          const record = row as Record<string, unknown>;
          const attachments = Array.isArray(record.attachments)
            ? record.attachments
            : null;
          const content =
            typeof record.content === "string"
              ? record.content
              : null;
          if (!content && (!attachments || attachments.length === 0)) return [];
          const id =
            typeof record.id === "string"
              ? record.id
              : `announcement-${typeof record.created_at === "string" ? record.created_at : index}`;
          const createdAt =
            typeof record.created_at === "string"
              ? record.created_at
              : new Date().toISOString();
          return [{
            id,
            conversation_id:
              typeof record.conversation_id === "string"
                ? record.conversation_id
                : "announcement",
            sender_id: "announcement",
            content: content ?? "",
            is_read: typeof record.is_read === "boolean" ? record.is_read : false,
            attachments,
            user_deleted: false,
            link_deleted: false,
            created_at: createdAt,
          } satisfies ChatMessage];
        });
        setConversationId("announcement");
        selectedConversationIdRef.current = "announcement";
        setMessages(announcementMessages);
        const unreadAnnouncementIds = (data ?? [])
          .map((row) => row as Record<string, unknown>)
          .filter((row) => row.is_read !== true)
          .map((row) => row.id)
          .filter((id): id is string => typeof id === "string");
        if (unreadAnnouncementIds.length > 0) {
          const { error: markReadError } = await supabase
            .from("user_messages")
            .update({ is_read: true })
            .eq("user_id", loginUserId)
            .in("id", unreadAnnouncementIds);
          if (markReadError) {
            console.error("Could not mark announcements as read:", markReadError);
          }
        }
        setMessages((current) =>
          current.map((message) => ({ ...message, is_read: true })),
        );
        const latestAnnouncement = announcementMessages.at(-1);
        setMessageSummaries((previous) => ({
          ...previous,
          announcement: {
            unreadCount: 0,
            lastMessage: latestAnnouncement
              ? getMessagePreview(latestAnnouncement) || "Announcement attachment"
              : "No announcements yet",
            lastMessageAt: latestAnnouncement?.created_at ?? null,
          },
        }));
        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        setChatLoading(false);
        return;
      }

      // =====================================
      // CALL SUPABASE FUNCTION
      // =====================================

      const conversationProjectId = isCustomerInbox
        ? member.project_id
        : businessProjectId;
      if (!conversationProjectId) {
        throw new Error("The business project could not be identified.");
      }

      let chatResponse: Json;
      if (!isCustomerInbox && member.conversation_id) {
        const { data: messageRows, error: messagesError } = await supabase
          .from("messages")
          .select(
            "id,conversation_id,sender_id,content,is_read,attachments,user_deleted,link_deleted,created_at",
          )
          .eq("conversation_id", member.conversation_id)
          .order("created_at", { ascending: true });
        if (messagesError) throw messagesError;

        chatResponse = {
          conversation_id: member.conversation_id,
          messages: messageRows ?? [],
        };
      } else {
        const { data, error: rpcError } = await supabase.rpc(
          "get_or_create_chat",
          {
            p_login_user_id: loginUserId,
            p_member_user_id: member.user_id,
            p_project_id: conversationProjectId,
          },
        );
        if (rpcError) throw new Error(rpcError.message);
        chatResponse = data;
      }


      // Ignore results from an older selection.

      if (currentRequest !== requestId.current) return;


      const result = readOpenChatResponse(chatResponse);
      if (!result) throw new Error("The conversation response was invalid.");

      const unreadMessageIds = result.messages
        .filter(
          (message) =>
            message.sender_id !== loginUserId &&
            !message.is_read &&
            message[messageVisibilityColumn] !== true,
        )
        .map((message) => message.id);
      let messagesToShow = result.messages;
      if (unreadMessageIds.length > 0) {
        const { error: markReadError } = await supabase
          .from("messages")
          .update({ is_read: true })
          .in("id", unreadMessageIds);

        if (markReadError) {
          console.error("Could not mark incoming chat messages as read:", markReadError);
        } else {
          const unreadIds = new Set(unreadMessageIds);
          messagesToShow = result.messages.map((message) =>
            unreadIds.has(message.id) ? { ...message, is_read: true } : message,
          );
        }
      }


      // =====================================
      // STORE CONVERSATION
      // =====================================

      setConversationId(result.conversation_id);
      selectedConversationIdRef.current = result.conversation_id;

      setMessages(messagesToShow);
      setSelectedMemberUserId(member.user_id);
      setAiDraftError(null);
      if (!isCustomerInbox) {
        const pendingDraft = consumePendingReplyDraft(result.conversation_id);
        if (pendingDraft && getAIMonitoringSettings(loginUserId).replySuggestions) {
          setMessageDraft(pendingDraft);
          setAiDraftActive(true);
          window.setTimeout(() => messageInputRef.current?.focus(), 60);
        } else {
          setAiDraftActive(false);
        }
      }
      const lastMessage = messagesToShow
        .filter((message) => message[messageVisibilityColumn] !== true)
        .at(-1);
      setMessageSummaries((previous) => ({
        ...previous,
        [result.conversation_id]: {
          unreadCount: 0,
          lastMessage: lastMessage ? getMessagePreview(lastMessage) : "",
          lastMessageAt: lastMessage?.created_at ?? null,
        },
      }));
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));


      // Update the member's conversation ID locally.

      setMembers((previous) =>
        previous.map((item) =>
          item.user_id === member.user_id
            ? {
                ...item,
                conversation_id: result.conversation_id,
              }
            : item
        )
      );

    } catch (err) {

      if (currentRequest === requestId.current) {

        setChatError(
          getFriendlyErrorMessage(
            err,
            "We couldn't open this conversation right now. Please try again.",
            "ChatPage open conversation",
          )
        );

      }

    } finally {

      if (currentRequest === requestId.current) {
        setChatLoading(false);
      }

    }

  }, [
    businessProjectId,
    currentUserId,
    emitTyping,
    isCustomerInbox,
    messageVisibilityColumn,
    supabase,
  ]);

  const clearLongPressTimer = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleMessageTouchStart = (messageId: string) => {
    clearLongPressTimer();
    longPressTimer.current = window.setTimeout(() => {
      setOpenMessageActionsId(messageId);
      longPressTimer.current = null;
    }, 550);
  };

  const handleMessageDelete = (message: ChatMessage, permanently: boolean) => {
    if (!currentUserId) return;
    if (permanently && message.sender_id !== currentUserId) {
      setDeleteMessageError("You can only permanently delete messages you sent.");
      return;
    }

    setDeleteMessageError(null);
    setOpenMessageActionsId(null);
    startTransition(() => {
      updateOptimisticMessages({ type: "remove", messageId: message.id });
    });
    setMessages((previous) =>
      previous.filter((item) => item.id !== message.id),
    );

    void (async () => {
      try {
        const updates = permanently
        ? { user_deleted: true, link_deleted: true }
        : { [messageVisibilityColumn]: true };
        let deleteQuery = supabase
          .from("messages")
          .update(updates)
          .eq("id", message.id);
        if (permanently) {
          deleteQuery = deleteQuery.eq("sender_id", currentUserId);
        }

        const { data, error: deleteError } = await deleteQuery.select("id");
        if (deleteError) throw deleteError;
        if (!data?.length) {
          throw new Error("This message could not be deleted. Refresh and try again.");
        }

        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        void fetchMembers(true);
      } catch (deleteFailure) {
        console.error("Could not delete chat message:", deleteFailure);
        setMessages((previous) =>
          [...previous, message].sort(
            (left, right) =>
              new Date(left.created_at).getTime() -
              new Date(right.created_at).getTime(),
          ),
        );
        setDeleteMessageError(
          deleteFailure instanceof Error
            ? deleteFailure.message
            : "The message could not be deleted. Please try again.",
        );
      }
    })();
  };

  const handleSendMessage = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const content = messageDraft.trim();
    if (
      (!content && selectedFiles.length === 0) ||
      !conversationId ||
      !currentUserId ||
      sendingMessage
    ) return;

    const targetConversationId = conversationId;
    const previousSummary = messageSummaries[targetConversationId];
    const filesToSend = selectedFiles;
    const optimisticId = `optimistic-${crypto.randomUUID()}`;
    const createdAt = new Date().toISOString();
    const optimisticMessage: ChatMessage = {
      id: optimisticId,
      conversation_id: targetConversationId,
      sender_id: currentUserId,
      content: content || null,
      is_read: false,
      attachments: filesToSend.map((file) => ({
        name: file.name,
        url: null,
        path: null,
        type: file.type || "application/octet-stream",
        size: file.size,
        pending: true,
      })),
      user_deleted: false,
      link_deleted: false,
      created_at: createdAt,
    };
    emitTyping(false);
    setMessageDraft("");
    setAiDraftActive(false);
    setAiDraftError(null);
    setSelectedFiles([]);
    setSendingMessage(true);
    setSendError(null);
    setFileError(null);
    void unlockChatSounds().then(playSendSound);
    setMessageSummaries((previous) => ({
      ...previous,
      [targetConversationId]: {
        unreadCount: previous[targetConversationId]?.unreadCount ?? 0,
        lastMessage:
          getMessagePreview(optimisticMessage) || "Message sending...",
        lastMessageAt: createdAt,
      },
    }));

    startTransition(async () => {
      updateOptimisticMessages({ type: "add", message: optimisticMessage });
      try {
        const uploadedAttachments = await Promise.all(
          filesToSend.map((file) =>
            uploadChatFile(supabase, file, targetConversationId, currentUserId),
          ),
        );
        const { data, error: insertError } = await supabase
          .from("messages")
          .insert({
            conversation_id: targetConversationId,
            sender_id: currentUserId,
            content: content || null,
            attachments: uploadedAttachments,
            is_read: false,
            user_deleted: false,
            link_deleted: false,
          })
          .select("id,conversation_id,sender_id,content,is_read,attachments,user_deleted,link_deleted,created_at")
          .single();

        if (insertError) throw insertError;

        if (selectedConversationIdRef.current === targetConversationId) {
          setMessages((previous) =>
            [
              ...previous.filter((message) => message.id !== optimisticId),
              data,
            ].sort(
              (left, right) =>
                new Date(left.created_at).getTime() -
                new Date(right.created_at).getTime(),
            ),
          );
        }
        setMessageSummaries((previous) => ({
          ...previous,
          [targetConversationId]: {
            unreadCount: previous[targetConversationId]?.unreadCount ?? 0,
            lastMessage: getMessagePreview(data),
            lastMessageAt: data.created_at,
          },
        }));
        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        triggerPushNotification({
          action: "message",
          conversationId: targetConversationId,
          messageId: data.id,
          recipientId: selectedMember?.user_id ?? null,
          content: content || null,
          hasAttachments: uploadedAttachments.length > 0,
        });
        if (selectedConversationIdRef.current === targetConversationId) {
          messageInputRef.current?.focus();
        }
      } catch (sendFailure) {
        console.error("Could not send chat message:", sendFailure);
        if (selectedConversationIdRef.current === targetConversationId) {
          setMessages((previous) =>
            previous.filter((message) => message.id !== optimisticId),
          );
        }
        setMessageDraft(content);
        setSelectedFiles(filesToSend);
        setSendError(
          sendFailure instanceof Error
            ? sendFailure.message
            : "Your message could not be sent. Please try again.",
        );
        setMessageSummaries((previous) => {
          const next = { ...previous };
          if (previousSummary) {
            next[targetConversationId] = previousSummary;
          } else {
            delete next[targetConversationId];
          }
          return next;
        });
      } finally {
        setSendingMessage(false);
      }
    });
  };

  const handleSuggestReply = async () => {
    if (
      isCustomerInbox ||
      !conversationId ||
      conversationId === "announcement" ||
      aiDraftLoading ||
      !aiSettings.enabled ||
      !aiSettings.replySuggestions
    ) {
      return;
    }

    setAiDraftLoading(true);
    setAiDraftError(null);
    try {
      const response = await fetch("/api/ai/analyze-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId,
          generateDraft: true,
          forceDraft: true,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(
          typeof data?.error === "string"
            ? data.error
            : "Could not prepare a reply suggestion right now.",
        );
      }
      const draft =
        typeof data?.suggestedReply === "string"
          ? data.suggestedReply.trim()
          : "";
      if (!draft) {
        setAiDraftError("No reply suggestion is needed for this conversation.");
        return;
      }
      setMessageDraft(draft);
      setAiDraftActive(true);
      window.setTimeout(() => messageInputRef.current?.focus(), 40);
    } catch (error) {
      setAiDraftError(
        error instanceof Error
          ? error.message
          : "Could not prepare a reply suggestion right now.",
      );
    } finally {
      setAiDraftLoading(false);
    }
  };

  const handleSendAnnouncement = () => {
    const content = announcementDraft.trim();
    const projectId = businessProjectId;
    if (!content || !projectId) return;

    setAnnouncementDialogOpen(false);
    setAnnouncementMenuOpen(false);
    setAnnouncementDraft("");
    setAnnouncementStatus({
      type: "pending",
      message: "Sending announcement to your linked customers…",
    });

    void (async () => {
      try {
        const { data: authData, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!authData.user) throw new Error("Please sign in first.");

        const { data: links, error: linksError } = await supabase
          .from("links")
          .select("link_user_id")
          .eq("user_id", authData.user.id);
        if (linksError) throw linksError;

        const memberIds = [
          ...new Set(
            (links ?? [])
              .map((link) => link.link_user_id)
              .filter((memberId) => memberId && memberId !== authData.user.id),
          ),
        ];
        if (memberIds.length === 0) {
          setAnnouncementStatus({
            type: "error",
            message: "There are no linked customers to send this announcement to.",
          });
          return;
        }

        const { data, error: broadcastError } = await supabase.rpc(
          "send_multiple_messages",
          {
            p_message: {
              content,
              attachments: [],
              project_id: projectId,
            },
            p_user_id: authData.user.id,
            p_member_ids: memberIds,
          },
        );
        if (broadcastError) throw broadcastError;

        const result = readSendMultipleMessagesResponse(data);
        if (!result) {
          throw new Error("The broadcast returned an invalid response.");
        }

        const sent = result.sent_count;
        const failed = result.failed_count;
        const firstFailedRecipient = result.results.find(
          (recipient) => recipient.status === "failed",
        );
        if (sent === 0) {
          throw new Error(
            firstFailedRecipient?.error
              ? `Announcement delivery failed: ${firstFailedRecipient.error}`
              : "No linked customers received the announcement.",
          );
        }

        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        const deliveredRecipientIds = result.results
          .filter((recipient) => recipient.status === "sent")
          .map((recipient) => recipient.user_id);
        if (deliveredRecipientIds.length > 0) {
          triggerPushNotification({
            action: "broadcast",
            content,
            recipientIds: deliveredRecipientIds,
          });
        }
        setAnnouncementStatus({
          type: failed > 0 || !result.success ? "error" : "success",
          message:
            failed > 0
              ? `Announcement sent to ${sent} customer${sent === 1 ? "" : "s"}; ${failed} delivery${failed === 1 ? "" : "ies"} failed.${firstFailedRecipient?.error ? ` ${firstFailedRecipient.error}` : ""}`
              : result.success
                ? `Announcement sent to ${sent} linked customer${sent === 1 ? "" : "s"}.`
                : `Announcement sent to ${sent} customer${sent === 1 ? "" : "s"}, but the broadcast reported a failure.`,
        });
      } catch (sendFailure) {
        console.error("Could not send business announcement:", sendFailure);
        setAnnouncementStatus({
          type: "error",
          message:
            sendFailure instanceof Error
              ? sendFailure.message
              : "The announcement could not be sent.",
        });
      }
    })();
  };

  useEffect(() => {
    if (loading) return;

    const searchParams = new URLSearchParams(window.location.search);
    const requestedConversationId = searchParams.get("conversationId");
    const requestedProjectId = searchParams.get("project");
    const requestedCustomerId =
      searchParams.get("customer") || searchParams.get("member");
    const requestKey = requestedConversationId
      ? `conversation:${requestedConversationId}`
      : requestedCustomerId
        ? `customer:${requestedCustomerId}`
        : requestedProjectId
        ? `project:${requestedProjectId}`
        : null;
    if (!requestKey || autoOpenedProjectId.current === requestKey) {
      return;
    }

    const requestedMember = requestedConversationId
      ? members.find(
          (member) => member.conversation_id === requestedConversationId,
        )
      : requestedCustomerId
        ? members.find((member) => member.user_id === requestedCustomerId)
        : members.find((member) => member.project_id === requestedProjectId);
    if (!requestedMember) {
      if (
        requestedConversationId &&
        refreshedConversationKey.current !== requestKey
      ) {
        refreshedConversationKey.current = requestKey;
        void fetchMembers(true);
      }
      return;
    }

    autoOpenedProjectId.current = requestKey;
    const timer = window.setTimeout(() => {
      void handleSelectMember(requestedMember);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [fetchMembers, handleSelectMember, loading, members]);


  // =========================================
  // MOBILE BACK
  // =========================================

  const handleBack = () => {
    setMobileChatOpen(false);
  };


  // =========================================
  // LOCATION LABEL
  // =========================================

  const getLocation = (member: LinkedMember) => {
    return [
      member.suburb,
      member.town,
      member.city,
      member.country,
    ]
      .filter(Boolean)
      .join(", ");
  };


  // =========================================
  // SCROLL TO LAST MESSAGE
  // =========================================

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, isSelectedMemberTyping]);


  // =========================================
  // FORMAT MESSAGE TIME
  // =========================================

  const formatMessageTime = (date: string) => {
    return new Date(date).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };


  // =========================================
  // PAGE
  // =========================================

  if (!loading && authRequired) {
    return (
      <main className="flex min-h-[100dvh] w-full items-center justify-center bg-[#F8FAFC] px-4 py-12 dark:bg-[#0B1220] sm:px-6">
        <section className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-8 text-center shadow-sm dark:border-[#253247] dark:bg-[#111C2E] sm:p-10">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-blue-100 bg-blue-50 text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-400">
            <MessageCircle size={30} strokeWidth={1.9} aria-hidden="true" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            You are not logged in
          </h1>
          <p className="mx-auto mt-2.5 max-w-xs text-sm leading-6 text-slate-600 dark:text-slate-400">
            Log in to view your messages and conversations.
          </p>
          <Link
            href={`/register?next=${encodeURIComponent(inboxHref)}`}
            className="mt-7 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#111C2E]"
          >
            <LogIn size={17} aria-hidden="true" />
            Log in
          </Link>
        </section>
      </main>
    );
  }

  return (

    <main
      className={
        isInbox
          ? "h-[100dvh] w-full overflow-hidden bg-slate-50 p-0 dark:bg-[#0B1220] md:overflow-visible"
          : "min-h-[calc(100dvh-72px)] bg-slate-50 p-0 dark:bg-[#0B1220] sm:p-4"
      }
    >

      <div
        className={`mx-auto flex overflow-hidden border border-slate-200 bg-white shadow-sm dark:border-[#253247] dark:bg-[#111C2E] ${
          isInbox
            ? "h-full min-h-0 w-full max-w-none border-0 shadow-none md:overflow-visible"
            : "h-[calc(100dvh-104px)] min-h-[540px] max-w-6xl sm:rounded-xl"
        }`}
      >


        {/* =================================================
            LEFT PANEL - BUSINESS MEMBERS
        ================================================= */}

        <aside
          className={`
            ${mobileChatOpen ? "hidden" : "flex"}
            w-full shrink-0 flex-col
            border-r border-slate-200
            bg-white
            dark:border-[#253247]
            dark:bg-[#111C2E]
            md:flex md:h-[calc(100%+15px)] md:w-[280px] lg:w-[305px]
          `}
        >

          {/* HEADER */}

          {isInbox && (
            <UserHeader
              compact
              showBackButton
              homeHref={inboxHomeHref}
              searchAction={null}
              inboxHref={inboxHref}
              profileHref={inboxProfileHref}
            />
          )}

          <div className="flex h-[76px] shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50 px-5 dark:border-[#253247] dark:bg-[#080F1C]">

            <div className="flex items-center gap-3">

              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <MessageCircle size={21} />
              </div>

              <div>
                <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                  Messages
                </h1>

                <p
                  className={`text-xs ${
                    totalUnreadMessageCount > 0
                      ? "font-semibold text-blue-600 dark:text-blue-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {totalUnreadMessageCount > 0
                    ? `${totalUnreadMessageCount} unread message${totalUnreadMessageCount === 1 ? "" : "s"}`
                    : isCustomerInbox
                      ? "Your connected businesses"
                      : "Your customers"}
                </p>
              </div>

            </div>

            <div className="flex shrink-0 items-center gap-2">
              {totalUnreadMessageCount > 0 && (
                <span
                  aria-label={`${totalUnreadMessageCount} unread messages`}
                  className="flex h-7 min-w-7 items-center justify-center rounded-full bg-blue-600 px-2 text-xs font-bold text-white shadow-sm shadow-blue-600/20"
                >
                  {totalUnreadMessageCount > 99 ? "99+" : totalUnreadMessageCount}
                </span>
              )}
              {!isCustomerInbox && (
                <div className="relative">
                  <button
                    type="button"
                    aria-label="More inbox actions"
                    aria-expanded={announcementMenuOpen}
                    onClick={() =>
                      setAnnouncementMenuOpen((isOpen) => !isOpen)
                    }
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-200 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-[#253247] dark:hover:text-white"
                  >
                    <MoreHorizontal size={20} />
                  </button>
                  {announcementMenuOpen && (
                    <div className="absolute right-0 top-full z-30 mt-2 w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-[#111C2E]">
                      <button
                        type="button"
                        onClick={() => {
                          setAnnouncementMenuOpen(false);
                          setAnnouncementStatus(null);
                          setAnnouncementDialogOpen(true);
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition hover:bg-blue-50 hover:text-blue-700 dark:text-slate-200 dark:hover:bg-[#172A46] dark:hover:text-blue-300"
                      >
                        <Megaphone size={16} />
                        Send announcement
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>


          {/* SEARCH */}

          <div className="border-b border-slate-100 p-3 dark:border-[#253247]">

            <div className="flex h-11 items-center gap-3 rounded-lg bg-slate-100 px-4 dark:bg-[#253247]">

              <Search
                size={18}
                className="shrink-0 text-slate-500 dark:text-slate-400"
              />

              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={isCustomerInbox ? "Search businesses..." : "Search customers..."}
                className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400"
              />

            </div>

            <div className="mt-2 flex gap-2" role="group" aria-label="Filter conversations">
              <button
                type="button"
                aria-pressed={!unreadOnly}
                onClick={() => setUnreadOnly(false)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  !unreadOnly
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-[#253247] dark:text-slate-300"
                }`}
              >
                All
              </button>
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => setUnreadOnly(true)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                  unreadOnly
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-[#253247] dark:text-slate-300"
                }`}
              >
                Unread{unreadConversationCount > 0 ? ` ${unreadConversationCount}` : ""}
              </button>
            </div>

          </div>


          {/* MEMBERS */}

          <div className="min-h-0 flex-1 overflow-y-auto">


            {loading && (

              <div className="flex flex-col items-center justify-center gap-3 px-5 py-20">

                <LoaderCircle
                  className="animate-spin text-blue-600 dark:text-blue-400"
                  size={30}
                />

                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Loading your businesses...
                </p>

              </div>

            )}


            {!loading && (authRequired || error) && (

              <div className="flex flex-col items-center px-6 py-16 text-center">

                <CircleAlert
                  size={34}
                  className={`mb-3 ${authRequired ? "text-blue-500" : "text-red-500"}`}
                />

                <h3 className="font-semibold text-slate-900 dark:text-white">
                  {authRequired ? "You are not logged in" : "Could not load businesses"}
                </h3>

                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {authRequired
                    ? "Log in to access your conversations with connected businesses."
                    : error}
                </p>

                {authRequired ? (
                  <Link
                    href={`/register?next=${encodeURIComponent(inboxHref)}`}
                    className="mt-5 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Log in or create an account
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      void fetchMembers();
                    }}
                    className="mt-5 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                  >
                    Try again
                  </button>
                )}

              </div>

            )}


            {!loading && !error && !authRequired && members.length === 0 && (

              <div className="flex flex-col items-center px-6 py-20 text-center">

                <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-[#253247] dark:text-slate-400">
                  <Store size={30} />
                </div>

                <h3 className="font-semibold text-slate-800 dark:text-white">
                  No connected businesses
                </h3>

                <p className="mt-2 max-w-[240px] text-sm text-slate-500 dark:text-slate-400">
                  When you connect with a business, it will appear here.
                </p>

              </div>

            )}


            {!loading && !error && members.length > 0 &&
              filteredMembers.length === 0 && (

              <div className="px-5 py-16 text-center">

                <Search
                  size={30}
                  className="mx-auto mb-3 text-slate-400"
                />

                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No matching businesses found.
                </p>

              </div>

            )}


            {!loading && !error && filteredMembers.map((member) => {

              const isSelected =
                selectedMemberUserId === member.user_id;
              const summaryKey = member.is_announcement
                ? "announcement"
                : member.conversation_id;
              const summary = summaryKey
                ? messageSummaries[summaryKey]
                : undefined;
              const unreadCount = summary?.unreadCount ?? 0;
              const hasUnread = unreadCount > 0;
              const isRowTyping =
                Boolean(
                  remoteTyping?.isTyping &&
                    member.conversation_id &&
                    remoteTyping.conversationId === member.conversation_id &&
                    remoteTyping.memberId === member.user_id,
                );
              const preview =
                summary?.lastMessage ||
                (member.service_name
                  ? `Service: ${member.service_name}`
                  : member.category || "Business");

              return (

                <button
                  key={member.user_id}
                  type="button"
                  onClick={() => handleSelectMember(member)}
                  className={`
                    flex w-full items-center gap-3
                    border-b border-slate-100 border-l-[3px]
                    px-4 py-3.5 text-left
                    transition-colors
                    dark:border-b-[#253247]
                    ${
                      isSelected
                        ? "border-l-blue-600 bg-blue-50 dark:border-l-blue-400 dark:bg-[#172A46]"
                        : hasUnread
                          ? "border-l-blue-500 bg-blue-50/45 hover:bg-blue-50/80 dark:border-l-blue-500 dark:bg-[#132238] dark:hover:bg-[#172A46]"
                          : "border-l-transparent hover:bg-slate-50 dark:hover:bg-[#172A46]"
                    }
                  `}
                >

                  <BusinessAvatar member={member} />

                  <div className="min-w-0 flex-1">

                    <div className="flex items-center justify-between gap-2">
                      <h3 className={`truncate text-sm ${
                        hasUnread
                          ? "font-bold text-slate-950 dark:text-white"
                          : "font-semibold text-slate-900 dark:text-white"
                      }`}>
                        {member.business_name}
                      </h3>
                      {summary?.lastMessageAt && (
                        <span className={`shrink-0 text-[11px] tabular-nums ${
                          hasUnread
                            ? "font-semibold text-blue-600 dark:text-blue-400"
                            : "text-slate-400 dark:text-slate-500"
                        }`}>
                          {formatMessageTime(summary.lastMessageAt)}
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex items-center justify-between gap-2">
                      {isRowTyping ? (
                        <p className="flex items-center gap-1 truncate text-xs font-semibold text-blue-600 dark:text-blue-400">
                          <span>typing</span>
                          <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                            <span className="h-1 w-1 animate-bounce rounded-full bg-current [animation-delay:0ms]" />
                            <span className="h-1 w-1 animate-bounce rounded-full bg-current [animation-delay:150ms]" />
                            <span className="h-1 w-1 animate-bounce rounded-full bg-current [animation-delay:300ms]" />
                          </span>
                        </p>
                      ) : (
                        <p className={`truncate text-xs ${
                          hasUnread
                            ? "font-semibold text-blue-600 dark:text-blue-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}>
                          {preview || (hasUnread ? "New unread message" : "")}
                        </p>
                      )}

                      {hasUnread && (
                        <span
                          className="flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-blue-600 px-1.5 text-[11px] font-bold leading-none text-white tabular-nums shadow-sm shadow-blue-600/20"
                          aria-label={`${unreadCount} unread message${unreadCount === 1 ? "" : "s"}`}
                        >
                          {unreadCount > 99 ? "99+" : unreadCount}
                        </span>
                      )}
                    </div>

                    {getLocation(member) && (

                      <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-slate-400 dark:text-slate-400">

                        <MapPin size={11} />

                        {getLocation(member)}

                      </p>

                    )}

                  </div>

                </button>

              );

            })}

          </div>

        </aside>


        {/* =================================================
            RIGHT PANEL - CONVERSATION
        ================================================= */}

        <section
          className={`
            ${mobileChatOpen ? "flex" : "hidden"}
            min-w-0 flex-1 flex-col
            bg-slate-50
            dark:bg-[#0B1220]
            md:flex
          `}
        >

          {selectedMember ? (

            <>

              {/* =====================================
                  CHAT HEADER
              ===================================== */}

              <header className="flex h-[82px] shrink-0 items-center justify-between border-b border-slate-200 bg-slate-50 px-3 dark:border-[#253247] dark:bg-[#080F1C] sm:px-5">

                <div className="flex min-w-0 items-center gap-3">

                  <button
                    type="button"
                    onClick={handleBack}
                    aria-label="Back to businesses"
                    className="rounded-full p-2 text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-[#253247] md:hidden"
                  >
                    <ArrowLeft size={21} />
                  </button>

                  <BusinessAvatar
                    member={selectedMember}
                    size="large"
                  />

                  <div className="min-w-0">

                    <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                      {selectedMember.business_name}
                    </h2>

                    <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {selectedMember.service_name
                        ? `Service: ${selectedMember.service_name}`
                        : selectedMember.category || "Business"}
                    </p>
                    {isSelectedMemberTyping ? (
                      <p
                        role="status"
                        aria-live="polite"
                        className="mt-1 flex items-center gap-1.5 text-[11px] font-semibold text-blue-600 dark:text-blue-400"
                      >
                        <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-600 dark:bg-blue-400 [animation-delay:0ms]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-600 dark:bg-blue-400 [animation-delay:150ms]" />
                          <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-blue-600 dark:bg-blue-400 [animation-delay:300ms]" />
                        </span>
                        typing...
                      </p>
                    ) : (
                      <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            selectedPresence?.available
                              ? selectedMemberOnline
                                ? "bg-blue-500"
                                : "bg-slate-400"
                              : "bg-amber-400"
                          }`}
                          aria-hidden="true"
                        />
                        {selectedPresenceLabel}
                      </p>
                    )}

                  </div>

                </div>

              </header>


              {/* =====================================
                  CHAT MESSAGES
              ===================================== */}

              <div className="chat-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-5">

                <div
                  role="log"
                  aria-live="polite"
                  aria-relevant="additions text"
                  className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-end gap-3"
                >


                  {/* CHAT LOADING */}

                  {chatLoading && (

                    <div className="flex flex-1 flex-col items-center justify-center gap-3">

                      <LoaderCircle
                        size={30}
                        className="animate-spin text-blue-600 dark:text-blue-400"
                      />

                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Opening conversation...
                      </p>

                    </div>

                  )}


                  {/* CHAT ERROR */}

                  {!chatLoading && chatError && (

                    <div className="flex flex-1 flex-col items-center justify-center text-center">

                      <CircleAlert
                        size={32}
                        className="mb-3 text-red-500"
                      />

                      <p className="text-sm font-semibold text-slate-800 dark:text-white">
                        Could not open conversation
                      </p>

                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        {chatError}
                      </p>

                      <button
                        type="button"
                        onClick={() => handleSelectMember(selectedMember)}
                        className="mt-4 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-700"
                      >
                        Try again
                      </button>

                    </div>

                  )}


                  {deleteMessageError && (
                    <p
                      role="alert"
                      className="rounded-xl bg-red-50 px-4 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
                    >
                      {deleteMessageError}
                    </p>
                  )}

                  {/* EMPTY CHAT */}

                  {!chatLoading && !chatError && visibleMessages.length === 0 && (

                    <div className="flex flex-1 flex-col items-center justify-center text-center">

                      <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-blue-50 text-blue-600 shadow-sm dark:bg-[#172A46] dark:text-blue-300">
                        <MessageSquareText size={38} />
                      </div>

                      <h3 className="text-lg font-semibold text-slate-800 dark:text-white">
                        Start a conversation
                      </h3>

                      <p className="mt-2 max-w-[350px] text-sm leading-6 text-slate-500 dark:text-slate-400">
                        Your messages with {selectedMember.business_name} will appear here.
                      </p>

                    </div>

                  )}


                  {/* MESSAGE LIST */}

                  {!chatLoading && !chatError && visibleMessages.map((message) => {

                    const isMine =
                      message.sender_id === currentUserId;

                    return (

                      <div
                        key={message.id}
                        className={`flex w-full ${
                          isMine ? "justify-end" : "justify-start"
                        }`}
                      >

                        <div
                          className="group relative max-w-[88%] sm:max-w-[75%]"
                          onContextMenu={(event) => {
                            event.preventDefault();
                            setOpenMessageActionsId(message.id);
                          }}
                          onTouchStart={() => handleMessageTouchStart(message.id)}
                          onTouchEnd={clearLongPressTimer}
                          onTouchMove={clearLongPressTimer}
                          onTouchCancel={clearLongPressTimer}
                        >

                          {openMessageActionsId === message.id && (
                            <div
                              className={`absolute bottom-full z-20 mb-2 min-w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-[#111C2E] ${
                                isMine ? "right-0" : "left-0"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleMessageDelete(message, false)}
                                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#253247]"
                              >
                                <Trash2 size={14} />
                                Delete for me
                              </button>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => handleMessageDelete(message, true)}
                                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10"
                                >
                                  <Trash2 size={14} />
                                  Delete permanently
                                </button>
                              )}
                            </div>
                          )}

                          <div
                            className={`rounded-xl px-4 py-3 shadow-sm ${
                              isMine
                                ? "rounded-tr-sm bg-blue-600 text-white dark:bg-blue-600 dark:text-white"
                                : "rounded-tl-sm bg-white text-slate-800 dark:bg-[#111C2E] dark:text-slate-100"
                            }`}
                          >
                            {message.content?.trim() && (
                              <p className="whitespace-pre-wrap break-words text-sm leading-6">
                                {message.content}
                              </p>
                            )}
                            {readMessageAttachments(message.attachments).map(
                              (attachment, index) => (
                                <div
                                  key={`${message.id}-${index}`}
                                  className={message.content ? "mt-2" : ""}
                                >
                                  {attachment.url &&
                                  attachment.type.startsWith("image/") ? (
                                    <a
                                      href={attachment.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block overflow-hidden rounded-lg"
                                    >
                                      <img
                                        src={attachment.url}
                                        alt={attachment.name}
                                        className="max-h-64 max-w-full rounded-lg object-cover"
                                      />
                                    </a>
                                  ) : attachment.url ? (
                                    <a
                                      href={attachment.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs ${
                                        isMine
                                          ? "bg-blue-700/70 text-white"
                                          : "bg-slate-100 text-slate-700 dark:bg-[#253247] dark:text-slate-100"
                                      }`}
                                    >
                                      <FileText size={16} className="shrink-0" />
                                      <span className="min-w-0 flex-1 truncate">
                                        {attachment.name}
                                      </span>
                                      <Download size={15} className="shrink-0" />
                                    </a>
                                  ) : (
                                    <p className="text-xs opacity-70">
                                      Uploading {attachment.name}...
                                    </p>
                                  )}
                                </div>
                              ),
                            )}

                            <div className="mt-1 flex items-center justify-end gap-1">
                              <span className={`text-[10px] ${
                                isMine
                                  ? "text-blue-100"
                                  : "text-slate-400 dark:text-slate-400"
                              }`}>
                                {formatMessageTime(message.created_at)}
                              </span>
                            </div>
                          </div>

                        </div>

                      </div>

                    );

                  })}

                  {isSelectedMemberTyping && selectedMember && (
                    <div
                      role="status"
                      aria-live="polite"
                      aria-label={`${selectedMember.business_name} is typing`}
                      className="flex justify-start"
                    >
                      <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-sm bg-white px-4 py-3.5 shadow-sm ring-1 ring-slate-200/70 dark:bg-[#111C2E] dark:ring-[#253247]">
                        <span
                          className="h-2 w-2 animate-bounce rounded-full bg-blue-500 dark:bg-blue-400 [animation-delay:0ms]"
                          aria-hidden="true"
                        />
                        <span
                          className="h-2 w-2 animate-bounce rounded-full bg-blue-500 dark:bg-blue-400 [animation-delay:150ms]"
                          aria-hidden="true"
                        />
                        <span
                          className="h-2 w-2 animate-bounce rounded-full bg-blue-500 dark:bg-blue-400 [animation-delay:300ms]"
                          aria-hidden="true"
                        />
                      </div>
                    </div>
                  )}

                  <div ref={messagesEndRef} />

                </div>

              </div>


              <div className="shrink-0 bg-transparent p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-5 sm:pb-6">
                {!selectedMember.is_announcement && (
                <form
                  onSubmit={handleSendMessage}
                  className="mx-auto max-w-3xl"
                >
                  {sendError && (
                    <p
                      role="alert"
                      className="mb-2 rounded-xl bg-red-50 px-4 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
                    >
                      {sendError}
                    </p>
                  )}
                  {fileError && (
                    <p
                      role="alert"
                      className="mb-2 rounded-xl bg-red-50 px-4 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
                    >
                      {fileError}
                    </p>
                  )}
                  {!isCustomerInbox && aiDraftError && (
                    <p
                      role="alert"
                      className="mb-2 rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-800 dark:bg-amber-500/10 dark:text-amber-200"
                    >
                      {aiDraftError}
                    </p>
                  )}
                  {!isCustomerInbox && aiDraftActive && (
                    <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/80 px-3.5 py-2 text-xs text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
                      <span className="flex items-center gap-1.5 font-medium">
                        <Sparkles size={13} aria-hidden="true" />
                        Suggested AI draft — review or edit before sending
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMessageDraft("");
                          setAiDraftActive(false);
                          messageInputRef.current?.focus();
                        }}
                        className="font-semibold hover:underline"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                  {selectedFiles.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {selectedFiles.map((file, index) => (
                        <span
                          key={`${file.name}-${file.lastModified}-${index}`}
                          className="inline-flex max-w-full items-center gap-2 rounded-full bg-blue-50 px-3 py-1.5 text-xs text-blue-800 dark:bg-[#172A46] dark:text-blue-200"
                        >
                          <Paperclip size={13} className="shrink-0" />
                          <span className="max-w-44 truncate">{file.name}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${file.name}`}
                            onClick={() =>
                              setSelectedFiles((previous) =>
                                previous.filter((_, fileIndex) => fileIndex !== index),
                              )
                            }
                            className="rounded-full p-0.5 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                          >
                            <X size={13} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(event) => {
                      const chosenFiles = Array.from(event.currentTarget.files ?? []);
                      event.currentTarget.value = "";
                      setFileError(null);
                      if (selectedFiles.length + chosenFiles.length > MAX_CHAT_FILES) {
                        setFileError(`You can attach up to ${MAX_CHAT_FILES} files per message.`);
                        return;
                      }
                      setSelectedFiles((previous) => [...previous, ...chosenFiles]);
                    }}
                  />
                  <div className="flex items-center gap-2 rounded-[28px] border border-white/80 bg-white/85 p-2 shadow-[0_8px_24px_rgba(30,64,175,0.12),inset_0_1px_1px_rgba(255,255,255,0.9)] backdrop-blur-xl focus-within:ring-2 focus-within:ring-blue-500/40 dark:border-white/10 dark:bg-[#101B2D]/90 dark:shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.08)] sm:gap-3">
                    <button
                      type="button"
                      aria-label="Attach files"
                      title={`Attach up to ${MAX_CHAT_FILES} files`}
                      disabled={chatLoading || !conversationId || sendingMessage}
                      onClick={() => fileInputRef.current?.click()}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-blue-600 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-300 dark:hover:bg-[#253247] dark:hover:text-blue-300"
                    >
                      <Paperclip size={19} />
                    </button>
                    {!isCustomerInbox &&
                      aiSettings.enabled &&
                      aiSettings.replySuggestions && (
                        <button
                          type="button"
                          aria-label="Suggest reply with BuzAid AI"
                          title="Suggest a reply draft (review before sending)"
                          disabled={
                            chatLoading ||
                            !conversationId ||
                            sendingMessage ||
                            aiDraftLoading
                          }
                          onClick={() => void handleSuggestReply()}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-blue-600 transition hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-400 dark:hover:bg-[#172A46]"
                        >
                          {aiDraftLoading ? (
                            <LoaderCircle
                              size={18}
                              className="animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Sparkles size={18} aria-hidden="true" />
                          )}
                        </button>
                      )}
                    <input
                      ref={messageInputRef}
                      type="text"
                      value={messageDraft}
                      onChange={(event) => {
                        const value = event.target.value;
                        setMessageDraft(value);
                        emitTyping(value.trim().length > 0);
                      }}
                      onBlur={() => emitTyping(false)}
                      maxLength={4000}
                      autoComplete="off"
                      aria-label="Type a message"
                      placeholder="Type a message..."
                      disabled={chatLoading || !conversationId || sendingMessage}
                      className="h-11 min-w-0 flex-1 rounded-full bg-transparent px-4 text-sm text-slate-800 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-60 dark:text-white dark:placeholder:text-slate-400"
                    />
                    <button
                      type="submit"
                      disabled={
                        chatLoading ||
                        !conversationId ||
                        (!messageDraft.trim() && selectedFiles.length === 0) ||
                        sendingMessage
                      }
                      aria-label="Send message"
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {sendingMessage ? (
                        <LoaderCircle size={18} className="animate-spin" />
                      ) : (
                        <Send size={18} />
                      )}
                    </button>
                  </div>
                </form>
                )}
              </div>

            </>

          ) : (

            /* =====================================
               NO BUSINESS SELECTED
            ===================================== */

            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">

              <div className="mb-6 flex h-28 w-28 items-center justify-center rounded-full bg-blue-50 text-blue-700 dark:bg-[#172A46] dark:text-blue-300">

                <MessageCircle
                  size={54}
                  strokeWidth={1.3}
                />

              </div>

              <h2 className="text-2xl font-semibold text-slate-800 dark:text-white">
                Welcome to Buzaid Chats
              </h2>

              <p className="mt-3 max-w-[390px] text-sm leading-6 text-slate-500 dark:text-slate-400">
                Select a business from your connected members to open its private conversation.
              </p>

              <div className="mt-7 flex items-center gap-2 text-xs text-slate-400 dark:text-slate-400">

                <Store size={15} />

                Your connected businesses appear on the left.

              </div>

            </div>

          )}

        </section>

      </div>

      {announcementDialogOpen && !isCustomerInbox && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setAnnouncementDialogOpen(false);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="announcement-title"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
          >
            <header className="flex items-start gap-3 border-b border-slate-100 p-4 dark:border-slate-700 sm:p-5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                <Megaphone size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h2
                  id="announcement-title"
                  className="font-bold text-slate-900 dark:text-white"
                >
                  Send announcement
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  This will be sent to all customers linked to your business.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close announcement"
                onClick={() => setAnnouncementDialogOpen(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#253247]"
              >
                <X size={18} />
              </button>
            </header>
            <div className="p-4 sm:p-5">
              <label
                htmlFor="announcement-message"
                className="mb-2 block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Message
              </label>
              <textarea
                ref={announcementInputRef}
                id="announcement-message"
                value={announcementDraft}
                onChange={(event) => setAnnouncementDraft(event.target.value)}
                placeholder="Write an update for your customers..."
                maxLength={4000}
                rows={3}
                className="max-h-[280px] min-h-24 w-full resize-none overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm leading-6 text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500"
              />
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-[11px] text-slate-400">
                  Sent to every linked customer
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAnnouncementDialogOpen(false)}
                    className="min-h-10 rounded-xl px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#253247]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!announcementDraft.trim() || !businessProjectId}
                    onClick={handleSendAnnouncement}
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Send size={14} aria-hidden="true" />
                    Send
                  </button>
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      {announcementStatus && !announcementDialogOpen && (
        <div
          role={announcementStatus.type === "error" ? "alert" : "status"}
          aria-live={announcementStatus.type === "error" ? "assertive" : "polite"}
          className={`fixed bottom-5 left-1/2 z-[100] flex w-[min(92vw,28rem)] -translate-x-1/2 items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-xl md:bottom-6 ${
            announcementStatus.type === "error"
              ? "border-red-200 bg-white text-red-700 dark:border-red-500/30 dark:bg-[#111C2E] dark:text-red-200"
              : announcementStatus.type === "success"
                ? "border-blue-200 bg-white text-slate-800 dark:border-blue-500/30 dark:bg-[#111C2E] dark:text-slate-100"
                : "border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-[#111C2E] dark:text-slate-200"
          }`}
        >
          {announcementStatus.type === "pending" && (
            <LoaderCircle
              size={17}
              className="mt-0.5 shrink-0 animate-spin text-blue-600"
              aria-hidden="true"
            />
          )}
          {announcementStatus.type === "success" && (
            <Check size={17} className="mt-0.5 shrink-0 text-blue-600" aria-hidden="true" />
          )}
          {announcementStatus.type === "error" && (
            <CircleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <p className="min-w-0 flex-1 leading-5">{announcementStatus.message}</p>
          {announcementStatus.type !== "pending" && (
            <button
              type="button"
              aria-label="Dismiss announcement status"
              onClick={() => setAnnouncementStatus(null)}
              className="shrink-0 rounded-full p-1 text-current opacity-70 hover:bg-slate-100 hover:opacity-100 dark:hover:bg-[#253247]"
            >
              <X size={15} />
            </button>
          )}
        </div>
      )}

    </main>

  );
}
