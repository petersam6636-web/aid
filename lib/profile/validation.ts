export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_PHOTO_ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

export type ProfileFormInput = {
  displayName: string;
  phoneNumber: string;
};

export type NormalizedProfileInput = {
  user_name: string;
  phone_number: string | null;
};

export function getSafeProfileImageUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function normalizePhoneNumber(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  if (!cleaned) return null;
  return cleaned;
}

function validatePhoneFormat(phoneNumber: string): string | null {
  if (phoneNumber.length > 30) {
    return "Phone number must be 30 characters or fewer.";
  }
  if (!/^[+\d()\-\s]+$/.test(phoneNumber)) {
    return "Phone number may only contain digits, spaces, +, -, and parentheses.";
  }
  const digitCount = phoneNumber.replace(/\D/g, "").length;
  if (digitCount < 7) {
    return "Enter a valid phone number with at least 7 digits.";
  }
  return null;
}

export function validateRequiredQueuePhone(
  raw: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const phoneNumber = normalizePhoneNumber(raw);
  if (!phoneNumber) {
    return { ok: false, error: "Enter your phone number to join the queue." };
  }
  const formatError = validatePhoneFormat(phoneNumber);
  if (formatError) {
    return { ok: false, error: formatError };
  }
  return { ok: true, value: phoneNumber };
}

export function validateProfileInput(
  input: ProfileFormInput,
): { ok: true; value: NormalizedProfileInput } | { ok: false; error: string } {
  const displayName = input.displayName.trim();
  if (!displayName) {
    return { ok: false, error: "Enter a display name to save your profile." };
  }
  if (displayName.length > 80) {
    return { ok: false, error: "Display name must be 80 characters or fewer." };
  }

  const phoneNumber = normalizePhoneNumber(input.phoneNumber);
  if (phoneNumber) {
    const formatError = validatePhoneFormat(phoneNumber);
    if (formatError) {
      return { ok: false, error: formatError };
    }
  }

  return {
    ok: true,
    value: {
      user_name: displayName,
      phone_number: phoneNumber,
    },
  };
}

export function validateProfilePhotoFile(
  file: Pick<File, "type" | "size">,
): { ok: true } | { ok: false; error: string } {
  if (!PROFILE_PHOTO_ALLOWED_TYPES.has(file.type)) {
    return { ok: false, error: "Choose a JPG, PNG, or WebP profile image." };
  }
  if (file.size <= 0 || file.size > PROFILE_PHOTO_MAX_BYTES) {
    return { ok: false, error: "Profile image must be 5 MB or smaller." };
  }
  return { ok: true };
}

export function getMetadataText(
  metadata: Record<string, unknown> | null | undefined,
  keys: string[],
): string | null {
  if (!metadata) return null;
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

export function getProfileInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

export function resolveProfileSnapshot({
  roleRow,
  metadata,
}: {
  roleRow: {
    user_name?: string | null;
    phone_number?: string | null;
    photo?: string | null;
  } | null;
  metadata: Record<string, unknown> | null | undefined;
}): {
  displayName: string;
  phoneNumber: string;
  photoUrl: string | null;
} {
  const displayName =
    roleRow?.user_name?.trim() ||
    getMetadataText(metadata, ["full_name", "name", "display_name"]) ||
    "";
  const phoneNumber =
    roleRow?.phone_number?.trim() ||
    getMetadataText(metadata, ["phone_number", "phone"]) ||
    "";
  // Always prefer the saved database profile image over Google/OAuth metadata.
  const dbPhoto = getSafeProfileImageUrl(roleRow?.photo);
  const metadataPhoto = getSafeProfileImageUrl(
    getMetadataText(metadata, [
      "avatar_url",
      "picture",
      "photo_url",
      "profile_image",
      "image_url",
    ]),
  );

  return {
    displayName,
    phoneNumber,
    photoUrl: dbPhoto ?? metadataPhoto,
  };
}
