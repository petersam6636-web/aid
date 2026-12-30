import "server-only";

import type { AuthorizedBusinessContext } from "./auth";

export type ServerAiMonitoringState = {
  customerMessageMonitoring: boolean;
  persistedInDatabase: boolean;
};

type MinimalQueryError = {
  code?: string;
  message?: string;
};

function isMissingTableError(error: MinimalQueryError | null | undefined): boolean {
  if (!error) return false;
  const code = (error.code ?? "").toUpperCase();
  const msg = (error.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    msg.includes("does not exist") ||
    msg.includes("schema cache")
  );
}

/**
 * Reads customer_message_monitoring from public.ai_settings when deployed.
 * Always fails closed (false) if the setting has not been explicitly enabled.
 */
export async function getServerCustomerMessageMonitoring(
  ctx: AuthorizedBusinessContext,
): Promise<ServerAiMonitoringState> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = ctx.supabase as any;
    const { data, error } = await client
      .from("ai_settings")
      .select("customer_message_monitoring")
      .eq("user_id", ctx.user.id)
      .eq("project_id", ctx.project.id)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        return { customerMessageMonitoring: false, persistedInDatabase: false };
      }
      console.error("[BuzaidAI] Failed to read ai_settings:", error);
      return { customerMessageMonitoring: false, persistedInDatabase: false };
    }

    return {
      customerMessageMonitoring: data?.customer_message_monitoring === true,
      persistedInDatabase: true,
    };
  } catch {
    return { customerMessageMonitoring: false, persistedInDatabase: false };
  }
}

export async function setServerCustomerMessageMonitoring(
  ctx: AuthorizedBusinessContext,
  enabled: boolean,
): Promise<ServerAiMonitoringState> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const client = ctx.supabase as any;
    const { error } = await client.from("ai_settings").upsert(
      {
        user_id: ctx.user.id,
        project_id: ctx.project.id,
        customer_message_monitoring: enabled,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,project_id" },
    );

    if (error) {
      if (isMissingTableError(error)) {
        return { customerMessageMonitoring: enabled, persistedInDatabase: false };
      }
      console.error("[BuzaidAI] Failed to save ai_settings:", error);
      return { customerMessageMonitoring: enabled, persistedInDatabase: false };
    }

    return { customerMessageMonitoring: enabled, persistedInDatabase: true };
  } catch {
    return { customerMessageMonitoring: enabled, persistedInDatabase: false };
  }
}
