import { NextResponse } from "next/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { requireBusinessOwner } from "@/lib/ai/auth";
import { ALLOWED_AI_MODELS } from "@/lib/ai/config";
import { getDefaultGrokModel, hasGrokConfig } from "@/lib/ai/grok-server";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";

export async function GET() {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  const monitoring = await getServerCustomerMessageMonitoring(auth.context);

  return NextResponse.json({
    configured: hasGrokConfig(),
    defaultModel: getDefaultGrokModel(),
    supportedModels: ALLOWED_AI_MODELS,
    businessName: auth.context.project.business_name,
    hasSupabaseConfig: hasSupabaseConfig(),
    customerMessageMonitoring: monitoring.customerMessageMonitoring,
    monitoringPersistedInDatabase: monitoring.persistedInDatabase,
  });
}
