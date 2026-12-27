"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import type {
  BusinessProfile,
  Service,
  ServiceQueue,
} from "@/types";
import type {
  BusinessOperationsSummary,
  CancelledQueueHistoryItem,
  CustomerActivityItem,
  CustomerDashboardProps,
  MessagePreview,
  QueueActivityPoint,
  QueueCardData,
  QueueCustomerPreview,
  QueueServiceOption,
  QueueStatusCounts,
  SavedBusinessPreview,
} from "./types";
import CustomerDashboard from "./CustomerDashboard";
import { formatQueueCustomers } from "@/lib/queue/format-customers";
import LoadingState from "@/components/ui/LoadingState";

type DashboardData = Omit<
  CustomerDashboardProps,
  "inboxHref" | "queueCustomersLoading" | "queueCustomersError"
>;
type QueueRow = Pick<
  ServiceQueue,
  | "id"
  | "user_id"
  | "name"
  | "project_id"
  | "service_id"
  | "served"
  | "served_at"
  | "created_at"
  | "cancelled"
  | "cancelled_at"
  | "called_at"
> &
  Partial<Pick<ServiceQueue, "queue_code">>;
type BusinessRow = Pick<
  BusinessProfile,
  | "id"
  | "business_name"
  | "category"
  | "country"
  | "city"
  | "town"
  | "village"
  | "suburb"
>;
type ServiceRow = Pick<Service, "id" | "project_id" | "service_name">;
type QueueState = QueueCardData["status"];

function getErrorMessage(error: unknown, fallback: string) {
  return getFriendlyErrorMessage(error, fallback, "CustomerDashboard");
}

const EMPTY_STATUS: QueueStatusCounts = {
  waiting: 0,
  called: 0,
  served: 0,
  cancelled: 0,
};

function getLocalDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getQueueStatus(queue: QueueRow): QueueState {
  if (queue.served) return "served";
  if (queue.cancelled) return "cancelled";
  if (queue.called_at) return "called";
  return "waiting";
}

function toBusinessPreview(business: BusinessRow): SavedBusinessPreview {
  const location = [
    business.suburb,
    business.village,
    business.town,
    business.city,
    business.country,
  ].find((part) => part?.trim());

  return {
    id: business.id,
    businessName: business.business_name,
    category: business.category,
    city: location ?? null,
    photoUrl: null,
    href: `/businesses/${business.id}`,
  };
}

function makeQueueActivity(queues: QueueRow[]): QueueActivityPoint[] {
  const today = new Date();
  const countsByDate = new Map<string, number>();
  const days: QueueActivityPoint[] = [];

  for (let daysAgo = 6; daysAgo >= 0; daysAgo -= 1) {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - daysAgo,
    );
    const key = getLocalDateKey(date);
    countsByDate.set(key, 0);
    days.push({
      label: date.toLocaleDateString("en-GH", { weekday: "short" }),
      queues: 0,
    });
  }

  for (const queue of queues) {
    const date = new Date(queue.created_at);
    const key = getLocalDateKey(date);
    if (countsByDate.has(key)) {
      countsByDate.set(key, (countsByDate.get(key) ?? 0) + 1);
    }
  }

  return days.map((day, index) => {
    const date = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - (6 - index),
    );
    return { ...day, queues: countsByDate.get(getLocalDateKey(date)) ?? 0 };
  });
}

async function loadDashboardData(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  metadata: Record<string, unknown>,
  projectId: string | null,
): Promise<DashboardData> {
  const savedBusinessesRequest = projectId
    ? Promise.resolve({ data: [], error: null })
    : supabase
        .from("saved_businesses")
        .select("project_id")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
  const membershipsRequest = supabase
    .from("conversation_members")
    .select("conversation_id")
    .eq("user_id", userId)
    .limit(100);
  const discoveredBusinessesRequest = projectId
    ? Promise.resolve({ data: [], error: null })
    : supabase
        .from("project")
        .select(
          "id, business_name, category, country, city, town, village, suburb",
        )
        .order("created_at", { ascending: false })
        .limit(8);
  const today = new Date();
  const queuesRequest = projectId
    ? supabase
        .from("service_queues")
        .select(
        "id, user_id, name, project_id, service_id, queue_code, served, served_at, created_at, cancelled, cancelled_at, called_at",
        )
        .eq("project_id", projectId)
        .order("created_at", { ascending: false })
    : supabase
        .from("service_queues")
        .select(
          "id, user_id, name, project_id, service_id, queue_code, served, served_at, created_at, cancelled, cancelled_at, called_at",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false });
  const [
    roleResult,
    queueResult,
    savedResult,
    membershipResult,
    discoveredResult,
  ] = await Promise.all([
    supabase
      .from("roles")
      .select("user_name, photo")
      .eq("user_id", userId)
      .maybeSingle(),
    queuesRequest,
    savedBusinessesRequest,
    membershipsRequest,
    discoveredBusinessesRequest,
  ]);

  if (roleResult.error) throw roleResult.error;
  if (queueResult.error) throw queueResult.error;
  if (savedResult.error) throw savedResult.error;
  if (membershipResult.error) throw membershipResult.error;
  if (discoveredResult.error) throw discoveredResult.error;

  const queues = (queueResult.data ?? []) as QueueRow[];
  const savedBusinessIds = [
    ...new Set((savedResult.data ?? []).map((saved) => saved.project_id)),
  ];
  const discoveredBusinesses = (discoveredResult.data ?? []) as BusinessRow[];
  const conversationIds = [
    ...new Set((membershipResult.data ?? []).map((member) => member.conversation_id)),
  ];
  const businessIds = [
    ...new Set([
      ...(projectId ? [projectId] : []),
      ...discoveredBusinesses.map((business) => business.id),
      ...savedBusinessIds,
      ...queues.map((queue) => queue.project_id),
    ]),
  ];

  const [businessResult, serviceResult, messageResult] = await Promise.all([
    businessIds.length
      ? supabase
          .from("project")
          .select(
            "id, business_name, category, country, city, town, village, suburb",
          )
          .in("id", businessIds)
      : Promise.resolve({ data: [], error: null }),
    businessIds.length
      ? supabase
          .from("services")
          .select("id, project_id, service_name")
          .in("project_id", businessIds)
      : Promise.resolve({ data: [], error: null }),
    conversationIds.length
      ? supabase
          .from("messages")
        .select("id, conversation_id, sender_id, content, is_read, user_deleted, link_deleted, created_at")
          .in("conversation_id", conversationIds)
        .eq(projectId ? "user_deleted" : "link_deleted", false)
          .order("created_at", { ascending: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (businessResult.error) throw businessResult.error;
  if (serviceResult.error) throw serviceResult.error;
  if (messageResult.error) throw messageResult.error;

  const businesses = (businessResult.data ?? []) as BusinessRow[];
  const services = (serviceResult.data ?? []) as ServiceRow[];
  const serviceById = new Map(services.map((service) => [service.id, service]));
  const businessById = new Map(
    businesses.map((business) => [business.id, business]),
  );
  const orderedQueues = [...queues].sort(
    (left, right) =>
      new Date(left.created_at).getTime() - new Date(right.created_at).getTime(),
  );
  const activeQueueRows = orderedQueues.filter(
    (queue) => !queue.served && !queue.cancelled,
  );
  const activeQueueIds = new Set(activeQueueRows.map((queue) => queue.id));
  const queueStatus = { ...EMPTY_STATUS };
  const serviceCounts = new Map<string, number>();

  for (const queue of queues) {
    const status = getQueueStatus(queue);
    queueStatus[status] += 1;
    const serviceName = serviceById.get(queue.service_id)?.service_name;
    if (serviceName) {
      serviceCounts.set(serviceName, (serviceCounts.get(serviceName) ?? 0) + 1);
    }
  }

  const todayKey = getLocalDateKey(today);
  const businessOperations: BusinessOperationsSummary = {
    queuesToday: queues.filter(
      (queue) => getLocalDateKey(new Date(queue.created_at)) === todayKey,
    ).length,
    servedToday: queues.filter(
      (queue) =>
        queue.served_at &&
        getLocalDateKey(new Date(queue.served_at)) === todayKey,
    ).length,
    waiting: queues.filter(
      (queue) =>
        getLocalDateKey(new Date(queue.created_at)) === todayKey &&
        !queue.served &&
        !queue.cancelled &&
        !queue.called_at,
    ).length,
    cancelledToday: queues.filter(
      (queue) =>
        queue.cancelled_at &&
        getLocalDateKey(new Date(queue.cancelled_at)) === todayKey,
    ).length,
  };
  const servedQueueHistory = queues
    .filter((queue) => queue.served)
    .sort(
      (left, right) =>
        new Date(right.served_at ?? right.created_at).getTime() -
        new Date(left.served_at ?? left.created_at).getTime(),
    )
    .map((queue) => ({
      id: queue.id,
      customerName: queue.name,
      queueCode: queue.queue_code ?? "",
      serviceName:
        serviceById.get(queue.service_id)?.service_name ?? "Service",
      servedAt: queue.served_at ?? queue.created_at,
    }));
  const cancelledQueueHistory: CancelledQueueHistoryItem[] = queues
    .filter((queue) => queue.cancelled && !queue.served)
    .sort(
      (left, right) =>
        new Date(right.cancelled_at ?? right.created_at).getTime() -
        new Date(left.cancelled_at ?? left.created_at).getTime(),
    )
    .map((queue) => ({
      id: queue.id,
      customerName: queue.name,
      queueCode: queue.queue_code ?? "",
      serviceName:
        serviceById.get(queue.service_id)?.service_name ?? "Service",
      cancelledAt: queue.cancelled_at ?? queue.created_at,
    }));
  const latestActiveQueue = [...queues]
    .filter((queue) => activeQueueIds.has(queue.id))
    .sort(
      (left, right) =>
        new Date(right.created_at).getTime() -
        new Date(left.created_at).getTime(),
    )[0];
  const currentQueueRow = latestActiveQueue ?? queues[0] ?? null;
  let currentQueue: QueueCardData | null = null;

  if (currentQueueRow) {
    const service = serviceById.get(currentQueueRow.service_id);
    const business = businessById.get(currentQueueRow.project_id);
    const sameServiceQueueIndex = activeQueueRows
      .filter(
        (queue) =>
          queue.project_id === currentQueueRow.project_id &&
          queue.service_id === currentQueueRow.service_id,
      )
      .findIndex((queue) => queue.id === currentQueueRow.id);

    currentQueue = {
      id: currentQueueRow.id,
      queueCode: currentQueueRow.queue_code ?? "",
      serviceName: service?.service_name ?? "Service",
      businessName: business?.business_name ?? "Business",
      createdAt: currentQueueRow.created_at,
      status: getQueueStatus(currentQueueRow),
      position:
        sameServiceQueueIndex >= 0 ? sameServiceQueueIndex + 1 : null,
      peopleAhead: sameServiceQueueIndex >= 0 ? sameServiceQueueIndex : null,
    };
  }

  const incomingMessages = (messageResult.data ?? []).filter(
    (message) => message.sender_id !== userId,
  );
  const unreadMessages = incomingMessages.filter((message) => !message.is_read).length;
  const unreadPreviews = incomingMessages.filter((message) => !message.is_read);
  const latestMessages = (unreadPreviews.length > 0
    ? unreadPreviews
    : incomingMessages
  ).slice(0, 5);
  const senderIds = [
    ...new Set(
      latestMessages.map((message) => message.sender_id),
    ),
  ];
  const senderResult = senderIds.length
    ? await supabase
        .from("roles")
        .select("user_id, user_name, photo")
        .in("user_id", senderIds)
    : { data: [], error: null };
  if (senderResult.error) throw senderResult.error;

  const senderById = new Map(
    (senderResult.data ?? []).map((sender) => [sender.user_id, sender]),
  );
  const messages: MessagePreview[] = latestMessages.map((message) => {
    const sender = senderById.get(message.sender_id);
    return {
      id: message.id,
      conversationId: message.conversation_id,
      senderName: sender?.user_name || "Business",
      senderPhoto: sender?.photo ?? null,
      preview: message.content?.trim() || "Sent an attachment",
      createdAt: message.created_at,
      unreadCount: message.is_read ? 0 : 1,
    };
  });

  const profileName =
    roleResult.data?.user_name ||
    (typeof metadata.full_name === "string" ? metadata.full_name : null) ||
    (typeof metadata.name === "string" ? metadata.name : null) ||
    "Customer";
  const recentActivity: CustomerActivityItem[] = queues
    .slice(0, 5)
    .map((queue) => {
      const status = getQueueStatus(queue);
      const serviceName =
        serviceById.get(queue.service_id)?.service_name ?? "Service";
      const businessName =
        businessById.get(queue.project_id)?.business_name ?? "Business";

      return {
        id: queue.id,
        title:
          status === "served"
            ? "Service completed"
            : status === "cancelled"
              ? "Queue cancelled"
              : status === "called"
                ? "You were called"
                : "Joined a queue",
        description: `${serviceName} at ${businessName}`,
        createdAt: queue.served_at ?? queue.cancelled_at ?? queue.created_at,
        status:
          status === "served"
            ? "success"
            : status === "cancelled"
              ? "cancelled"
              : status === "waiting"
                ? "pending"
                : "info",
      };
    });

  const savedBusinesses: SavedBusinessPreview[] = savedBusinessIds
    .map((id) => businessById.get(id))
    .filter((business): business is BusinessRow => Boolean(business))
    .map(toBusinessPreview);

  return {
    profile: {
      name: profileName,
      photo: roleResult.data?.photo ?? null,
    },
    businessServices: [],
    isBusinessOwner: Boolean(projectId),
    businessName: projectId
      ? businessById.get(projectId)?.business_name ?? null
      : null,
    businessProjectId: projectId,
    currentQueue,
    activeQueues: queueStatus.waiting + queueStatus.called,
    completedQueues: queueStatus.served,
    servedQueueHistory,
    cancelledQueueHistory,
    queueCustomers: [],
    queueActivity: makeQueueActivity(queues),
    queueStatus,
    businesses: discoveredBusinesses.map(toBusinessPreview),
    popularServices: [...serviceCounts.entries()]
      .map(([serviceName, queueCount]) => ({ serviceName, queueCount }))
      .sort((left, right) => right.queueCount - left.queueCount)
      .slice(0, 5),
    savedBusinesses,
    messages,
    unreadMessages,
    recentActivity,
    businessOperations,
  };
}

function getDashboardPreview(isBusinessOwner = false): DashboardData {
  const now = Date.now();
  const minutesAgo = (minutes: number) =>
    new Date(now - minutes * 60_000).toISOString();

  return {
    profile: { name: "Jordan Mensah", photo: null },
    businessServices: [],
    currentQueue: {
      id: "preview-current-queue",
      queueCode: "Q-028",
      serviceName: "Standard haircut",
      businessName: "Northside Studio",
      createdAt: minutesAgo(18),
      status: "called",
      position: 2,
      peopleAhead: 1,
      estimatedWait: "About 5 minutes",
    },
    queueCustomers: [
      {
        id: "preview-queue-customer-1",
        customerName: "Ama Osei",
        photoUrl: "/avatars/female.svg",
        phoneNumber: null,
        serviceName: "Consultation",
        joinedAt: minutesAgo(140),
        served: false,
        status: "called",
      },
      {
        id: "preview-queue-customer-2",
        customerName: "Kofi Mensah",
        photoUrl: "/avatars/male.svg",
        phoneNumber: null,
        serviceName: "Standard haircut",
        joinedAt: minutesAgo(115),
        served: false,
        status: "waiting",
      },
      {
        id: "preview-queue-customer-3",
        customerName: "Abena Boateng",
        photoUrl: "/avatars/female.svg",
        phoneNumber: null,
        serviceName: "Hair wash",
        joinedAt: minutesAgo(95),
        served: false,
        status: "called",
      },
      {
        id: "preview-queue-customer-4",
        customerName: "Kwame Asare",
        photoUrl: "/avatars/male.svg",
        phoneNumber: null,
        serviceName: "Vehicle service",
        joinedAt: minutesAgo(80),
        served: false,
        status: "waiting",
      },
      {
        id: "preview-queue-customer-5",
        customerName: "Efua Owusu",
        photoUrl: "/avatars/female.svg",
        phoneNumber: null,
        serviceName: "Consultation",
        joinedAt: minutesAgo(60),
        served: false,
        status: "waiting",
      },
      {
        id: "preview-queue-customer-6",
        customerName: "Kojo Appiah",
        photoUrl: "/avatars/male.svg",
        phoneNumber: null,
        serviceName: "Standard haircut",
        joinedAt: minutesAgo(45),
        served: false,
        status: "waiting",
      },
      {
        id: "preview-queue-customer-7",
        customerName: "Akosua Agyeman",
        photoUrl: "/avatars/female.svg",
        phoneNumber: null,
        serviceName: "Hair wash",
        joinedAt: minutesAgo(25),
        served: false,
        status: "waiting",
      },
      {
        id: "preview-queue-customer-8",
        customerName: "Yaw Frimpong",
        photoUrl: "/avatars/male.svg",
        phoneNumber: null,
        serviceName: "Standard haircut",
        joinedAt: minutesAgo(8),
        served: false,
        status: "waiting",
      },
    ],
    activeQueues: 8,
    completedQueues: 18,
    servedQueueHistory: [],
    cancelledQueueHistory: [],
    queueActivity: makeQueueActivity([]).map((point, index) => ({
      ...point,
      queues: [2, 4, 3, 6, 5, 8, 4][index],
    })),
    queueStatus: {
      waiting: 6,
      called: 2,
      served: 18,
      cancelled: 1,
    },
    businesses: [
      {
        id: "preview-business-1",
        businessName: "Northside Studio",
        category: "Barber",
        city: "Accra",
        photoUrl: null,
        href: "/explore",
      },
      {
        id: "preview-business-2",
        businessName: "Care Point Clinic",
        category: "Healthcare",
        city: "Tema",
        photoUrl: null,
        href: "/explore",
      },
      {
        id: "preview-business-3",
        businessName: "Fresh Table",
        category: "Restaurant",
        city: "Accra",
        photoUrl: null,
        href: "/explore",
      },
      {
        id: "preview-business-4",
        businessName: "Quick Fix Garage",
        category: "Repairs",
        city: "Madina",
        photoUrl: null,
        href: "/explore",
      },
    ],
    popularServices: [
      { serviceName: "Standard haircut", queueCount: 12 },
      { serviceName: "Consultation", queueCount: 9 },
      { serviceName: "Hair wash", queueCount: 7 },
      { serviceName: "Vehicle service", queueCount: 5 },
      { serviceName: "Table booking", queueCount: 3 },
    ],
    savedBusinesses: [
      {
        id: "preview-saved-1",
        businessName: "Northside Studio",
        category: "Barber",
        city: "Accra",
        photoUrl: null,
        href: "/explore",
      },
      {
        id: "preview-saved-2",
        businessName: "Care Point Clinic",
        category: "Healthcare",
        city: "Tema",
        photoUrl: null,
        href: "/explore",
      },
    ],
    messages: [
      {
        id: "preview-message-1",
        conversationId: "preview-conversation-1",
        senderName: "Northside Studio",
        preview: "Your appointment is coming up shortly.",
        createdAt: minutesAgo(12),
        unreadCount: 1,
      },
      {
        id: "preview-message-2",
        conversationId: "preview-conversation-2",
        senderName: "Care Point Clinic",
        preview: "Please bring your membership card.",
        createdAt: minutesAgo(48),
        unreadCount: 1,
      },
      {
        id: "preview-message-3",
        conversationId: "preview-conversation-3",
        senderName: "Fresh Table",
        preview: "We have confirmed your reservation.",
        createdAt: minutesAgo(120),
      },
      {
        id: "preview-message-4",
        conversationId: "preview-conversation-4",
        senderName: "Quick Fix Garage",
        preview: "Your vehicle is ready for collection.",
        createdAt: minutesAgo(300),
        unreadCount: 1,
      },
      {
        id: "preview-message-5",
        conversationId: "preview-conversation-5",
        senderName: "Northside Studio",
        preview: "Thanks for visiting us today!",
        createdAt: minutesAgo(1440),
      },
    ],
    unreadMessages: 3,
    isBusinessOwner,
    businessName: isBusinessOwner ? "Northside Studio" : null,
    businessProjectId: null,
    businessOperations: {
      queuesToday: 8,
      servedToday: 4,
      waiting: 6,
      cancelledToday: 1,
    },
    recentActivity: [
      {
        id: "preview-activity-1",
        title: "You were called",
        description: "Standard haircut at Northside Studio",
        createdAt: minutesAgo(18),
        status: "info",
      },
      {
        id: "preview-activity-2",
        title: "Service completed",
        description: "Consultation at Care Point Clinic",
        createdAt: minutesAgo(180),
        status: "success",
      },
      {
        id: "preview-activity-3",
        title: "Joined a queue",
        description: "Vehicle service at Quick Fix Garage",
        createdAt: minutesAgo(300),
        status: "pending",
      },
      {
        id: "preview-activity-4",
        title: "Queue cancelled",
        description: "Table booking at Fresh Table",
        createdAt: minutesAgo(720),
        status: "cancelled",
      },
      {
        id: "preview-activity-5",
        title: "Service completed",
        description: "Hair wash at Northside Studio",
        createdAt: minutesAgo(1440),
        status: "success",
      },
    ],
  };
}

export default function CustomerDashboardLive() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const isBusinessDashboard = pathname.startsWith("/user/");
  const {
    project,
    people,
    customers,
    services,
    loadPeople,
    loadCustomers,
    loadServices,
    loadProject,
    getProjectError,
  } = useUserWorkspace();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(true);
  const [live, setLive] = useState(false);
  const [previewMode, setPreviewMode] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const activeQueueUserIdsRef = useRef<Set<string>>(new Set());

  const queueCustomers = useMemo<QueueCustomerPreview[]>(
    () =>
      formatQueueCustomers({
        people: people.data,
        customers: customers.data,
        services: services.data,
      }),
    [customers.data, people.data, services.data],
  );

  useEffect(() => {
    const ids = new Set<string>();
    for (const person of people.data) {
      if (person.user_id) ids.add(person.user_id);
    }
    activeQueueUserIdsRef.current = ids;
  }, [people.data]);
  const queueCustomersLoading = [
    people.status,
    customers.status,
    services.status,
  ].some((status) => status === "idle" || status === "loading");
  const queueCustomersError =
    people.error ?? customers.error ?? services.error;

  useEffect(() => {
    let active = true;
    const searchParams = new URLSearchParams(search);
    const liveRequested = searchParams.get("live") === "1";
    const previewRequested =
      !liveRequested &&
      (searchParams.get("preview") === "1" ||
        (process.env.NODE_ENV === "development" &&
          pathname !== "/user/queue"));

    if (previewRequested) {
      const previewTimer = window.setTimeout(() => {
        if (!active) return;
        setDashboard(getDashboardPreview(isBusinessDashboard));
        setSignedIn(true);
        setPreviewMode(true);
        setLoading(false);
      }, 0);

      return () => {
        active = false;
        window.clearTimeout(previewTimer);
      };
    }

    void Promise.all([loadPeople(), loadCustomers(), loadServices()]);

    const supabase = createClient();
    let refreshTimeout: ReturnType<typeof setTimeout> | undefined;
    let channel: ReturnType<typeof supabase.channel> | undefined;

    const scheduleRefresh = () => {
      if (refreshTimeout) clearTimeout(refreshTimeout);
      refreshTimeout = setTimeout(() => {
        void load().catch((loadError: unknown) => {
          if (active) {
            setError(getErrorMessage(loadError, "Unable to refresh your dashboard."));
          }
        });
      }, 150);
    };

    const load = async () => {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        if (active) {
          setSignedIn(false);
          setLoading(false);
        }
        return null;
      }

      setSignedIn(true);
      const metadata =
        user.user_metadata as Record<string, unknown>;
      const business = isBusinessDashboard ? await loadProject() : null;
      if (isBusinessDashboard && !business) {
        throw new Error(
          getProjectError() ??
            project.error ??
            "Your business project could not be found.",
        );
      }
      const result = await loadDashboardData(
        supabase,
        user.id,
        metadata,
        business?.id ?? null,
      );
      if (active) {
        setDashboard(result);
        setPreviewMode(false);
        setError(null);
        setLoading(false);
      }
      return user.id;
    };

    const start = async () => {
      try {
        const userId = await load();
        if (!userId || !active) return;
        const business = isBusinessDashboard ? await loadProject() : null;
        const refreshQueue = () => {
          if (business) {
            void loadPeople(true).then(() =>
              Promise.all([loadCustomers(true), loadServices(true)]),
            );
            scheduleRefresh();
          } else {
            scheduleRefresh();
          }
        };

        let queueChannel = supabase
          .channel(`customer-dashboard-${userId}`)
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "service_queues",
              filter: business
                ? `project_id=eq.${business.id}`
                : `user_id=eq.${userId}`,
            },
            refreshQueue,
          );
        queueChannel = queueChannel
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "messages",
            },
            scheduleRefresh,
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "conversation_members",
              filter: `user_id=eq.${userId}`,
            },
            scheduleRefresh,
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "roles",
              ...(business ? {} : { filter: `user_id=eq.${userId}` }),
            },
            (payload) => {
              if (!business) {
                scheduleRefresh();
                return;
              }
              const nextRow =
                payload.new && typeof payload.new === "object"
                  ? (payload.new as { user_id?: unknown })
                  : null;
              const updatedUserId =
                typeof nextRow?.user_id === "string" ? nextRow.user_id : null;
              if (updatedUserId === userId) {
                scheduleRefresh();
              }
              if (updatedUserId && activeQueueUserIdsRef.current.has(updatedUserId)) {
                void loadCustomers(true);
              }
            },
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "project",
              ...(business ? { filter: `id=eq.${business.id}` } : {}),
            },
            scheduleRefresh,
          )
          .on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "services",
              ...(business
                ? { filter: `project_id=eq.${business.id}` }
                : {}),
            },
            business ? refreshQueue : scheduleRefresh,
          );
        if (!business) {
          queueChannel = queueChannel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "saved_businesses",
              filter: `user_id=eq.${userId}`,
            },
            scheduleRefresh,
          );
        }
        if (business) {
          queueChannel = queueChannel.on(
            "postgres_changes",
            {
              event: "*",
              schema: "public",
              table: "business_ledger",
              filter: `project_id=eq.${business.id}`,
            },
            scheduleRefresh,
          );
        }
        channel = queueChannel.subscribe((status) => {
          if (!active) return;
          setLive(status === "SUBSCRIBED");
          if (status === "SUBSCRIBED") {
            setRealtimeError(null);
            if (isBusinessDashboard && business) {
              void Promise.all([
                loadPeople(true),
                loadCustomers(true),
              ]);
            } else {
              scheduleRefresh();
            }
          } else if (
            status === "CHANNEL_ERROR" ||
            status === "TIMED_OUT" ||
            status === "CLOSED"
          ) {
            setRealtimeError("Live queue updates are unavailable right now.");
          }
        });
      } catch (loadError) {
        if (active) {
          setError(
            getErrorMessage(
              loadError,
              isBusinessDashboard
                ? "Unable to load your business dashboard."
                : "Unable to load your customer dashboard.",
            ),
          );
          setLoading(false);
        }
      }
    };

    const onProfileUpdated = (event: Event) => {
      const detail = (
        event as CustomEvent<{ name?: string; photo?: string | null }>
      ).detail;
      if (!active || !detail) return;
      setDashboard((current) =>
        current
          ? {
              ...current,
              profile: {
                name: detail.name?.trim() || current.profile.name,
                photo: detail.photo ?? null,
              },
            }
          : current,
      );
    };

    window.addEventListener("buzaid:profile-updated", onProfileUpdated);
    void start();

    return () => {
      active = false;
      window.removeEventListener("buzaid:profile-updated", onProfileUpdated);
      if (refreshTimeout) clearTimeout(refreshTimeout);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [
    attempt,
    loadCustomers,
    loadPeople,
    loadProject,
    loadServices,
    getProjectError,
    pathname,
    isBusinessDashboard,
    project.error,
    search,
  ]);

  if (loading) {
    return (
      <LoadingState
        variant="section"
        label="Loading your dashboard"
        description={
          isBusinessDashboard
            ? "Syncing your queues and business activity…"
            : "Syncing your queues and nearby businesses…"
        }
        className="min-h-[70vh]"
      />
    );
  }

  if (!signedIn) {
    return (
      <main className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Sign in to view your dashboard
        </h1>
        <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
          {isBusinessDashboard
            ? "Sign in to manage your business queue and daily activity."
            : "Your queues, saved businesses and messages are available after you sign in."}
        </p>
        <Link
          href="/"
          className="mt-5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Go to home
        </Link>
      </main>
    );
  }

  if (error && !dashboard) {
    return (
      <main className="flex min-h-[70vh] flex-col items-center justify-center px-4 text-center">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          We couldn’t load your dashboard
        </h1>
        <p className="mt-2 max-w-lg text-sm text-rose-600 dark:text-rose-400">
          {error}
        </p>
        <button
          type="button"
          onClick={async () => {
            setLoading(true);
            setError(null);
            if (isBusinessDashboard) {
              await loadProject(true);
            }
            setAttempt((value) => value + 1);
          }}
          className="mt-5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Try again
        </button>
      </main>
    );
  }

  if (!dashboard) return null;
  const inboxHref = pathname.startsWith("/user/")
    ? "/user/inbox"
    : "/indox";

  return (
    <>
      <div
        className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 pt-4 text-xs text-slate-500 dark:text-slate-400"
        role="status"
      >
        <span
          className={`h-2 w-2 rounded-full ${
            previewMode
              ? "bg-blue-500"
              : live
                ? "bg-emerald-500"
                : "bg-amber-500"
          }`}
        />
        <span>
          {previewMode
            ? "Sample preview data - not saved to Supabase"
            : error ??
              realtimeError ??
              (live
                ? "Live queue updates connected"
                : "Connecting to live queue updates…")}
        </span>
        <Link
          href={`${pathname}?${previewMode ? "live=1" : "preview=1"}`}
          className="font-semibold text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
        >
          {previewMode ? "Switch to live data" : "View sample data"}
        </Link>
      </div>
      <CustomerDashboard
        {...dashboard}
        inboxHref={inboxHref}
        businessServices={
          isBusinessDashboard
            ? services.data.map((service): QueueServiceOption => ({
                id: service.id,
                name: service.service_name,
              }))
            : []
        }
        queueCustomers={previewMode ? dashboard.queueCustomers : queueCustomers}
        queueCustomersLoading={previewMode ? false : queueCustomersLoading}
        queueCustomersError={previewMode ? null : queueCustomersError}
      />
    </>
  );
}
