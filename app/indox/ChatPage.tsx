
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  ArrowLeft,
  MessageCircle,
  Search,
  MoreHorizontal,
  Send,
  Trash2,
  Store,
  MapPin,
  LoaderCircle,
  MessageSquareText,
  CircleAlert,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import UserHeader from "@/components/ui/UserHeader";
import {
  getProjectMembers,
  getLinkedMembers,
  type LinkedMember,
} from "@/lib/chat/linked-members";
import type { ChatMessage, Json, OpenChatResponse } from "@/types";


function isJsonRecord(
  value: Json,
): value is { [key: string]: Json | undefined } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(value: Json | undefined): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function readNullableString(value: Json | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function readLinkedMember(value: Json): LinkedMember | null {
  if (!isJsonRecord(value)) return null;

  const userId = readString(value.user_id);
  const projectId = readString(value.project_id);
  const businessName = readString(value.business_name);
  const linkedAt = readString(value.linked_at);
  if (!userId || !projectId || !businessName || !linkedAt) return null;

  return {
    user_id: userId,
    project_id: projectId,
    business_name: businessName,
    business_logo: readNullableString(value.business_logo),
    category: readString(value.category) ?? "Business",
    service_name: readNullableString(value.service_name),
    description: readNullableString(value.description),
    city: readNullableString(value.city),
    town: readNullableString(value.town),
    suburb: readNullableString(value.suburb),
    country: readNullableString(value.country),
    conversation_id: readNullableString(value.conversation_id),
    linked_at: linkedAt,
  };
}

function readChatMessage(value: Json): ChatMessage | null {
  if (!isJsonRecord(value)) return null;

  const id = readString(value.id);
  const conversationId = readString(value.conversation_id);
  const senderId = readString(value.sender_id);
  const createdAt = readString(value.created_at);
  if (
    !id ||
    !conversationId ||
    !senderId ||
    !createdAt ||
    typeof value.is_read !== "boolean"
  ) {
    return null;
  }

  return {
    id,
    conversation_id: conversationId,
    sender_id: senderId,
    content: readNullableString(value.content),
    is_read: value.is_read,
    attachments: value.attachments ?? null,
    user_deleted: value.user_deleted === true,
    link_deleted: value.link_deleted === true,
    created_at: createdAt,
  };
}

function readOpenChatResponse(value: Json): OpenChatResponse | null {
  if (!isJsonRecord(value)) return null;

  const conversationId = readString(value.conversation_id);
  if (!conversationId || !Array.isArray(value.messages)) return null;

  return {
    conversation_id: conversationId,
    messages: value.messages.flatMap((message) => {
      const parsed = readChatMessage(message);
      return parsed ? [parsed] : [];
    }),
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

  const [selectedProjectId, setSelectedProjectId] =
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

  const [chatLoading, setChatLoading] = useState(false);

  const [chatError, setChatError] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [openMessageActionsId, setOpenMessageActionsId] = useState<string | null>(null);
  const [messageDeletion, setMessageDeletion] = useState<{
    messageId: string;
    permanently: boolean;
  } | null>(null);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [deleteMessageError, setDeleteMessageError] = useState<string | null>(null);

  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [presenceSnapshot, setPresenceSnapshot] = useState<{
    conversationId: string;
    memberId: string;
    online: boolean;
    available: boolean;
  } | null>(null);

  const requestId = useRef(0);
  const autoOpenedProjectId = useRef<string | null>(null);
  const refreshedConversationKey = useRef<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLInputElement>(null);
  const longPressTimer = useRef<number | null>(null);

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
      messages.filter(
        (message) => message[messageVisibilityColumn] !== true,
      ),
    [messageVisibilityColumn, messages],
  );


  // =========================================
  // FETCH LINKED BUSINESSES
  // =========================================

  const fetchMembers = useCallback(async (forceRefresh = false) => {
    try {
      const {
        data: sessionData,
        error: sessionError,
      } = await supabase.auth.getSession();

      if (sessionError) throw sessionError;
      setLoading(true);
      setError(null);
      setAuthRequired(false);
      if (!sessionData.session) {
        setCurrentUserId(null);
        setBusinessProjectId(null);
        setMembers([]);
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
        setAuthRequired(true);
        return;
      }

      setAuthRequired(false);
      setCurrentUserId(authData.user.id);

      if (isCustomerInbox) {
        setBusinessProjectId(null);
        setMembers(
          await getLinkedMembers(supabase, authData.user.id, forceRefresh),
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
        setMembers(
          await getProjectMembers(
            supabase,
            authData.user.id,
            project.id,
            forceRefresh,
          ),
        );
      }
    } catch (fetchError) {
      setAuthRequired(false);
      console.error("Could not load linked chat members:", fetchError);
      setError(
        fetchError instanceof Error
          ? fetchError.message
          : "Could not load your connected businesses.",
      );
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [isCustomerInbox, supabase]);


  // =========================================
  // INITIAL FETCH
  // =========================================

  useEffect(() => {
    void fetchMembers();
  }, [fetchMembers]);

  useEffect(() => {
    if (!isInbox || !currentUserId) return;

    let active = true;
    const markAllIncomingAsRead = async () => {
      const { data: membershipRows, error: membershipsError } = await supabase
        .from("conversation_members")
        .select("conversation_id")
        .eq("user_id", currentUserId);
      if (membershipsError) throw membershipsError;

      const conversationIds = [
        ...new Set((membershipRows ?? []).map((row) => row.conversation_id)),
      ];
      if (conversationIds.length > 0) {
        const { error: updateError } = await supabase
          .from("messages")
          .update({ is_read: true })
          .in("conversation_id", conversationIds)
          .neq("sender_id", currentUserId)
          .eq(messageVisibilityColumn, false)
          .eq("is_read", false);
        if (updateError) throw updateError;
      }

      if (active) {
        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
      }
    };

    void markAllIncomingAsRead().catch((readError: unknown) => {
      console.error("Could not mark inbox messages as read:", readError);
    });

    return () => {
      active = false;
    };
  }, [currentUserId, isInbox, messageVisibilityColumn, supabase]);


  // =========================================
  // FILTER BUSINESSES
  // =========================================

  const filteredMembers = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return members;

    return members.filter((member) => {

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
        location.toLowerCase().includes(query)
      );

    });
  }, [members, search]);


  // =========================================
  // SELECTED BUSINESS
  // =========================================

  const selectedMember = useMemo(() => {
    return members.find(
      (member) => member.project_id === selectedProjectId
    ) ?? null;
  }, [members, selectedProjectId]);
  const selectedPresence =
    presenceSnapshot?.conversationId === conversationId &&
    presenceSnapshot.memberId === selectedMember?.user_id
      ? presenceSnapshot
      : null;
  const selectedMemberOnline = selectedPresence?.online ?? false;
  const selectedPresenceLabel = selectedPresence
    ? selectedPresence.available
      ? selectedMemberOnline
        ? "Online"
        : "Offline"
      : "Status unavailable"
    : "Checking status...";

  useEffect(() => {
    if (!conversationId || !currentUserId || !selectedMember) return;

    const channel = supabase.channel(`chat-presence:${conversationId}`, {
      config: { presence: { key: currentUserId } },
    });

    const updatePresence = () => {
      const state = channel.presenceState();
      setPresenceSnapshot({
        conversationId,
        memberId: selectedMember.user_id,
        online: Boolean(state[selectedMember.user_id]?.length),
        available: true,
      });
    };

    channel.on("presence", { event: "sync" }, updatePresence);
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        void channel.track({
          user_id: currentUserId,
          online_at: new Date().toISOString(),
        }).then((trackStatus) => {
          if (trackStatus !== "ok") {
            console.error("Could not publish chat presence:", trackStatus);
            setPresenceSnapshot({
              conversationId,
              memberId: selectedMember.user_id,
              online: false,
              available: false,
            });
          }
        });
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error("Chat presence is unavailable:", status);
        setPresenceSnapshot({
          conversationId,
          memberId: selectedMember.user_id,
          online: false,
          available: false,
        });
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [conversationId, currentUserId, selectedMember, supabase]);


  // =========================================
  // OPEN OR CREATE CONVERSATION
  // =========================================

  const handleSelectMember = useCallback(async (member: LinkedMember) => {

    // Track each selection to prevent old requests
    // from replacing a newer selected conversation.

    const currentRequest = ++requestId.current;

    setSelectedProjectId(member.project_id);

    setMobileChatOpen(true);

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

      setMessages(messagesToShow);
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));


      // Update the member's conversation ID locally.

      setMembers((previous) =>
        previous.map((item) =>
          item.project_id === member.project_id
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
          err instanceof Error
            ? err.message
            : "Could not open this conversation."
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

  const handleMessageDelete = async () => {
    if (!messageDeletion || !currentUserId || deletingMessage) return;
    const message = messages.find(
      (item) => item.id === messageDeletion.messageId,
    );
    if (!message) {
      setMessageDeletion(null);
      return;
    }
    if (messageDeletion.permanently && message.sender_id !== currentUserId) {
      setDeleteMessageError("You can only permanently delete messages you sent.");
      return;
    }

    setDeletingMessage(true);
    setDeleteMessageError(null);
    try {
      const updates = messageDeletion.permanently
        ? { user_deleted: true, link_deleted: true }
        : { [messageVisibilityColumn]: true };
      let deleteQuery = supabase
        .from("messages")
        .update(updates)
        .eq("id", message.id);
      if (messageDeletion.permanently) {
        deleteQuery = deleteQuery.eq("sender_id", currentUserId);
      }

      const { data, error: deleteError } = await deleteQuery.select("id");
      if (deleteError) throw deleteError;
      if (!data?.length) {
        throw new Error("This message could not be deleted. Refresh and try again.");
      }

      setMessages((previous) =>
        previous.map((item) =>
          item.id === message.id ? { ...item, ...updates } : item,
        ),
      );
      setMessageDeletion(null);
      setOpenMessageActionsId(null);
      window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
    } catch (deleteFailure) {
      console.error("Could not delete chat message:", deleteFailure);
      setDeleteMessageError(
        deleteFailure instanceof Error
          ? deleteFailure.message
          : "The message could not be deleted. Please try again.",
      );
    } finally {
      setDeletingMessage(false);
    }
  };

  const handleSendMessage = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();
    const content = messageDraft.trim();
    if (!content || !conversationId || !currentUserId || sendingMessage) return;

    const targetConversationId = conversationId;
    setSendingMessage(true);
    setSendError(null);

    try {
      const { data, error: insertError } = await supabase
        .from("messages")
        .insert({
          conversation_id: targetConversationId,
          sender_id: currentUserId,
          content,
          is_read: false,
          user_deleted: false,
          link_deleted: false,
        })
        .select("id,conversation_id,sender_id,content,is_read,attachments,user_deleted,link_deleted,created_at")
        .single();

      if (insertError) throw insertError;

      if (conversationId === targetConversationId) {
        setMessages((previous) =>
          previous.some((message) => message.id === data.id)
            ? previous
            : [...previous, data],
        );
        setMessageDraft("");
        window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
        messageInputRef.current?.focus();
      }
    } catch (sendFailure) {
      console.error("Could not send chat message:", sendFailure);
      setSendError(
        sendFailure instanceof Error
          ? sendFailure.message
          : "Your message could not be sent. Please try again.",
      );
    } finally {
      setSendingMessage(false);
    }
  };

  useEffect(() => {
    if (loading) return;

    const searchParams = new URLSearchParams(window.location.search);
    const requestedConversationId = searchParams.get("conversationId");
    const requestedProjectId = searchParams.get("project");
    const requestKey = requestedConversationId
      ? `conversation:${requestedConversationId}`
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
  }, [messages]);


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

  return (

    <main
      className={
        isInbox
          ? "h-[100dvh] w-full overflow-hidden bg-slate-50 p-0 dark:bg-[#0B1220]"
          : "min-h-[calc(100dvh-72px)] bg-slate-50 p-0 dark:bg-[#0B1220] sm:p-4"
      }
    >

      <div
        className={`mx-auto flex overflow-hidden border border-slate-200 bg-white shadow-sm dark:border-[#253247] dark:bg-[#111C2E] ${
          isInbox
            ? "h-full min-h-0 w-full max-w-none border-0 shadow-none"
            : "h-[calc(100dvh-104px)] min-h-[540px] max-w-[1500px] sm:rounded-xl"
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
            md:flex md:w-[350px] lg:w-[390px]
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
                  Chats
                </h1>

                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Your connected businesses
                </p>
              </div>

            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
              {members.length}
            </span>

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
                placeholder="Search businesses..."
                className="w-full bg-transparent text-sm text-slate-800 outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400"
              />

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


            {!loading && !error && members.length === 0 && (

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
                selectedProjectId === member.project_id;

              return (

                <button
                  key={member.project_id}
                  type="button"
                  onClick={() => handleSelectMember(member)}
                  className={`
                    flex w-full items-center gap-3
                    border-b border-slate-100
                    px-4 py-3.5 text-left
                    transition-colors
                    dark:border-[#253247]
                    ${
                      isSelected
                        ? "bg-blue-50 dark:bg-[#172A46]"
                        : "hover:bg-slate-50 dark:hover:bg-[#172A46]"
                    }
                  `}
                >

                  <BusinessAvatar member={member} />

                  <div className="min-w-0 flex-1">

                    <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {member.business_name}
                    </h3>

                    <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                      {member.service_name
                        ? `Service: ${member.service_name}`
                        : member.category || "Business"}
                    </p>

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
                    <p className="mt-1 flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          selectedPresence?.available
                            ? selectedMemberOnline
                              ? "bg-green-500"
                              : "bg-slate-400"
                            : "bg-amber-400"
                        }`}
                        aria-hidden="true"
                      />
                      {selectedPresenceLabel}
                    </p>

                  </div>

                </div>

                <button
                  type="button"
                  aria-label="More options"
                  className="rounded-full p-2 text-slate-500 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-[#253247]"
                >
                  <MoreHorizontal size={21} />
                </button>

              </header>


              {/* =====================================
                  CHAT MESSAGES
              ===================================== */}

              <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-5">

                <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-end gap-3">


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

                          <button
                            type="button"
                            aria-label="Message actions"
                            onClick={() =>
                              setOpenMessageActionsId((current) =>
                                current === message.id ? null : message.id,
                              )
                            }
                            className={`absolute -top-2 z-10 rounded-full bg-white p-1.5 text-slate-500 opacity-100 shadow transition-opacity hover:text-slate-900 sm:opacity-0 group-hover:opacity-100 focus:opacity-100 dark:bg-[#253247] dark:text-slate-200 ${
                              isMine ? "left-0 -translate-x-1/2" : "right-0 translate-x-1/2"
                            }`}
                          >
                            <MoreHorizontal size={15} />
                          </button>

                          {openMessageActionsId === message.id && (
                            <div
                              className={`absolute bottom-full z-20 mb-2 min-w-40 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-slate-700 dark:bg-[#111C2E] ${
                                isMine ? "right-0" : "left-0"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setMessageDeletion({
                                    messageId: message.id,
                                    permanently: false,
                                  });
                                  setDeleteMessageError(null);
                                  setOpenMessageActionsId(null);
                                }}
                                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#253247]"
                              >
                                <Trash2 size={14} />
                                Delete for me
                              </button>
                              {isMine && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMessageDeletion({
                                      messageId: message.id,
                                      permanently: true,
                                    });
                                    setDeleteMessageError(null);
                                    setOpenMessageActionsId(null);
                                  }}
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
                            <p className="whitespace-pre-wrap break-words text-sm leading-6">
                              {message.content || "Attachment"}
                            </p>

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

                  <div ref={messagesEndRef} />

                </div>

              </div>


              <div className="shrink-0 bg-transparent p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-5 sm:pb-6">
                <form
                  onSubmit={handleSendMessage}
                  className="mx-auto max-w-4xl"
                >
                  {sendError && (
                    <p
                      role="alert"
                      className="mb-2 rounded-xl bg-red-50 px-4 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
                    >
                      {sendError}
                    </p>
                  )}
                  <div className="flex items-center gap-2 rounded-[28px] border border-white/80 bg-white/85 p-2 shadow-[0_8px_24px_rgba(30,64,175,0.12),inset_0_1px_1px_rgba(255,255,255,0.9)] backdrop-blur-xl focus-within:ring-2 focus-within:ring-blue-500/40 dark:border-white/10 dark:bg-[#101B2D]/90 dark:shadow-[0_8px_24px_rgba(0,0,0,0.3),inset_0_1px_1px_rgba(255,255,255,0.08)] sm:gap-3">
                    <input
                      ref={messageInputRef}
                      type="text"
                      value={messageDraft}
                      onChange={(event) => setMessageDraft(event.target.value)}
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
                        !messageDraft.trim() ||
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

      {messageDeletion && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingMessage) {
              setMessageDeletion(null);
              setDeleteMessageError(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-message-title"
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
          >
            <h2
              id="delete-message-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {messageDeletion.permanently
                ? "Delete this message permanently?"
                : "Delete this message for you?"}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              {messageDeletion.permanently
                ? "This removes the message from both sides of the conversation."
                : "The other person can still see this message."}
            </p>
            {deleteMessageError && (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-200"
              >
                {deleteMessageError}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingMessage}
                onClick={() => {
                  setMessageDeletion(null);
                  setDeleteMessageError(null);
                }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-[#253247]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingMessage}
                onClick={() => void handleMessageDelete()}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:cursor-wait disabled:opacity-60"
              >
                {deletingMessage ? "Deleting..." : "Delete"}
              </button>
            </div>
          </section>
        </div>
      )}

    </main>

  );
}
