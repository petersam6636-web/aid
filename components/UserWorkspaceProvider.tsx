"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import type {
  BusinessProfile,
  Role,
  Service,
  ServiceQueue,
} from "@/types";

type LoadStatus = "idle" | "loading" | "ready" | "error";

type LoadState<T> = {
  data: T;
  status: LoadStatus;
  error: string | null;
};

type UserProject = Pick<
  BusinessProfile,
  "id" | "user_id" | "business_name" | "category"
>;
type UserQueuePerson = Pick<
  ServiceQueue,
  | "id"
  | "user_id"
  | "name"
  | "phone_number"
  | "project_id"
  | "service_id"
  | "userMode"
  | "served"
  | "served_at"
  | "created_at"
  | "cancelled"
  | "cancelled_at"
  | "called_at"
>;
type UserCustomer = Pick<
  Role,
  "id" | "user_id" | "role" | "user_name" | "photo" | "phone_number"
>;

export type UnreadInboxMessage = {
  id: string;
  conversationId: string;
  preview: string;
  createdAt: string;
};

type InboxPreview = {
  messages: UnreadInboxMessage[];
  unreadCount: number;
};

type UserWorkspaceContextValue = {
  project: LoadState<UserProject | null>;
  services: LoadState<Service[]>;
  people: LoadState<UserQueuePerson[]>;
  customers: LoadState<UserCustomer[]>;
  inbox: LoadState<InboxPreview>;
  inboxRealtimeError: string | null;
  loadServices: (force?: boolean) => Promise<void>;
  loadPeople: (force?: boolean) => Promise<void>;
  loadCustomers: (force?: boolean) => Promise<void>;
  loadInbox: () => Promise<void>;
  loadProject: (force?: boolean) => Promise<UserProject | null>;
  getProjectError: () => string | null;
};

const UserWorkspaceContext =
  createContext<UserWorkspaceContextValue | null>(null);

function getErrorMessage(error: unknown) {
  return getFriendlyErrorMessage(
    error,
    "Unable to load your workspace right now. Please try again.",
    "UserWorkspace",
  );
}

function idleState<T>(data: T): LoadState<T> {
  return { data, status: "idle", error: null };
}

export function UserWorkspaceProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const [project, setProject] = useState<LoadState<UserProject | null>>(
    idleState(null),
  );
  const [services, setServices] = useState<LoadState<Service[]>>(
    idleState([]),
  );
  const [people, setPeople] = useState<LoadState<UserQueuePerson[]>>(
    idleState([]),
  );
  const [customers, setCustomers] = useState<LoadState<UserCustomer[]>>(
    idleState([]),
  );
  const [inbox, setInbox] = useState<LoadState<InboxPreview>>(
    idleState({ messages: [], unreadCount: 0 }),
  );
  const [inboxRealtimeError, setInboxRealtimeError] = useState<string | null>(
    null,
  );

  const clientRef = useRef<ReturnType<typeof createClient> | null>(null);
  const projectRef = useRef<UserProject | null>(null);
  const projectErrorRef = useRef<string | null>(null);
  const projectLoadedRef = useRef(false);
  const projectRequestRef = useRef<Promise<UserProject | null> | null>(null);
  const servicesLoadedRef = useRef(false);
  const servicesRequestRef = useRef<Promise<void> | null>(null);
  const peopleLoadedRef = useRef(false);
  const peopleErrorRef = useRef<string | null>(null);
  const peopleRequestRef = useRef<Promise<void> | null>(null);
  const peopleDataRef = useRef<UserQueuePerson[]>([]);
  const customersLoadedRef = useRef(false);
  const customersRequestRef = useRef<Promise<void> | null>(null);
  const inboxLoadedRef = useRef(false);
  const inboxRequestRef = useRef<Promise<void> | null>(null);

  const getClient = useCallback(() => {
    if (!clientRef.current) clientRef.current = createClient();
    return clientRef.current;
  }, []);
  const getProjectError = useCallback(() => projectErrorRef.current, []);

  const loadProject = useCallback(async (force = false) => {
    if (force) {
      projectLoadedRef.current = false;
      projectRef.current = null;
      projectErrorRef.current = null;
    }

    if (projectLoadedRef.current) return projectRef.current;
    if (projectRequestRef.current) return projectRequestRef.current;

    setProject((current) => ({ ...current, status: "loading", error: null }));
    const request = (async () => {
      try {
        const { data, error } = await getClient()
          .from("project")
          .select("id, user_id, business_name, category")
          .eq("user_id", userId)
          .maybeSingle();
        if (error) throw error;

        const result = (data as UserProject | null) ?? null;
        if (!result) {
          const message =
            "No business project is linked to this signed-in account. Verify that the project row uses this account's user ID and is readable by its owner.";
          projectErrorRef.current = message;
          projectLoadedRef.current = true;
          setProject({ data: null, status: "error", error: message });
          return null;
        }

        projectRef.current = result;
        projectErrorRef.current = null;
        projectLoadedRef.current = true;
        setProject({ data: result, status: "ready", error: null });
        return result;
      } catch (error) {
        const message = getErrorMessage(error);
        projectErrorRef.current = message;
        setProject({ data: null, status: "error", error: message });
        return null;
      } finally {
        projectRequestRef.current = null;
      }
    })();

    projectRequestRef.current = request;
    return request;
  }, [getClient, userId]);

  const loadServices = useCallback(async (force = false) => {
    if (force) servicesLoadedRef.current = false;
    if (servicesLoadedRef.current) return;
    if (servicesRequestRef.current) return servicesRequestRef.current;

    setServices((current) => ({ ...current, status: "loading", error: null }));
    const request = (async () => {
      try {
        const business = await loadProject();
        if (projectErrorRef.current) throw new Error(projectErrorRef.current);
        if (!business) {
          servicesLoadedRef.current = true;
          setServices({ data: [], status: "ready", error: null });
          return;
        }

        const { data, error } = await getClient()
          .from("services")
          .select(
            "id, project_id, service_name, category, description, price, created_at, updated_at",
          )
          .eq("project_id", business.id)
          .order("created_at", { ascending: false });
        if (error) throw error;

        servicesLoadedRef.current = true;
        setServices({
          data: (data ?? []) as Service[],
          status: "ready",
          error: null,
        });
      } catch (error) {
        setServices({
          data: [],
          status: "error",
          error: getErrorMessage(error),
        });
      } finally {
        servicesRequestRef.current = null;
      }
    })();

    servicesRequestRef.current = request;
    return request;
  }, [getClient, loadProject]);

  const loadPeople = useCallback(async (force = false) => {
    if (force) {
      peopleLoadedRef.current = false;
      peopleErrorRef.current = null;
    }
    if (peopleLoadedRef.current) return;
    if (peopleRequestRef.current) return peopleRequestRef.current;

    setPeople((current) => ({ ...current, status: "loading", error: null }));
    const request = (async () => {
      try {
        const business = await loadProject();
        if (projectErrorRef.current) throw new Error(projectErrorRef.current);
        if (!business) {
          peopleDataRef.current = [];
          peopleLoadedRef.current = true;
          setPeople({ data: [], status: "ready", error: null });
          return;
        }

        const { data, error } = await getClient()
          .from("service_queues")
          .select(
            "id, user_id, name, phone_number, project_id, service_id, userMode, served, served_at, created_at, cancelled, cancelled_at, called_at",
          )
          .eq("project_id", business.id)
          .eq("served", false)
          .eq("cancelled", false)
          .order("created_at", { ascending: true });
        if (error) throw error;

        const result = (data ?? []) as UserQueuePerson[];
        peopleDataRef.current = result;
        peopleErrorRef.current = null;
        peopleLoadedRef.current = true;
        setPeople({ data: result, status: "ready", error: null });
      } catch (error) {
        const message = getErrorMessage(error);
        peopleErrorRef.current = message;
        setPeople({ data: [], status: "error", error: message });
      } finally {
        peopleRequestRef.current = null;
      }
    })();

    peopleRequestRef.current = request;
    return request;
  }, [getClient, loadProject]);

  const loadCustomers = useCallback(async (force = false) => {
    if (force) customersLoadedRef.current = false;
    if (customersLoadedRef.current) return;
    if (customersRequestRef.current) return customersRequestRef.current;

    setCustomers((current) => ({ ...current, status: "loading", error: null }));
    const request = (async () => {
      try {
        await loadPeople();
        if (peopleErrorRef.current) throw new Error(peopleErrorRef.current);

        const customerIds = [
          ...new Set(
            peopleDataRef.current
              .map((person) => person.user_id)
              .filter((userId): userId is string => Boolean(userId)),
          ),
        ];
        if (customerIds.length === 0) {
          customersLoadedRef.current = true;
          setCustomers({ data: [], status: "ready", error: null });
          return;
        }

        const { data, error } = await getClient()
          .from("roles")
          .select("id, user_id, role, user_name, photo, phone_number")
          .in("user_id", customerIds);
        if (error) throw error;

        customersLoadedRef.current = true;
        setCustomers({
          data: (data ?? []) as UserCustomer[],
          status: "ready",
          error: null,
        });
      } catch (error) {
        setCustomers({
          data: [],
          status: "error",
          error: getErrorMessage(error),
        });
      } finally {
        customersRequestRef.current = null;
      }
    })();

    customersRequestRef.current = request;
    return request;
  }, [getClient, loadPeople]);

  const loadInbox = useCallback(async (force = false) => {
    if (force) inboxLoadedRef.current = false;
    if (inboxLoadedRef.current) return;
    if (inboxRequestRef.current) return inboxRequestRef.current;

    setInbox((current) => ({ ...current, status: "loading", error: null }));
    const request = (async () => {
      try {
        const client = getClient();
        const { data: membershipRows, error: membershipError } = await client
          .from("conversation_members")
          .select("conversation_id")
          .eq("user_id", userId)
          .limit(100);
        if (membershipError) throw membershipError;

        const conversationIds = [
          ...new Set((membershipRows ?? []).map((row) => row.conversation_id)),
        ];

        const [messagesResult, announcementsResult] = await Promise.all([
          conversationIds.length > 0
            ? client
                .from("messages")
                .select(
                  "id, conversation_id, content, created_at",
                  { count: "exact" },
                )
                .in("conversation_id", conversationIds)
                .neq("sender_id", userId)
                .or("is_read.eq.false,is_read.is.null")
                .eq("user_deleted", false)
                .order("created_at", { ascending: false })
                .limit(5)
            : Promise.resolve({ data: [], count: 0, error: null }),
          client
            .from("user_messages")
            .select(
              "id, content, attachments, created_at",
              { count: "exact" },
            )
            .eq("user_id", userId)
            .or("is_read.eq.false,is_read.is.null")
            .order("created_at", { ascending: false })
            .limit(5),
        ]);
        if (messagesResult.error) throw messagesResult.error;
        if (announcementsResult.error) {
          console.error(
            "Could not load unread announcements:",
            announcementsResult.error,
          );
        }

        const directMessages: UnreadInboxMessage[] = (
          messagesResult.data ?? []
        ).flatMap((message) => {
          const preview = message.content?.trim() ?? "";
          if (!preview) return [];

          return [{
            id: message.id,
            conversationId: message.conversation_id,
            preview,
            createdAt: message.created_at,
          }];
        });
        const announcementMessages: UnreadInboxMessage[] = (
          announcementsResult.data ?? []
        ).flatMap((announcement) => {
          const preview =
            (typeof announcement.content === "string" &&
              announcement.content.trim()) ||
            (Array.isArray(announcement.attachments) &&
            announcement.attachments.length > 0
              ? "Announcement attachment"
              : "");
          if (!preview) return [];

          return [{
            id: `announcement-${announcement.id}`,
            conversationId: "announcement",
            preview,
            createdAt: announcement.created_at,
          }];
        });

        const messages = [...directMessages, ...announcementMessages]
          .sort(
            (left, right) =>
              new Date(right.createdAt).getTime() -
              new Date(left.createdAt).getTime(),
          )
          .slice(0, 5);
        const totalUnreadCount =
          (messagesResult.count ?? 0) + (announcementsResult.count ?? 0);

        inboxLoadedRef.current = true;
        setInbox({
          data: { messages, unreadCount: totalUnreadCount },
          status: "ready",
          error: null,
        });
      } catch (error) {
        setInbox((current) => ({
          ...current,
          status: "error",
          error: getErrorMessage(error),
        }));
      } finally {
        inboxRequestRef.current = null;
      }
    })();

    inboxRequestRef.current = request;
    return request;
  }, [getClient, userId]);

  useEffect(() => {
    let active = true;
    let refreshTimeout: ReturnType<typeof setTimeout> | undefined;
    const client = getClient();
    const refreshInbox = () => {
      if (refreshTimeout) clearTimeout(refreshTimeout);
      refreshTimeout = setTimeout(() => {
        if (active) void loadInbox(true);
      }, 120);
    };
    const channel = client
      .channel(`user-workspace-inbox-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "messages",
        },
        refreshInbox,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "user_messages",
          filter: `user_id=eq.${userId}`,
        },
        refreshInbox,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversation_members",
          filter: `user_id=eq.${userId}`,
        },
        refreshInbox,
      )
      .subscribe((status) => {
        if (!active) return;
        if (status === "SUBSCRIBED") {
          setInboxRealtimeError(null);
        } else if (
          status === "CHANNEL_ERROR" ||
          status === "TIMED_OUT" ||
          status === "CLOSED"
        ) {
          setInboxRealtimeError("Live inbox updates are unavailable right now.");
        }
      });

    window.addEventListener("buzaid:unread-messages-changed", refreshInbox);
    void loadProject();
    void loadInbox();

    return () => {
      active = false;
      if (refreshTimeout) clearTimeout(refreshTimeout);
      window.removeEventListener(
        "buzaid:unread-messages-changed",
        refreshInbox,
      );
      void client.removeChannel(channel);
    };
  }, [getClient, loadInbox, loadProject, userId]);

  const contextValue = useMemo(
    () => ({
      project,
      services,
      people,
      customers,
      inbox,
      inboxRealtimeError,
      loadServices,
      loadPeople,
      loadCustomers,
      loadInbox,
      loadProject,
      getProjectError,
    }),
    [
      project,
      services,
      people,
      customers,
      inbox,
      inboxRealtimeError,
      loadServices,
      loadPeople,
      loadCustomers,
      loadInbox,
      loadProject,
      getProjectError,
    ],
  );

  return (
    <UserWorkspaceContext.Provider value={contextValue}>
      {children}
    </UserWorkspaceContext.Provider>
  );
}

export function useUserWorkspace() {
  const context = useContext(UserWorkspaceContext);
  if (!context) {
    throw new Error(
      "useUserWorkspace must be used within a UserWorkspaceProvider.",
    );
  }
  return context;
}
