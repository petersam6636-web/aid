export type CloudinaryResourceType = "image" | "video" | "raw";

export type CloudinaryAsset = {
  publicId: string;
  resourceType: CloudinaryResourceType;
  secureUrl: string | null;
};

export type CloudinaryUploadPurpose =
  | "business-logo"
  | "profile-photo"
  | "service-image"
  | "debt-image"
  | "ghana-card"
  | "chat-attachment"
  | "profile-photo";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function uploadToCloudinary(
  file: File,
  purpose: CloudinaryUploadPurpose,
): Promise<CloudinaryAsset> {
  const formData = new FormData();
  formData.set("file", file);
  formData.set("purpose", purpose);

  const response = await fetch("/api/cloudinary", {
    method: "POST",
    body: formData,
  });
  const result: unknown = await response.json();

  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : "The file could not be uploaded.";
    throw new Error(message);
  }
  if (
    !isRecord(result) ||
    typeof result.publicId !== "string" ||
    !["image", "video", "raw"].includes(String(result.resourceType)) ||
    (result.secureUrl !== null && typeof result.secureUrl !== "string")
  ) {
    throw new Error("Cloudinary returned an invalid upload result.");
  }

  return {
    publicId: result.publicId,
    resourceType: result.resourceType as CloudinaryResourceType,
    secureUrl: result.secureUrl,
  };
}

export async function deleteCloudinaryAssets(
  assets: Pick<CloudinaryAsset, "publicId" | "resourceType">[],
): Promise<void> {
  for (let index = 0; index < assets.length; index += 10) {
    const response = await fetch("/api/cloudinary", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assets: assets.slice(index, index + 10) }),
    });
    const result: unknown = await response.json();
    if (!response.ok) {
      const message =
        isRecord(result) && typeof result.error === "string"
          ? result.error
          : "One or more uploaded images could not be removed.";
      throw new Error(message);
    }
  }
}

export async function getPrivateCloudinaryUrl(publicId: string): Promise<string> {
  const response = await fetch("/api/cloudinary/private-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ publicId }),
  });
  const result: unknown = await response.json();

  if (!response.ok) {
    const message =
      isRecord(result) && typeof result.error === "string"
        ? result.error
        : "The private image could not be opened.";
    throw new Error(message);
  }
  if (!isRecord(result) || typeof result.url !== "string") {
    throw new Error("The private image URL is invalid.");
  }
  return result.url;
}
