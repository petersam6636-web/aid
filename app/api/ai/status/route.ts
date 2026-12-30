import { NextResponse } from "next/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { requireBusinessOwner } from "@/lib/ai/auth";
import { ALLOWED_AI_MODELS } from "@/lib/ai/config";
import {
  getDefaultGeminiModel,
  hasChatGeminiConfig,
} from "@/lib/ai/gemini-server";
import { initializeGerminiManagerInBackground } from "@/lib/ai/germini-manager";
import { getServerCustomerMessageMonitoring } from "@/lib/ai/settings-server";

export async function GET() {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  // Non-blocking background client warm-up (zero Gemini API test calls, never delays login/home)
  void initializeGerminiManagerInBackground();

  const monitoring = await getServerCustomerMessageMonitoring(auth.context);

  return NextResponse.json({
    configured: hasChatGeminiConfig(),
    defaultModel: getDefaultGeminiModel(),
    supportedModels: ALLOWED_AI_MODELS,
    businessName: auth.context.project.business_name,
    hasSupabaseConfig: hasSupabaseConfig(),
    customerMessageMonitoring: monitoring.customerMessageMonitoring,
    monitoringPersistedInDatabase: monitoring.persistedInDatabase,
  });
}
