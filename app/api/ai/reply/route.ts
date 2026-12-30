import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/supabase/fallback";
import { verifyAuthenticatedBusinessOwner } from "@/lib/ai/gemini-server";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Fetches verified conversation history for the Quick Reply drawer
 * without marking any message as read.
 */
export async function GET(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { error: "Supabase is not configured on this server." },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const conversationId = url.searchParams.get("conversationId")?.trim() ?? "";
  if (!conversationId || conversationId === "announcement") {
    return NextResponse.json(
      { error: "A valid conversationId is required." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const auth = await verifyAuthenticatedBusinessOwner(supabase);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { userId, project } = auth;

  const { data: members, error: membersError } = await supabase
    .from("conversation_members")
    .select("user_id")
    .eq("conversation_id", conversationId)
    .eq("project_id", project.id);

  if (membersError) {
    return NextResponse.json(
      { error: "Could not verify conversation access." },
      { status: 500 },
    );
  }
  if (!(members ?? []).some((row) => row.user_id === userId)) {
    return NextResponse.json(
      { error: "You do not have access to this conversation." },
      { status: 403 },
    );
  }

  const customerId =
    (members ?? []).find((row) => row.user_id !== userId)?.user_id ?? null;

  const [messagesResult, customerResult] = await Promise.all([
    supabase
      .from("messages")
      .select("id,conversation_id,sender_id,content,is_read,attachments,created_at")
      .eq("conversation_id", conversationId)
      .eq("user_deleted", false)
      .order("created_at", { ascending: false })
      .limit(20),
    customerId
      ? supabase
          .from("roles")
          .select("user_id,user_name,photo")
          .eq("user_id", customerId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (messagesResult.error) {
    return NextResponse.json(
      { error: "Could not load conversation history." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    conversationId,
    ownerUserId: userId,
    customerId,
    customerName: customerResult.data?.user_name?.trim() || "Customer",
    customerPhoto: customerResult.data?.photo ?? null,
    messages: [...(messagesResult.data ?? [])].reverse(),
  });
}

/**
 * Sends a manager-approved reply through Supabase with RLS enforced.
 * Never invoked automatically by AI.
 */
export async function POST(request: Request) {
  if (!hasSupabaseConfig()) {
    return NextResponse.json(
      { error: "Supabase is not configured on this server." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "A valid JSON request body is required." },
      { status: 400 },
    );
  }
  if (!isRecord(body)) {
    return NextResponse.json(
      { error: "Invalid reply payload." },
      { status: 400 },
    );
  }

  const conversationId =
    typeof body.conversationId === "string" ? body.conversationId.trim() : "";
  const content = typeof body.content === "string" ? body.content.trim() : "";

  if (!conversationId || conversationId === "announcement") {
    return NextResponse.json(
      { error: "A valid conversationId is required." },
      { status: 400 },
    );
  }
  if (!content) {
    return NextResponse.json(
      { error: "Please enter a reply message before sending." },
      { status: 400 },
    );
  }
  if (content.length > 4000) {
    return NextResponse.json(
      { error: "Replies must be 4,000 characters or fewer." },
      { status: 400 },
    );
  }

  const supabase = await createClient();
  const auth = await verifyAuthenticatedBusinessOwner(supabase);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { userId, project } = auth;

  const { data: members, error: membersError } = await supabase
    .from("conversation_members")
    .select("user_id")
    .eq("conversation_id", conversationId)
    .eq("project_id", project.id);

  if (membersError) {
    return NextResponse.json(
      { error: "Could not verify conversation access." },
      { status: 500 },
    );
  }
  if (!(members ?? []).some((row) => row.user_id === userId)) {
    return NextResponse.json(
      { error: "You do not have access to this conversation." },
      { status: 403 },
    );
  }

  const recipientId =
    (members ?? []).find((row) => row.user_id !== userId)?.user_id ?? null;

  const { data: inserted, error: insertError } = await supabase
    .from("messages")
    .insert({
      conversation_id: conversationId,
      sender_id: userId,
      content,
      attachments: [],
      is_read: false,
      user_deleted: false,
      link_deleted: false,
    })
    .select("id,conversation_id,sender_id,content,is_read,attachments,created_at")
    .single();

  if (insertError || !inserted) {
    console.error("Could not send AI-assisted reply:", insertError);
    return NextResponse.json(
      { error: "Your reply could not be saved right now. Please try again." },
      { status: 500 },
    );
  }

  return NextResponse.json({
    success: true,
    message: inserted,
    recipientId,
  });
}
