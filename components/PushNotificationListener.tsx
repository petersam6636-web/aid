"use client";

import { useEffect, useMemo } from "react";
import { useApp } from "@/lib/useApp";
import { createClient } from "@/lib/supabase/client";
import {
  hasShownNotificationKey,
  listenForForegroundMessages,
  showBrowserNotification,
  triggerPushNotification,
  syncPushSubscriptionIfGranted,
} from "@/lib/notifications";

function previewContent(content: unknown, attachments: unknown): string {
  if (typeof content === "string" && content.trim()) {
    const trimmed = content.trim();
    return trimmed.length > 120 ? `${trimmed.slice(0, 117)}...` : trimmed;
  }
  return Array.isArray(attachments) && attachments.length > 0
    ? "Sent you an attachment"
    : "You have a new unread message.";
}

function isViewingConversation(conversationId: string): boolean {
  if (typeof window === "undefined") return false;
  if (document.visibilityState !== "visible") return false;
  const { pathname, search } = window.location;
  const onInbox =
    pathname.startsWith("/indox") ||
    pathname.startsWith("/inbox") ||
    pathname.startsWith("/user/inbox");
  if (!onInbox) return false;
  const params = new URLSearchParams(search);
  return params.get("conversationId") === conversationId;
}

export default function PushNotificationListener() {
  const { userId, authReady } = useApp();
  const supabase = useMemo(() => createClient(), []);

  // 1) Foreground Firebase Cloud Messaging listener (all routes)
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void listenForForegroundMessages(() => {
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
    }).then((listener) => {
      if (!active) {
        listener();
        return;
      }
      unsubscribe = listener;
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);

  // 2) Auto-sync granted FCM device token to Supabase push_subscriptions
  useEffect(() => {
    if (!authReady || !userId) return;
    void syncPushSubscriptionIfGranted();
  }, [authReady, userId]);

  // 3) Global Supabase Realtime listener for new unread messages & announcements
  //    Ensures users always receive a notification when they get a new unread
  //    message, deduplicated against FCM by message ID.
  useEffect(() => {
    if (!authReady || !userId) return;

    let active = true;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;
    let membershipChannel: ReturnType<typeof supabase.channel> | null = null;
    let announcementChannel: ReturnType<typeof supabase.channel> | null = null;
    let subscribedKey = "";
    let userRole: string = "customer";
    const senderTitleCache = new Map<string, string>();
    const relayedMessageIds = new Set<string>();

    const relayAndNotifyMessage = (record: Record<string, unknown>, fallbackConversationId: string) => {
      if (!active) return;
      const messageId = typeof record.id === "string" ? record.id : "";
      const senderId = typeof record.sender_id === "string" ? record.sender_id : "";
      const msgConversationId =
        typeof record.conversation_id === "string"
          ? record.conversation_id
          : fallbackConversationId;
      const isRead = record.is_read === true;

      // Skip messages sent by the current user or already read.
      // Allow null/empty sender_id so automatic/trigger system messages still notify!
      if ((senderId && senderId === userId) || isRead) return;

      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));

      const dedupeKey = messageId ? `msg:${messageId}` : "";
      if (isViewingConversation(msgConversationId)) return;
      if (dedupeKey && hasShownNotificationKey(dedupeKey)) return;

      const inboxRoute = userRole === "user" ? "/user/inbox" : "/indox";
      const destination = `${inboxRoute}?conversationId=${encodeURIComponent(msgConversationId)}`;
      const body = previewContent(record.content, record.attachments);

      const resolveTitle = senderId
        ? getSenderTitle(senderId, msgConversationId)
        : Promise.resolve("New message on Buzaid");

      void resolveTitle.then((title) => {
        if (!active) return;
        void showBrowserNotification({
          title,
          body,
          destination,
          conversationId: msgConversationId,
          tag: messageId
            ? `buzaid-msg-${messageId}`
            : `buzaid-chat-${msgConversationId}`,
          dedupeKey: dedupeKey || `chat:${msgConversationId}:${body}`,
        });
      });

      // Also relay to FCM for the current user's registered devices so trigger-inserted
      // messages always deliver push notifications even without a DB webhook configured.
      if (messageId && !relayedMessageIds.has(messageId)) {
        relayedMessageIds.add(messageId);
        if (relayedMessageIds.size > 200) {
          const oldest = relayedMessageIds.values().next().value;
          if (oldest) relayedMessageIds.delete(oldest);
        }
        triggerPushNotification({
          action: "self_message",
          source: "messages",
          messageId,
        });
      }
    };

    const checkRecentUnreadInConversations = async (conversationIds: string[]) => {
      if (conversationIds.length === 0) return;
      try {
        const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000).toISOString();
        const { data: recentMessages, error } = await supabase
          .from("messages")
          .select("id,conversation_id,sender_id,content,attachments,is_read,created_at")
          .in("conversation_id", conversationIds)
          .or("is_read.eq.false,is_read.is.null")
          .gte("created_at", twoMinutesAgo)
          .order("created_at", { ascending: false })
          .limit(10);
        if (error || !active || !recentMessages) return;

        for (const msg of recentMessages) {
          relayAndNotifyMessage(
            msg as unknown as Record<string, unknown>,
            msg.conversation_id,
          );
        }
      } catch (err) {
        console.warn("Could not check recent unread messages:", err);
      }
    };

    const getSenderTitle = async (
      senderId: string,
      conversationId: string,
    ): Promise<string> => {
      const cacheKey = `${conversationId}:${senderId}`;
      const cached = senderTitleCache.get(cacheKey);
      if (cached) return cached;

      let title = "New message on Buzaid";
      try {
        const [{ data: senderRole }, { data: memberRow }] = await Promise.all([
          supabase
            .from("roles")
            .select("role,user_name")
            .eq("user_id", senderId)
            .maybeSingle(),
          supabase
            .from("conversation_members")
            .select("project_id")
            .eq("conversation_id", conversationId)
            .eq("user_id", senderId)
            .maybeSingle(),
        ]);

        if (senderRole?.role === "user" && memberRow?.project_id) {
          const { data: project } = await supabase
            .from("project")
            .select("business_name")
            .eq("id", memberRow.project_id)
            .maybeSingle();
          if (project?.business_name?.trim()) {
            title = `New message from ${project.business_name.trim()}`;
          }
        } else if (senderRole?.user_name?.trim()) {
          title = `New message from ${senderRole.user_name.trim()}`;
        }
      } catch {
        // Use default title if lookup fails
      }

      senderTitleCache.set(cacheKey, title);
      return title;
    };

    const removeMessageChannel = () => {
      if (activeChannel) {
        void supabase.removeChannel(activeChannel);
        activeChannel = null;
        subscribedKey = "";
      }
    };

    const setupSubscriptions = async (checkNewConversationIds?: string[]) => {
      try {
        const [{ data: roleRow }, { data: memberRows }] = await Promise.all([
          supabase
            .from("roles")
            .select("role")
            .eq("user_id", userId)
            .maybeSingle(),
          supabase
            .from("conversation_members")
            .select("conversation_id")
            .eq("user_id", userId),
        ]);
        if (!active) return;

        if (roleRow?.role) {
          userRole = roleRow.role;
        }

        if (userRole === "user" && !announcementChannel) {
          announcementChannel = supabase
            .channel(`unread-announcements:${userId}`)
            .on(
              "postgres_changes",
              {
                event: "INSERT",
                schema: "public",
                table: "user_messages",
                filter: `user_id=eq.${userId}`,
              },
              (payload) => {
                if (!active || userRole !== "user") return;
                const record = payload.new as Record<string, unknown>;
                if (record.is_read === true) return;
                const msgId = typeof record.id === "string" ? record.id : "";
                const adminMsgId =
                  typeof record.admin_message_id === "string"
                    ? record.admin_message_id
                    : "";
                const body = previewContent(record.content, record.attachments);
                const dedupeKey = adminMsgId
                  ? `announcement:${adminMsgId}`
                  : msgId
                    ? `user_msg:${msgId}`
                    : `announcement:${body}`;

                window.dispatchEvent(
                  new Event("buzaid:unread-messages-changed"),
                );
                if (isViewingConversation("announcement")) return;
                if (hasShownNotificationKey(dedupeKey)) return;

                void showBrowserNotification({
                  title: "Buzaid Announcement",
                  body,
                  destination: "/user/inbox?conversationId=announcement",
                  conversationId: "announcement",
                  tag: adminMsgId
                    ? `buzaid-announcement-${adminMsgId}`
                    : msgId
                      ? `buzaid-user-msg-${msgId}`
                      : "buzaid-announcement",
                  dedupeKey,
                });

                if (msgId && !relayedMessageIds.has(`um:${msgId}`)) {
                  relayedMessageIds.add(`um:${msgId}`);
                  triggerPushNotification({
                    action: "self_message",
                    source: "user_messages",
                    messageId: msgId,
                  });
                }
              },
            )
            .subscribe();
        } else if (userRole !== "user" && announcementChannel) {
          void supabase.removeChannel(announcementChannel);
          announcementChannel = null;
        }

        const conversationIds = [
          ...new Set(
            (memberRows ?? [])
              .map((row) => row.conversation_id)
              .filter((id): id is string => Boolean(id)),
          ),
        ].sort();

        const nextKey = conversationIds.join(",");
        if (nextKey !== subscribedKey) {
          removeMessageChannel();
          if (conversationIds.length > 0) {
            const channel = supabase.channel(
              `unread-notifications:${userId}`,
            );
            for (const conversationId of conversationIds) {
              channel.on(
                "postgres_changes",
                {
                  event: "INSERT",
                  schema: "public",
                  table: "messages",
                  filter: `conversation_id=eq.${conversationId}`,
                },
                (payload) => {
                  relayAndNotifyMessage(
                    payload.new as Record<string, unknown>,
                    conversationId,
                  );
                },
              );
            }
            activeChannel = channel.subscribe();
            subscribedKey = nextKey;
          }
        }

        if (checkNewConversationIds && checkNewConversationIds.length > 0) {
          await checkRecentUnreadInConversations(checkNewConversationIds);
        }
      } catch (error) {
        console.warn("Could not subscribe to unread message notifications:", error);
      }
    };

    // Listen for newly created conversations (e.g. from database triggers / queue actions)
    membershipChannel = supabase
      .channel(`unread-memberships:${userId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "conversation_members",
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (!active) return;
          const record = payload.new as Record<string, unknown>;
          const newConversationId =
            typeof record.conversation_id === "string"
              ? record.conversation_id
              : "";
          void setupSubscriptions(
            newConversationId ? [newConversationId] : undefined,
          );
        },
      )
      .subscribe();

    void setupSubscriptions();

    const onMembersUpdated = () => {
      void setupSubscriptions();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void setupSubscriptions();
      }
    };
    window.addEventListener("buzaid:linked-members-updated", onMembersUpdated);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      active = false;
      window.removeEventListener(
        "buzaid:linked-members-updated",
        onMembersUpdated,
      );
      document.removeEventListener("visibilitychange", onVisibilityChange);
      removeMessageChannel();
      if (membershipChannel) {
        void supabase.removeChannel(membershipChannel);
        membershipChannel = null;
      }
      if (announcementChannel) {
        void supabase.removeChannel(announcementChannel);
        announcementChannel = null;
      }
    };
  }, [authReady, supabase, userId]);

  return null;
}
