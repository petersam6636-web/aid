import { NextResponse } from "next/server";
import { getCloudinaryClient } from "@/lib/cloudinary/server";
import { createClient } from "@/lib/supabase/server";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return jsonError("Sign in to view this image.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("A valid image request is required.", 400);
  }
  if (!isRecord(body) || typeof body.publicId !== "string") {
    return jsonError("The private image could not be identified.", 400);
  }

  const publicId = body.publicId;
  if (
    !publicId.startsWith("buzaid/") ||
    !publicId.includes("/ghana-card/")
  ) {
    return jsonError("The private image could not be identified.", 400);
  }

  const { data: debt, error: debtError } = await supabase
    .from("business_debts")
    .select("id")
    .eq("ghana_card_image", publicId)
    .maybeSingle();
  if (debtError) {
    console.error("Could not verify access to a private debt image:", debtError);
    return jsonError("The private image could not be verified.", 500);
  }
  if (!debt) return jsonError("You do not have access to this image.", 404);

  try {
    const cloudinary = getCloudinaryClient();
    const signedUrl = cloudinary.utils.private_download_url(publicId, "jpg", {
      resource_type: "image",
      type: "private",
      expires_at: Math.floor(Date.now() / 1000) + 60,
      attachment: false,
    });
    return NextResponse.json({ url: signedUrl });
  } catch (signError) {
    console.error("Could not create a private Cloudinary URL:", signError);
    return jsonError("The private image could not be opened.", 502);
  }
}
