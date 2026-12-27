import { NextResponse } from "next/server";
import type { UploadApiResponse } from "cloudinary";
import { getCloudinaryClient } from "@/lib/cloudinary/server";
import { createClient } from "@/lib/supabase/server";

const imagePurposes = new Set([
  "business-logo",
  "profile-photo",
  "service-image",
  "debt-image",
  "ghana-card",
  "profile-photo",
]);
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
const maxImageSize = 5 * 1024 * 1024;
const maxChatImageSize = 15 * 1024 * 1024;
const resourceTypes = new Set(["image", "video", "raw"]);

type CloudinaryAsset = {
  publicId: string;
  resourceType: "image" | "video" | "raw";
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

async function getAuthenticatedUser() {
  const supabase = await createClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  return { user, error };
}

export async function POST(request: Request) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) return jsonError("Sign in to upload images.", 401);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonError("A valid image upload is required.", 400);
  }

  const file = formData.get("file");
  const purpose = formData.get("purpose");
  if (!(file instanceof File) || typeof purpose !== "string") {
    return jsonError("Choose a file and upload purpose.", 400);
  }

  const isChatImage = purpose === "chat-attachment";
  const isImage = imagePurposes.has(purpose);
  if (!isImage && !isChatImage) {
    return jsonError("This upload purpose is not supported.", 400);
  }
  if (
    (isImage && !allowedImageTypes.has(file.type)) ||
    (isChatImage && !file.type.startsWith("image/"))
  ) {
    return jsonError(
      isChatImage
        ? "Choose a supported image file."
        : "Choose a JPG, PNG or WebP image.",
      400,
    );
  }
  const maxFileSize = isChatImage ? maxChatImageSize : maxImageSize;
  if (file.size === 0 || file.size > maxFileSize) {
    return jsonError(
      `Images must be ${isChatImage ? 15 : 5} MB or smaller.`,
      400,
    );
  }

  try {
    const cloudinary = getCloudinaryClient();
    const publicId = `buzaid/${user.id}/${purpose}/${crypto.randomUUID()}`;
    const result = await new Promise<UploadApiResponse>((resolve, reject) => {
      const upload = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: "image",
          type: purpose === "ghana-card" ? "private" : "upload",
          overwrite: false,
          use_filename: false,
        },
        (uploadError, response) => {
          if (uploadError) {
            reject(uploadError);
          } else if (!response) {
            reject(new Error("Cloudinary returned no upload result."));
          } else {
            resolve(response);
          }
        },
      );
      void file.arrayBuffer().then((buffer) => upload.end(Buffer.from(buffer)), reject);
    });

    if (!resourceTypes.has(result.resource_type)) {
      throw new Error("Cloudinary returned an unsupported asset type.");
    }

    return NextResponse.json({
      publicId: result.public_id,
      resourceType: result.resource_type,
      secureUrl:
        purpose === "ghana-card"
          ? null
          : cloudinary.url(result.public_id, {
              secure: true,
              resource_type: "image",
              version: result.version,
              fetch_format: "auto",
              quality: "auto",
            }),
    });
  } catch (uploadError) {
    console.error("Cloudinary image upload failed:", uploadError);
    return jsonError("The file could not be uploaded. Please try again.", 502);
  }
}

export async function DELETE(request: Request) {
  const { user, error: authError } = await getAuthenticatedUser();
  if (authError || !user) return jsonError("Sign in to manage images.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("A valid image deletion request is required.", 400);
  }
  if (!isRecord(body) || !Array.isArray(body.assets) || body.assets.length === 0) {
    return jsonError("Select at least one uploaded image to remove.", 400);
  }
  if (body.assets.length > 10) {
    return jsonError("Remove no more than 10 images at a time.", 400);
  }

  const assets: CloudinaryAsset[] = [];
  for (const asset of body.assets) {
    if (
      !isRecord(asset) ||
      typeof asset.publicId !== "string" ||
      !asset.publicId.startsWith(`buzaid/${user.id}/`) ||
      typeof asset.resourceType !== "string" ||
      !resourceTypes.has(asset.resourceType)
    ) {
      return jsonError("An uploaded image could not be verified.", 400);
    }
    assets.push({
      publicId: asset.publicId,
      resourceType: asset.resourceType as CloudinaryAsset["resourceType"],
    });
  }

  try {
    const cloudinary = getCloudinaryClient();
    const results = await Promise.all(
      assets.map((asset) =>
        cloudinary.uploader.destroy(asset.publicId, {
          resource_type: asset.resourceType,
          type: asset.publicId.includes("/ghana-card/") ? "private" : "upload",
          invalidate: true,
        }),
      ),
    );
    if (results.some((result) => result.result !== "ok")) {
      throw new Error("Cloudinary could not remove every image.");
    }
    return NextResponse.json({ success: true });
  } catch (deleteError) {
    console.error("Cloudinary image deletion failed:", deleteError);
    return jsonError("One or more uploaded images could not be removed.", 502);
  }
}
