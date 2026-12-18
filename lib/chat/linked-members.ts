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
  const cached = membersCache.get(userId);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.cachedAt < cacheTtlMs
  ) {
    return cached.members;
  }

  const inFlight = inFlightRequests.get(userId);
  if (inFlight) return inFlight;

  const request = loadLinkedMembers(supabase, userId).then((members) => {
    membersCache.set(userId, { members, cachedAt: Date.now() });
    return members;
  });
  inFlightRequests.set(userId, request);

  try {
    return await request;
  } finally {
    if (inFlightRequests.get(userId) === request) {
      inFlightRequests.delete(userId);
    }
  }
}

export async function prefetchLinkedMembers(supabase: Client): Promise<void> {
  const { data: sessionData, error: sessionError } =
    await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) return;

  const { data: authData, error: authError } = await supabase.auth.getUser();
  if (authError) throw authError;
  if (authData.user) {
    await getLinkedMembers(supabase, authData.user.id);
  }
}
