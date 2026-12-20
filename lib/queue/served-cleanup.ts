import { createClient } from "@/lib/supabase/client";

export type RemoveMutualLinksParams = {
  project_id: string;
  link_user_id: string;
};

export type RemoveMutualLinksResult = {
  success: boolean;
  deleted_count: number;
  error: string | null;
};

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return fallback;
}

export async function removeMutualLinks({
  project_id,
  link_user_id,
}: RemoveMutualLinksParams): Promise<RemoveMutualLinksResult> {
  try {
    const supabase = createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      throw new Error("Please sign in first.");
    }
    const { data, error } = await supabase.rpc("remove_mutual_links", {
      p_project_id: project_id,
      p_link_user_id: link_user_id,
    });
    if (error) throw error;

    return {
      success: true,
      deleted_count: data ?? 0,
      error: null,
    };
  } catch (error) {
    return {
      success: false,
      deleted_count: 0,
      error: getErrorMessage(error, "Failed to remove mutual links"),
    };
  }
}

export async function releaseServedQueueCode({
  queue_id,
  project_id,
  queue_code,
}: {
  queue_id: string;
  project_id: string;
  queue_code: string;
}): Promise<RemoveMutualLinksResult> {
  try {
    const supabase = createClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (authError || !authData.user) {
      throw new Error("Please sign in first.");
    }

    const { data: queue, error: queueError } = await supabase
      .from("service_queues")
      .select("id,user_id,project_id,queue_code,served")
      .eq("id", queue_id)
      .maybeSingle();
    if (queueError) throw queueError;
    if (
      !queue ||
      !queue.served ||
      queue.project_id !== project_id ||
      queue.queue_code !== queue_code
    ) {
      throw new Error("The served queue entry could not be verified.");
    }

    if (queue.user_id !== authData.user.id) {
      const { data: project, error: projectError } = await supabase
        .from("project")
        .select("user_id")
        .eq("id", project_id)
        .maybeSingle();
      if (projectError) throw projectError;
      if (project?.user_id !== authData.user.id) {
        throw new Error("You cannot release this project's queue code.");
      }
    }

    const { count, error: deleteError } = await supabase
      .from("queue_code")
      .delete({ count: "exact" })
      .eq("project_id", project_id)
      .eq("queue_code", queue_code);
    if (deleteError) throw deleteError;

    return {
      success: true,
      deleted_count: count ?? 0,
      error: null,
    };
  } catch (error) {
    return {
      success: false,
      deleted_count: 0,
      error: getErrorMessage(error, "Failed to release the served queue code"),
    };
  }
}

export async function cleanupServedQueue({
  queue_id,
  project_id,
  queue_code,
  user_id,
}: {
  queue_id: string;
  project_id: string;
  queue_code: string;
  user_id?: string | null;
}): Promise<void> {
  const [linkResult, codeResult] = await Promise.all([
    user_id
      ? removeMutualLinks({
          project_id,
          link_user_id: user_id,
        })
      : Promise.resolve({
          success: true,
          deleted_count: 0,
          error: null,
        }),
    releaseServedQueueCode({
      queue_id,
      project_id,
      queue_code,
    }),
  ]);

  if (linkResult.success) {
    window.dispatchEvent(new Event("buzaid:linked-members-updated"));
  } else {
    console.error(
      "Could not remove the served customer's business link:",
      linkResult.error,
    );
  }

  if (codeResult.success) {
    window.dispatchEvent(
      new CustomEvent("buzaid:queue-code-reservations-updated", {
        detail: { projectId: project_id, queueCode: queue_code },
      }),
    );
  } else {
    console.error("Could not release the served queue code:", codeResult.error);
  }
}
