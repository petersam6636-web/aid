import { NextResponse } from "next/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { requireBusinessOwner } from "@/lib/ai/auth";
import { ALLOWED_AI_MODELS } from "@/lib/ai/config";
import { getDefaultGeminiModel, isGeminiConfigured } from "@/lib/ai/gemini-server";

export async function GET() {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  return NextResponse.json({
    configured: isGeminiConfigured(),
    defaultModel: getDefaultGeminiModel(),
    supportedModels: ALLOWED_AI_MODELS,
    businessName: auth.context.project.business_name,
    hasSupabaseConfig: hasSupabaseConfig(),
  });
}
