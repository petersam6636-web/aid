import type { createClient } from "@/lib/supabase/client";
import type { Project, Service, ServiceQueue } from "@/types";

type SupabaseClient = ReturnType<typeof createClient>;

type QueueRow = Pick<
  ServiceQueue,
  | "id"
  | "name"
  | "project_id"
  | "service_id"
  | "queue_code"
  | "created_at"
  | "served"
  | "served_at"
  | "cancelled"
  | "cancelled_at"
  | "called_at"
> & {
  phone_number?: string | null;
};

type ActiveProjectQueueRow = {
  id: string;
  project_id: string;
  created_at: string;
  served: boolean | null;
  cancelled: boolean | null;
};

type QueueProject = Pick<Project, "id" | "business_name" | "business_logo">;
type QueueService = Pick<Service, "id" | "service_name" | "image_url">;

export type CustomerQueueRecord = QueueRow & {
  project: QueueProject | null;
  service: QueueService | null;
  waitingCount: number;
  position: number | null;
};

export function computeQueuePositionsById(
  rows: ActiveProjectQueueRow[],
): Map<string, number> {
  const byProject = new Map<string, ActiveProjectQueueRow[]>();

  for (const row of rows) {
    if (row.served === true || row.cancelled === true) continue;
    const list = byProject.get(row.project_id) ?? [];
    list.push(row);
    byProject.set(row.project_id, list);
  }

  const positions = new Map<string, number>();
  for (const projectRows of byProject.values()) {
    projectRows.sort((left, right) => {
      const diff =
        new Date(left.created_at).getTime() -
        new Date(right.created_at).getTime();
      if (diff !== 0) return diff;
      return left.id.localeCompare(right.id);
    });

    projectRows.forEach((row, index) => {
      positions.set(row.id, index + 1);
    });
  }

  return positions;
}

export async function fetchCustomerQueueRecords(
  supabase: SupabaseClient,
  userId: string,
): Promise<CustomerQueueRecord[]> {
  const { data: queueRows, error: queueError } = await supabase
    .from("service_queues")
    .select(
      "id,name,phone_number,project_id,service_id,queue_code,created_at,served,served_at,cancelled,cancelled_at,called_at",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (queueError) throw queueError;
  if (!queueRows?.length) return [];

  const projectIds = [...new Set(queueRows.map((queue) => queue.project_id))];
  const serviceIds = [...new Set(queueRows.map((queue) => queue.service_id))];
  const activeProjectIds = [
    ...new Set(
      queueRows
        .filter((queue) => queue.served !== true && queue.cancelled !== true)
        .map((queue) => queue.project_id),
    ),
  ];

  const [projectResult, serviceResult, activeProjectQueuesResult] =
    await Promise.all([
      supabase
        .from("project")
        .select("id,business_name,business_logo")
        .in("id", projectIds),
      supabase
        .from("services")
        .select("id,service_name,image_url")
        .in("id", serviceIds),
      activeProjectIds.length
        ? supabase
            .from("service_queues")
            .select("id,project_id,created_at,served,cancelled")
            .in("project_id", activeProjectIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

  if (projectResult.error) throw projectResult.error;
  if (serviceResult.error) throw serviceResult.error;
  if (activeProjectQueuesResult.error) {
    console.warn(
      "Could not load active queue positions for customer records:",
      activeProjectQueuesResult.error,
    );
  }

  const projects = new Map(
    (projectResult.data ?? []).map((project) => [project.id, project]),
  );
  const services = new Map(
    (serviceResult.data ?? []).map((service) => [service.id, service]),
  );
  const positionsById = computeQueuePositionsById(
    (activeProjectQueuesResult.data ?? []) as ActiveProjectQueueRow[],
  );

  const activeServiceIds = [
    ...new Set(
      queueRows
        .filter((queue) => !queue.served && !queue.cancelled)
        .map((queue) => queue.service_id),
    ),
  ];
  const waitingResults = await Promise.all(
    activeServiceIds.map(async (serviceId) => {
      const { count, error } = await supabase
        .from("service_queues")
        .select("id", { count: "exact", head: true })
        .eq("service_id", serviceId)
        .eq("served", false)
        .eq("cancelled", false)
        .is("called_at", null);

      if (error) throw error;
      return [serviceId, count ?? 0] as const;
    }),
  );
  const waitingCounts = new Map(waitingResults);
  const ownWaitingCounts = new Map<string, number>();
  queueRows.forEach((queue) => {
    if (queue.served || queue.cancelled || queue.called_at) return;
    ownWaitingCounts.set(
      queue.service_id,
      (ownWaitingCounts.get(queue.service_id) ?? 0) + 1,
    );
  });

  return queueRows.map((queue) => {
    const isActive = queue.served !== true && queue.cancelled !== true;
    return {
      ...queue,
      project: projects.get(queue.project_id) ?? null,
      service: services.get(queue.service_id) ?? null,
      waitingCount: Math.max(
        0,
        (waitingCounts.get(queue.service_id) ?? 0) -
          (ownWaitingCounts.get(queue.service_id) ?? 0),
      ),
      position: isActive ? (positionsById.get(queue.id) ?? null) : null,
    };
  });
}
