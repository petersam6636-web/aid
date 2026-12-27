import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getQueueMessageContext,
  getSafeAdminClient,
  resolveConversationId,
  sendQueueChatMessage,
} from "@/lib/queue/send-queue-message";
import type { Database } from "@/types";

type DbClient = SupabaseClient<Database>;
type TargetPosition = 1 | 3;

const TARGET_POSITIONS: ReadonlySet<number> = new Set<TargetPosition>([1, 3]);
const TOTAL_ALERTS = 3;
const ALERT_INTERVAL_MS = 60_000;
const DEDUPE_WINDOW_MS = 30 * 60_000;

type ActiveAlertJob = {
  queueId: string;
  projectId: string;
  serviceId: string;
  position: TargetPosition;
  timer: ReturnType<typeof setTimeout> | null;
  cancelled: boolean;
};

type GlobalAlertStore = typeof globalThis & {
  __buzaidQueuePositionAlerts?: Map<string, ActiveAlertJob>;
};

function getAlertStore(): Map<string, ActiveAlertJob> {
  const g = globalThis as GlobalAlertStore;
  if (!g.__buzaidQueuePositionAlerts) {
    g.__buzaidQueuePositionAlerts = new Map<string, ActiveAlertJob>();
  }
  return g.__buzaidQueuePositionAlerts;
}

function getJobKey(queueId: string, position: TargetPosition): string {
  return `${queueId}:pos:${position}`;
}

export function cancelPositionAlertTimers(queueId: string): void {
  const store = getAlertStore();
  for (const [key, job] of store.entries()) {
    if (job.queueId === queueId) {
      job.cancelled = true;
      if (job.timer) {
        clearTimeout(job.timer);
        job.timer = null;
      }
      store.delete(key);
    }
  }
}

function reconcileServiceTimers({
  projectId,
  serviceId,
  activePositionByQueueId,
}: {
  projectId: string;
  serviceId: string;
  activePositionByQueueId: Map<string, number>;
}): void {
  const store = getAlertStore();
  for (const [key, job] of store.entries()) {
    if (job.projectId !== projectId || job.serviceId !== serviceId) continue;
    const currentPosition = activePositionByQueueId.get(job.queueId);
    if (currentPosition !== job.position) {
      job.cancelled = true;
      if (job.timer) {
        clearTimeout(job.timer);
        job.timer = null;
      }
      store.delete(key);
    }
  }
}

type ActiveQueueEntry = {
  id: string;
  user_id: string | null;
  name: string;
  project_id: string;
  service_id: string;
  queue_code: string;
  userMode: string;
  created_at: string;
};

async function fetchOrderedActiveQueues(
  db: DbClient,
  projectId: string,
  serviceId: string,
): Promise<ActiveQueueEntry[]> {
  const { data, error } = await db
    .from("service_queues")
    .select("id,user_id,name,project_id,service_id,queue_code,userMode,created_at")
    .eq("project_id", projectId)
    .eq("service_id", serviceId)
    .eq("served", false)
    .eq("cancelled", false)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw error;
  return (data ?? []) as ActiveQueueEntry[];
}

function buildAlertContent({
  position,
  attempt,
  businessName,
  serviceName,
  queueCode,
}: {
  position: TargetPosition;
  attempt: number;
  businessName: string;
  serviceName: string;
  queueCode: string;
}): { title: string; content: string; positionMarker: string; attemptMarker: string } {
  const attemptMarker = `(Alert ${attempt}/${TOTAL_ALERTS})`;

  if (position === 1) {
    const positionMarker = "1st position";
    const prefix =
      attempt === 1
        ? "It's your turn!"
        : attempt === 2
          ? "Reminder: It's your turn!"
          : "Final reminder: It's your turn!";
    const statusLine =
      attempt === 1
        ? `You are now in ${positionMarker} for ${serviceName} at ${businessName}`
        : `You are still in ${positionMarker} for ${serviceName} at ${businessName}`;
    return {
      title: `${businessName} · Your turn!`,
      content: `${prefix} ${statusLine} (code: ${queueCode}). Please hurry up and come now. ${attemptMarker}`,
      positionMarker,
      attemptMarker,
    };
  }

  const positionMarker = "3rd position";
  const prefix =
    attempt === 1
      ? ""
      : attempt === 2
        ? "Reminder: "
        : "Final reminder: ";
  const statusLine =
    attempt === 1
      ? `You are currently in ${positionMarker} for ${serviceName} at ${businessName}`
      : `You are still in ${positionMarker} for ${serviceName} at ${businessName}`;
  return {
    title: `${businessName} · 3rd in queue`,
    content: `${prefix}${statusLine} (code: ${queueCode}). Please get ready to go. ${attemptMarker}`,
    positionMarker,
    attemptMarker,
  };
}

async function hasAlertAlreadyBeenSent({
  db,
  conversationId,
  senderId,
  queueCode,
  positionMarker,
  attemptMarker,
}: {
  db: DbClient;
  conversationId: string;
  senderId: string;
  queueCode: string;
  positionMarker: string;
  attemptMarker: string;
}): Promise<boolean> {
  const sinceIso = new Date(Date.now() - DEDUPE_WINDOW_MS).toISOString();
  const { data, error } = await db
    .from("messages")
    .select("content")
    .eq("conversation_id", conversationId)
    .eq("sender_id", senderId)
    .gte("created_at", sinceIso)
    .limit(50);

  if (error || !data) return false;
  const codeMarker = `(code: ${queueCode})`;
  return data.some((row) => {
    if (typeof row.content !== "string") return false;
    return (
      row.content.includes(codeMarker) &&
      row.content.includes(positionMarker) &&
      row.content.includes(attemptMarker)
    );
  });
}

async function sendSinglePositionAlert({
  db,
  entry,
  position,
  attempt,
  origin,
}: {
  db: DbClient;
  entry: ActiveQueueEntry;
  position: TargetPosition;
  attempt: number;
  origin?: string;
}): Promise<{ sent: boolean; skipped?: boolean }> {
  if (!entry.user_id || entry.userMode !== "phone") {
    return { sent: false, skipped: true };
  }

  const context = await getQueueMessageContext(
    db,
    entry.project_id,
    entry.service_id,
  );
  if (!context.ownerId || context.ownerId === entry.user_id) {
    return { sent: false, skipped: true };
  }

  const conversationId = await resolveConversationId({
    db,
    projectId: entry.project_id,
    senderUserId: context.ownerId,
    recipientUserId: entry.user_id,
  });
  if (!conversationId) {
    return { sent: false, skipped: true };
  }

  const { title, content, positionMarker, attemptMarker } = buildAlertContent({
    position,
    attempt,
    businessName: context.businessName,
    serviceName: context.serviceName,
    queueCode: entry.queue_code,
  });

  const alreadySent = await hasAlertAlreadyBeenSent({
    db,
    conversationId,
    senderId: context.ownerId,
    queueCode: entry.queue_code,
    positionMarker,
    attemptMarker,
  });
  if (alreadySent) {
    return { sent: false, skipped: true };
  }

  const result = await sendQueueChatMessage({
    db,
    senderId: context.ownerId,
    recipientId: entry.user_id,
    projectId: entry.project_id,
    content,
    pushTitle: title,
    origin,
  });

  return { sent: result.sent };
}

function scheduleNextAlert({
  job,
  attempt,
  fallbackDb,
  origin,
}: {
  job: ActiveAlertJob;
  attempt: number;
  fallbackDb?: DbClient | null;
  origin?: string;
}): void {
  if (job.cancelled || attempt > TOTAL_ALERTS) {
    getAlertStore().delete(getJobKey(job.queueId, job.position));
    return;
  }

  const timer = setTimeout(() => {
    void (async () => {
      if (job.cancelled) {
        getAlertStore().delete(getJobKey(job.queueId, job.position));
        return;
      }

      try {
        const db = getSafeAdminClient() ?? fallbackDb;
        if (!db) {
          getAlertStore().delete(getJobKey(job.queueId, job.position));
          return;
        }

        const activeEntries = await fetchOrderedActiveQueues(
          db,
          job.projectId,
          job.serviceId,
        );
        const currentIndex = activeEntries.findIndex(
          (row) => row.id === job.queueId,
        );
        const currentPosition = currentIndex >= 0 ? currentIndex + 1 : -1;

        if (currentPosition !== job.position) {
          // Customer was served, cancelled, or moved to a different position (e.g., 3rd -> 2nd or 1st)
          job.cancelled = true;
          getAlertStore().delete(getJobKey(job.queueId, job.position));
          return;
        }

        const currentEntry = activeEntries[currentIndex];
        await sendSinglePositionAlert({
          db,
          entry: currentEntry,
          position: job.position,
          attempt,
          origin,
        });

        if (attempt < TOTAL_ALERTS && !job.cancelled) {
          scheduleNextAlert({
            job,
            attempt: attempt + 1,
            fallbackDb,
            origin,
          });
        } else {
          getAlertStore().delete(getJobKey(job.queueId, job.position));
        }
      } catch (error) {
        console.error(
          `Could not send queue position reminder (${attempt}/${TOTAL_ALERTS}) for queue ${job.queueId}:`,
          error,
        );
        if (attempt < TOTAL_ALERTS && !job.cancelled) {
          scheduleNextAlert({
            job,
            attempt: attempt + 1,
            fallbackDb,
            origin,
          });
        } else {
          getAlertStore().delete(getJobKey(job.queueId, job.position));
        }
      }
    })();
  }, ALERT_INTERVAL_MS);

  // Do not keep the Node process alive solely for pending reminders on shutdown
  if (typeof timer === "object" && timer !== null && "unref" in timer) {
    timer.unref();
  }
  job.timer = timer;
}

/**
 * Checks active queue positions for a business service and automatically sends
 * background chat + push notifications ONLY to customers in 3rd or 1st position
 * (2nd position is intentionally excluded). Each alert is sent 3 times with
 * 1-minute intervals, re-verifying the live position before every reminder.
 */
export async function notifyQueuePositionsForService({
  projectId,
  serviceId,
  origin,
  ownerFallbackClient,
}: {
  projectId: string;
  serviceId: string;
  origin?: string;
  ownerFallbackClient?: DbClient | null;
}): Promise<{
  triggered: Array<{ queueId: string; position: TargetPosition; sentFirst: boolean }>;
  skipped?: boolean;
}> {
  const adminClient = getSafeAdminClient();
  const db = adminClient ?? ownerFallbackClient ?? null;
  if (!db) {
    return { triggered: [], skipped: true };
  }

  const activeEntries = await fetchOrderedActiveQueues(db, projectId, serviceId);
  const activePositionByQueueId = new Map<string, number>();
  activeEntries.forEach((entry, index) => {
    activePositionByQueueId.set(entry.id, index + 1);
  });

  // Cancel any outdated reminder sequences for customers who moved, were served, or cancelled
  reconcileServiceTimers({
    projectId,
    serviceId,
    activePositionByQueueId,
  });

  const store = getAlertStore();
  const triggered: Array<{
    queueId: string;
    position: TargetPosition;
    sentFirst: boolean;
  }> = [];

  for (let index = 0; index < activeEntries.length; index += 1) {
    const position = index + 1;
    // Only 1st and 3rd positions trigger alerts — 2nd position is intentionally excluded
    if (!TARGET_POSITIONS.has(position)) continue;
    const targetPosition = position as TargetPosition;
    const entry = activeEntries[index];

    if (!entry.user_id || entry.userMode !== "phone") continue;

    const jobKey = getJobKey(entry.id, targetPosition);
    if (store.has(jobKey)) continue;

    const job: ActiveAlertJob = {
      queueId: entry.id,
      projectId: entry.project_id,
      serviceId: entry.service_id,
      position: targetPosition,
      timer: null,
      cancelled: false,
    };
    store.set(jobKey, job);

    let sentFirst = false;
    try {
      const firstResult = await sendSinglePositionAlert({
        db,
        entry,
        position: targetPosition,
        attempt: 1,
        origin,
      });
      sentFirst = firstResult.sent;

      if (!job.cancelled) {
        scheduleNextAlert({
          job,
          attempt: 2,
          fallbackDb: ownerFallbackClient ?? null,
          origin,
        });
      }
    } catch (error) {
      console.error(
        `Could not start queue position alert for queue ${entry.id} at position ${targetPosition}:`,
        error,
      );
      store.delete(jobKey);
    }

    triggered.push({
      queueId: entry.id,
      position: targetPosition,
      sentFirst,
    });
  }

  return { triggered };
}
