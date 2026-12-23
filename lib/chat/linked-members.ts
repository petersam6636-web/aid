import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/types";

export type LinkedMember = {
  user_id: string;
  project_id: string;
  business_name: string;
  business_logo: string | null;
  category: string;
  service_name: string | null;
  description: string | null;
  city: string | null;
  town: string | null;
  suburb: string | null;
  country: string | null;
  conversation_id: string | null;
  linked_at: string;
  is_announcement?: boolean;
};

type Client = SupabaseClient<Database>;

const cacheTtlMs = 15_000;
const membersCache = new Map<
  string,
  { members: LinkedMember[]; cachedAt: number }
>();
const inFlightRequests = new Map<string, Promise<LinkedMember[]>>();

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

function getBusinessLogoUrl(
  supabase: Client,
  logo: string | null,
): string | null {
  if (!logo) return null;
  if (/^https?:\/\//i.test(logo)) return logo;
  return supabase.storage.from("attachments").getPublicUrl(logo).data.publicUrl;
}

function readLinkedMember(value: Json, supabase: Client): LinkedMember | null {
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
    business_logo: getBusinessLogoUrl(
      supabase,
      readNullableString(value.business_logo),
    ),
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

async function loadLinkedMembers(
  supabase: Client,
  userId: string,
): Promise<LinkedMember[]> {
  const { data, error } = await supabase.rpc("get_my_linked_members");
  if (error) throw error;
  if (!Array.isArray(data)) {
    throw new Error("The linked-members response was not a list.");
  }

  const members = data.flatMap((value) => {
    const member = readLinkedMember(value, supabase);
    return member ? [member] : [];
  });
  if (members.length === 0) return members;

  const projectIds = [...new Set(members.map((member) => member.project_id))];
  const { data: queueRows, error: queueError } = await supabase
    .from("service_queues")
    .select("project_id,service_id,created_at")
    .eq("user_id", userId)
    .eq("cancelled", false)
    .in("project_id", projectIds)
    .order("created_at", { ascending: false });
  if (queueError) throw queueError;

  const latestServiceByProject = new Map<string, string>();
  for (const queue of queueRows ?? []) {
    if (!latestServiceByProject.has(queue.project_id)) {
      latestServiceByProject.set(queue.project_id, queue.service_id);
    }
  }

  const serviceIds = [...new Set(latestServiceByProject.values())];
  if (serviceIds.length === 0) return members;

  const { data: serviceRows, error: servicesError } = await supabase
    .from("services")
    .select("id,service_name")
    .in("id", serviceIds);
  if (servicesError) throw servicesError;

  const serviceNames = new Map(
    (serviceRows ?? []).map((service) => [service.id, service.service_name]),
  );
  return members.map((member) => {
    const serviceId = latestServiceByProject.get(member.project_id);
    return {
      ...member,
      service_name: serviceId
        ? serviceNames.get(serviceId) ?? null
        : null,
    };
  });
}

export async function getLinkedMembers(
  supabase: Client,
  userId: string,
  forceRefresh = false,
): Promise<LinkedMember[]> {
  const cacheKey = `customer:${userId}`;
  const cached = membersCache.get(cacheKey);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.cachedAt < cacheTtlMs
  ) {
    return cached.members;
  }

  const inFlight = inFlightRequests.get(cacheKey);
  if (inFlight) return inFlight;

  const request = loadLinkedMembers(supabase, userId).then((members) => {
    const withAnnouncements: LinkedMember[] = [
      {
        user_id: "announcement",
        project_id: "announcement",
        business_name: "Announcement",
        business_logo: "/logo.png",
        category: "Buzaid",
        service_name: null,
        description: "Official announcements from Buzaid",
        city: null,
        town: null,
        suburb: null,
        country: null,
        conversation_id: "announcement",
        linked_at: new Date(0).toISOString(),
        is_announcement: true,
      },
      ...members,
    ];
    membersCache.set(cacheKey, { members: withAnnouncements, cachedAt: Date.now() });
    return withAnnouncements;
  });
  inFlightRequests.set(cacheKey, request);

  try {
    return await request;
  } finally {
    if (inFlightRequests.get(cacheKey) === request) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

export async function getProjectMembers(
  supabase: Client,
  ownerUserId: string,
  projectId: string,
  forceRefresh = false,
): Promise<LinkedMember[]> {
  const cacheKey = `project:${projectId}`;
  const cached = membersCache.get(cacheKey);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.cachedAt < cacheTtlMs
  ) {
    return cached.members;
  }

  const inFlight = inFlightRequests.get(cacheKey);
  if (inFlight) return inFlight;

  const request = (async () => {
    const { data: links, error: linksError } = await supabase
      .from("links")
      .select("link_user_id,created_at")
      .eq("user_id", ownerUserId)
      .order("created_at", { ascending: false });
    if (linksError) throw linksError;

    const linkedCustomers = links ?? [];
    if (linkedCustomers.length === 0) return [];

    const customerIds = [
      ...new Set(linkedCustomers.map((link) => link.link_user_id)),
    ];
    const [rolesResult, conversationsResult, queuesResult] = await Promise.all([
      supabase
        .from("roles")
        .select("user_id,user_name,photo")
        .in("user_id", customerIds),
      supabase
        .from("conversation_members")
        .select("user_id,conversation_id")
        .eq("project_id", projectId)
        .in("user_id", customerIds)
        .order("created_at", { ascending: false }),
      supabase
        .from("service_queues")
        .select("user_id,service_id,name,created_at")
        .eq("project_id", projectId)
        .eq("cancelled", false)
        .in("user_id", customerIds)
        .order("created_at", { ascending: false }),
    ]);
    if (rolesResult.error) throw rolesResult.error;
    if (conversationsResult.error) throw conversationsResult.error;
    if (queuesResult.error) throw queuesResult.error;

    const roleByUser = new Map(
      (rolesResult.data ?? []).map((role) => [role.user_id, role]),
    );
    const conversationByUser = new Map<string, string>();
    (conversationsResult.data ?? []).forEach((conversation) => {
      if (!conversationByUser.has(conversation.user_id)) {
        conversationByUser.set(
          conversation.user_id,
          conversation.conversation_id,
        );
      }
    });
    const latestQueueByUser = new Map<
      string,
      { serviceId: string; queueName: string }
    >();
    (queuesResult.data ?? []).forEach((queue) => {
      if (queue.user_id && !latestQueueByUser.has(queue.user_id)) {
        latestQueueByUser.set(queue.user_id, {
          serviceId: queue.service_id,
          queueName: queue.name,
        });
      }
    });
    const serviceIds = [
      ...new Set(
        [...latestQueueByUser.values()].map((queue) => queue.serviceId),
      ),
    ];
    const servicesResult =
      serviceIds.length > 0
        ? await supabase
            .from("services")
            .select("id,service_name")
            .in("id", serviceIds)
        : { data: [], error: null };
    if (servicesResult.error) throw servicesResult.error;

    const serviceNames = new Map(
      (servicesResult.data ?? []).map((service) => [
        service.id,
        service.service_name,
      ]),
    );
    const linkByCustomer = new Map(
      linkedCustomers.map((link) => [link.link_user_id, link]),
    );
    const members: LinkedMember[] = [{
      user_id: "announcement",
      project_id: projectId,
      business_name: "Announcement",
      business_logo: "/logo.png",
      category: "Buzaid",
      service_name: null,
      description: "Official announcements from Buzaid",
      city: null,
      town: null,
      suburb: null,
      country: null,
      conversation_id: null,
      linked_at: new Date(0).toISOString(),
      is_announcement: true,
    }];

    for (const customerId of customerIds) {
      const link = linkByCustomer.get(customerId);
      if (!link) continue;
      const role = roleByUser.get(customerId);
      const latestQueue = latestQueueByUser.get(customerId);
      const profileName = role?.user_name?.trim();
      members.push({
        user_id: customerId,
        project_id: projectId,
        business_name: latestQueue?.queueName?.trim() || profileName || "Customer",
        business_logo: role?.photo ?? null,
        category: "Customer",
        service_name: latestQueue
          ? serviceNames.get(latestQueue.serviceId) ?? null
          : null,
        description: null,
        city: null,
        town: null,
        suburb: null,
        country: null,
        conversation_id: conversationByUser.get(customerId) ?? null,
        linked_at: link.created_at,
      });
    }
    return members;
  })().then((members) => {
    membersCache.set(cacheKey, { members, cachedAt: Date.now() });
    return members;
  });
  inFlightRequests.set(cacheKey, request);

  try {
    return await request;
  } finally {
    if (inFlightRequests.get(cacheKey) === request) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

export async function prefetchInboxMembers(supabase: Client): Promise<void> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) return;

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (!authData.user) return;

  const { data: role, error: roleError } = await supabase
    .from("roles")
    .select("role")
    .eq("user_id", authData.user.id)
    .maybeSingle();
  if (roleError) throw roleError;

  if (role?.role === "user") {
    const { data: project, error: projectError } = await supabase
      .from("project")
      .select("id")
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (project) {
      await getProjectMembers(
        supabase,
        authData.user.id,
        project.id,
      );
    }
    return;
  }

  await getLinkedMembers(supabase, authData.user.id);
}
