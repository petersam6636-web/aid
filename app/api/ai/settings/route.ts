import { NextResponse } from "next/server";
import { requireBusinessOwner } from "@/lib/ai/auth";
import {
  getServerCustomerMessageMonitoring,
  setServerCustomerMessageMonitoring,
} from "@/lib/ai/settings-server";

export async function GET() {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  const state = await getServerCustomerMessageMonitoring(auth.context);
  return NextResponse.json(state);
}

export async function POST(request: Request) {
  const auth = await requireBusinessOwner();
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Please send a valid JSON request." },
      { status: 400 },
    );
  }

  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as Record<string, unknown>).customerMessageMonitoring !== "boolean"
  ) {
    return NextResponse.json(
      { error: "customerMessageMonitoring must be a boolean." },
      { status: 400 },
    );
  }

  const enabled = (body as { customerMessageMonitoring: boolean }).customerMessageMonitoring;
  const state = await setServerCustomerMessageMonitoring(auth.context, enabled);

  return NextResponse.json({
    ok: true,
    ...state,
  });
}
