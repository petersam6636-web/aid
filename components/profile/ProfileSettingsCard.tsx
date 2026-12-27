"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Camera,
  Check,
  LoaderCircle,
  Minus,
  Pencil,
  Phone,
  Plus,
  RotateCcw,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { deleteCloudinaryAssets, uploadToCloudinary } from "@/lib/cloudinary/client";
import type { RolesRow, UserRole } from "@/types";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_SOURCE_FILE_SIZE = 12 * 1024 * 1024;
const EXPORT_SIZE = 512;
const STAGE_SIZE = 280;
const MIN_ZOOM = 1;
const MAX_ZOOM = 3;
const MAX_NAME_LENGTH = 80;
const MAX_PHONE_LENGTH = 24;
const PHONE_PATTERN = /^\+?[0-9\s\-()]{6,24}$/;

type ProfileState = {
  userId: string;
  email: string;
  role: UserRole;
  userName: string;
  phoneNumber: string;
  photo: string | null;
};

type ImageMeta = {
  naturalWidth: number;
  naturalHeight: number;
};

type Offset = {
  x: number;
  y: number;
};

function isSafeImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getMetadataString(
  metadata: Record<string, unknown> | undefined,
  keys: string[],
): string {
  if (!metadata) return "";
  for (const key of keys) {
    const value = metadata[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function getRoleLabel(role: UserRole): string {
  if (role === "admin") return "Admin";
  if (role === "user") return "Business owner";
  return "Customer";
}

function getInitials(name: string, email: string): string {
  const source = name.trim() || email.split("@")[0] || "B";
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function clampOffset(
  offset: Offset,
  meta: ImageMeta | null,
  zoom: number,
  stageSize: number,
): Offset {
  if (!meta || meta.naturalWidth <= 0 || meta.naturalHeight <= 0) {
    return { x: 0, y: 0 };
  }
  const baseScale = Math.max(
    stageSize / meta.naturalWidth,
    stageSize / meta.naturalHeight,
  );
  const scale = baseScale * zoom;
  const maxX = Math.max(0, (meta.naturalWidth * scale - stageSize) / 2);
  const maxY = Math.max(0, (meta.naturalHeight * scale - stageSize) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, offset.x)),
    y: Math.min(maxY, Math.max(-maxY, offset.y)),
  };
}

function extractOwnedCloudinaryPublicId(
  url: string | null,
  userId: string,
): string | null {
  if (!url) return null;
  const prefix = `buzaid/${userId}/profile-photo/`;
  const markerIndex = url.indexOf(prefix);
  if (markerIndex === -1) return null;
  const rawSegment = url.slice(markerIndex).split(/[?#]/)[0];
  if (!rawSegment.startsWith(prefix)) return null;
  return rawSegment.replace(/\.(jpg|jpeg|png|webp)$/i, "");
}

function notifyProfileChanged() {
  window.dispatchEvent(new Event("buzaid:unread-messages-changed"));
}

async function renderCroppedAvatarFile(
  image: HTMLImageElement,
  meta: ImageMeta,
  offset: Offset,
  zoom: number,
  stageSize: number,
): Promise<File> {
  const baseScale = Math.max(
    stageSize / meta.naturalWidth,
    stageSize / meta.naturalHeight,
  );
  const scale = baseScale * zoom;
  const sourceWidth = stageSize / scale;
  const sourceHeight = stageSize / scale;
  const sourceX = (meta.naturalWidth - sourceWidth) / 2 - offset.x / scale;
  const sourceY = (meta.naturalHeight - sourceHeight) / 2 - offset.y / scale;

  const clampedX = Math.min(
    Math.max(0, sourceX),
    Math.max(0, meta.naturalWidth - sourceWidth),
  );
  const clampedY = Math.min(
    Math.max(0, sourceY),
    Math.max(0, meta.naturalHeight - sourceHeight),
  );

  const canvas = document.createElement("canvas");
  canvas.width = EXPORT_SIZE;
  canvas.height = EXPORT_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not prepare the image editor in this browser.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(
    image,
    clampedX,
    clampedY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    EXPORT_SIZE,
    EXPORT_SIZE,
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error("Could not export your cropped photo."));
      },
      "image/jpeg",
      0.9,
    );
  });

  return new File([blob], `profile-${Date.now()}.jpg`, { type: "image/jpeg" });
}

type AvatarCropModalProps = {
  imageUrl: string;
  isUploading: boolean;
  error: string;
  onCancel: () => void;
  onSave: (file: File) => Promise<void>;
};

function AvatarCropModal({
  imageUrl,
  isUploading,
  error,
  onCancel,
  onSave,
}: AvatarCropModalProps) {
  const imageRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);

  const [meta, setMeta] = useState<ImageMeta | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState("");

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isUploading) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isUploading, onCancel]);

  const baseScale = useMemo(() => {
    if (!meta || meta.naturalWidth <= 0 || meta.naturalHeight <= 0) return 1;
    return Math.max(STAGE_SIZE / meta.naturalWidth, STAGE_SIZE / meta.naturalHeight);
  }, [meta]);

  const displayWidth = meta ? meta.naturalWidth * baseScale * zoom : STAGE_SIZE;
  const displayHeight = meta ? meta.naturalHeight * baseScale * zoom : STAGE_SIZE;

  const updateZoom = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextZoomRaw));
      setZoom(nextZoom);
      setOffset((current) => clampOffset(current, meta, nextZoom, STAGE_SIZE));
    },
    [meta],
  );

  const handleImageLoad = () => {
    const el = imageRef.current;
    if (!el) return;
    setMeta({ naturalWidth: el.naturalWidth, naturalHeight: el.naturalHeight });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setLocalError("");
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!meta || isUploading) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: offset.x,
      originY: offset.y,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const nextOffset = clampOffset(
      {
        x: drag.originX + (event.clientX - drag.startX),
        y: drag.originY + (event.clientY - drag.startY),
      },
      meta,
      zoom,
      STAGE_SIZE,
    );
    setOffset(nextOffset);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      if (!meta || isUploading) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      updateZoom(zoom + delta);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [isUploading, meta, updateZoom, zoom]);

  const handleApply = async () => {
    if (!imageRef.current || !meta || isUploading) return;
    setLocalError("");
    try {
      const file = await renderCroppedAvatarFile(
        imageRef.current,
        meta,
        offset,
        zoom,
        STAGE_SIZE,
      );
      await onSave(file);
    } catch (cropError) {
      setLocalError(
        cropError instanceof Error
          ? cropError.message
          : "Could not crop your selected image.",
      );
    }
  };

  const displayError = error || localError;

  return (
    <div
      className="fixed inset-0 z-[340] flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      onClick={() => {
        if (!isUploading) onCancel();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="avatar-crop-title"
        className="w-full max-w-sm overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-[#253247] dark:bg-[#101827]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#253247]">
          <div>
            <h3
              id="avatar-crop-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              Move and scale
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Drag to reposition and use the slider to zoom.
            </p>
          </div>
          <button
            type="button"
            disabled={isUploading}
            onClick={onCancel}
            aria-label="Cancel photo editing"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-[#172A46]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="px-5 py-5">
          {/* Interactive crop stage */}
          <div className="mx-auto flex items-center justify-center">
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              style={{ width: STAGE_SIZE, height: STAGE_SIZE }}
              className={`relative select-none overflow-hidden rounded-2xl bg-[#0B1220] touch-none ${
                isDragging ? "cursor-grabbing" : "cursor-grab"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imageRef}
                src={imageUrl}
                alt="Crop preview"
                draggable={false}
                onLoad={handleImageLoad}
                style={{
                  width: `${displayWidth}px`,
                  height: `${displayHeight}px`,
                  transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                }}
                className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              />

              {/* Circular WhatsApp-style cutout overlay */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    "radial-gradient(circle 132px at center, transparent 99%, rgba(11, 18, 32, 0.72) 100%)",
                }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-1/2 top-1/2 h-[264px] w-[264px] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/90"
              />
            </div>
          </div>

          {/* Zoom controls */}
          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              disabled={isUploading || zoom <= MIN_ZOOM}
              onClick={() => updateZoom(zoom - 0.15)}
              aria-label="Zoom out"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
            >
              <Minus size={15} aria-hidden="true" />
            </button>

            <input
              type="range"
              aria-label="Zoom level"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.01}
              value={zoom}
              disabled={isUploading || !meta}
              onChange={(event) => updateZoom(Number(event.target.value))}
              className="h-1.5 flex-1 cursor-pointer appearance-none rounded-full bg-slate-200 accent-blue-600 dark:bg-[#253247]"
            />

            <button
              type="button"
              disabled={isUploading || zoom >= MAX_ZOOM}
              onClick={() => updateZoom(zoom + 0.15)}
              aria-label="Zoom in"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40 dark:border-[#253247] dark:text-slate-300 dark:hover:bg-[#172A46]"
            >
              <Plus size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{Math.round(zoom * 100)}% zoom</span>
            <button
              type="button"
              disabled={isUploading || (zoom === 1 && offset.x === 0 && offset.y === 0)}
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="inline-flex items-center gap-1 font-medium text-blue-600 transition hover:text-blue-700 disabled:opacity-40 dark:text-blue-400"
            >
              <RotateCcw size={12} aria-hidden="true" />
              Reset
            </button>
          </div>

          {displayError && (
            <p role="alert" className="mt-3 text-center text-xs text-red-600 dark:text-red-300">
              {displayError}
            </p>
          )}

          <div className="mt-5 flex gap-2.5">
            <button
              type="button"
              disabled={isUploading}
              onClick={onCancel}
              className="min-h-11 flex-1 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isUploading || !meta}
              onClick={() => void handleApply()}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 disabled:opacity-60"
            >
              {isUploading ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
                  Saving...
                </>
              ) : (
                <>
                  <Check size={16} aria-hidden="true" />
                  Save photo
                </>
              )}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

type ProfileSettingsCardProps = {
  embedded?: boolean;
};

export default function ProfileSettingsCard({
  embedded = false,
}: ProfileSettingsCardProps) {
  const supabase = useMemo(() => createClient(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [profile, setProfile] = useState<ProfileState | null>(null);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);

  const [userName, setUserName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsFeedback, setDetailsFeedback] = useState("");
  const [detailsError, setDetailsError] = useState("");

  const [cropSourceUrl, setCropSourceUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [removingPhoto, setRemovingPhoto] = useState(false);
  const [photoFeedback, setPhotoFeedback] = useState("");
  const [photoError, setPhotoError] = useState("");

  const revokeCropUrl = useCallback((url: string | null) => {
    if (url && url.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeCropUrl(cropSourceUrl);
    };
  }, [cropSourceUrl, revokeCropUrl]);

  // Lock page scroll and allow Escape to close the centered editor modal
  useEffect(() => {
    if (!editorOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !cropSourceUrl &&
        !uploadingPhoto &&
        !savingDetails
      ) {
        setEditorOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [cropSourceUrl, editorOpen, savingDetails, uploadingPhoto]);

  useEffect(() => {
    let active = true;

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const {
            data: { user },
            error: authError,
          } = await supabase.auth.getUser();
          if (authError) throw authError;
          if (!user) {
            if (active) {
              setLoadError("Sign in to manage your profile settings.");
              setLoading(false);
            }
            return;
          }

          const { data: roleRow, error: roleError } = await supabase
            .from("roles")
            .select("id, user_id, role, user_name, photo, phone_number")
            .eq("user_id", user.id)
            .maybeSingle();

          if (roleError) throw roleError;

          const metadata = user.user_metadata as Record<string, unknown> | undefined;
          const typedRow = roleRow as Pick<
            RolesRow,
            "id" | "user_id" | "role" | "user_name" | "photo" | "phone_number"
          > | null;

          const fallbackName = getMetadataString(metadata, [
            "full_name",
            "name",
            "display_name",
          ]);
          const fallbackAvatar = getMetadataString(metadata, [
            "avatar_url",
            "picture",
            "photo_url",
            "profile_image",
          ]);

          const resolvedName = typedRow?.user_name?.trim() || fallbackName || "";
          const resolvedPhone = typedRow?.phone_number?.trim() || "";
          const resolvedPhoto = isSafeImageUrl(typedRow?.photo ?? fallbackAvatar);
          const resolvedRole: UserRole = typedRow?.role ?? "customer";

          if (!active) return;

          setProfile({
            userId: user.id,
            email: user.email ?? "",
            role: resolvedRole,
            userName: resolvedName,
            phoneNumber: resolvedPhone,
            photo: resolvedPhoto,
          });
          setUserName(resolvedName);
          setPhoneNumber(resolvedPhone);
          setLoadError("");
        } catch (error) {
          if (!active) return;
          setLoadError(
            getFriendlyErrorMessage(
              error,
              "Your profile details could not be loaded.",
            ),
          );
        } finally {
          if (active) setLoading(false);
        }
      })();
    }, 0);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [supabase]);

  const openEditor = () => {
    if (!profile) return;
    setUserName(profile.userName);
    setPhoneNumber(profile.phoneNumber);
    setDetailsFeedback("");
    setDetailsError("");
    setPhotoFeedback("");
    setPhotoError("");
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (uploadingPhoto || savingDetails || removingPhoto || cropSourceUrl) return;
    setEditorOpen(false);
  };

  const handleOpenFilePicker = () => {
    setPhotoError("");
    setPhotoFeedback("");
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setPhotoError("");
    setPhotoFeedback("");

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setPhotoError("Choose a JPG, PNG or WebP photo.");
      return;
    }
    if (file.size === 0 || file.size > MAX_SOURCE_FILE_SIZE) {
      setPhotoError("Choose a photo smaller than 12 MB.");
      return;
    }

    const nextUrl = URL.createObjectURL(file);
    revokeCropUrl(cropSourceUrl);
    setCropSourceUrl(nextUrl);
  };

  const handleCloseCrop = () => {
    if (uploadingPhoto) return;
    revokeCropUrl(cropSourceUrl);
    setCropSourceUrl(null);
    setPhotoError("");
  };

  const handleSaveCroppedPhoto = async (croppedFile: File) => {
    if (!profile) return;
    setUploadingPhoto(true);
    setPhotoError("");
    setPhotoFeedback("");

    const previousPublicId = extractOwnedCloudinaryPublicId(
      profile.photo,
      profile.userId,
    );

    try {
      const uploaded = await uploadToCloudinary(croppedFile, "profile-photo");
      if (!uploaded.secureUrl) {
        throw new Error("The uploaded photo URL could not be generated.");
      }

      const { error: updateError } = await supabase
        .from("roles")
        .update({
          photo: uploaded.secureUrl,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", profile.userId);

      if (updateError) {
        void deleteCloudinaryAssets([
          { publicId: uploaded.publicId, resourceType: uploaded.resourceType },
        ]).catch(() => undefined);
        throw updateError;
      }

      if (previousPublicId && previousPublicId !== uploaded.publicId) {
        void deleteCloudinaryAssets([
          { publicId: previousPublicId, resourceType: "image" },
        ]).catch(() => undefined);
      }

      setFailedPhotoUrl(null);
      setProfile((current) =>
        current ? { ...current, photo: uploaded.secureUrl } : current,
      );
      revokeCropUrl(cropSourceUrl);
      setCropSourceUrl(null);
      setPhotoFeedback("Profile photo updated.");
      notifyProfileChanged();
    } catch (error) {
      setPhotoError(
        getFriendlyErrorMessage(
          error,
          "Could not save your profile photo. Please try again.",
        ),
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!profile || !profile.photo || removingPhoto) return;
    setRemovingPhoto(true);
    setPhotoError("");
    setPhotoFeedback("");

    const previousPublicId = extractOwnedCloudinaryPublicId(
      profile.photo,
      profile.userId,
    );

    try {
      const { error: updateError } = await supabase
        .from("roles")
        .update({
          photo: null,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", profile.userId);

      if (updateError) throw updateError;

      if (previousPublicId) {
        void deleteCloudinaryAssets([
          { publicId: previousPublicId, resourceType: "image" },
        ]).catch(() => undefined);
      }

      setFailedPhotoUrl(null);
      setProfile((current) => (current ? { ...current, photo: null } : current));
      setPhotoFeedback("Profile photo removed.");
      notifyProfileChanged();
    } catch (error) {
      setPhotoError(
        getFriendlyErrorMessage(error, "Could not remove your profile photo."),
      );
    } finally {
      setRemovingPhoto(false);
    }
  };

  const trimmedName = userName.trim();
  const trimmedPhone = phoneNumber.trim();
  const isDirty = Boolean(
    profile &&
      (trimmedName !== profile.userName || trimmedPhone !== profile.phoneNumber),
  );

  const handleSaveDetails = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || savingDetails) return;

    setDetailsError("");
    setDetailsFeedback("");

    if (trimmedName.length > MAX_NAME_LENGTH) {
      setDetailsError(`Display name must be ${MAX_NAME_LENGTH} characters or fewer.`);
      return;
    }
    if (trimmedPhone.length > MAX_PHONE_LENGTH) {
      setDetailsError(`Phone number must be ${MAX_PHONE_LENGTH} characters or fewer.`);
      return;
    }
    if (trimmedPhone && !PHONE_PATTERN.test(trimmedPhone)) {
      setDetailsError("Enter a valid phone number (for example, +233 24 123 4567).");
      return;
    }

    setSavingDetails(true);
    try {
      const { error: updateError } = await supabase
        .from("roles")
        .update({
          user_name: trimmedName || null,
          phone_number: trimmedPhone || null,
          updated_at: new Date().toISOString(),
        })
        .eq("user_id", profile.userId);

      if (updateError) throw updateError;

      setProfile((current) =>
        current
          ? {
              ...current,
              userName: trimmedName,
              phoneNumber: trimmedPhone,
            }
          : current,
      );
      setDetailsFeedback("Profile details saved.");
      notifyProfileChanged();
    } catch (error) {
      setDetailsError(
        getFriendlyErrorMessage(error, "Could not save your profile details."),
      );
    } finally {
      setSavingDetails(false);
    }
  };

  const showAvatarImage = Boolean(
    profile?.photo && failedPhotoUrl !== profile.photo,
  );

  const previewRow = loading ? (
    <div className="flex items-center gap-2.5 py-2 text-sm text-slate-500 dark:text-slate-400">
      <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
      <span>Loading profile…</span>
    </div>
  ) : loadError || !profile ? (
    <p role="alert" className="text-sm text-red-600 dark:text-red-300">
      {loadError || "Profile details are unavailable right now."}
    </p>
  ) : (
    <>
      <div className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
          <button
            type="button"
            onClick={openEditor}
            aria-label="Open profile editor"
            className="group relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-blue-600 text-lg font-bold text-white shadow-sm ring-2 ring-slate-200 transition hover:ring-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-[#111C2E] dark:ring-[#253247] dark:hover:ring-blue-400 sm:h-18 sm:w-18"
          >
            {showAvatarImage && profile.photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={profile.photo}
                alt={profile.userName || "Profile photo"}
                onError={() => setFailedPhotoUrl(profile.photo)}
                className="h-full w-full object-cover"
              />
            ) : (
              <span aria-hidden="true">
                {getInitials(profile.userName, profile.email)}
              </span>
            )}
          </button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white sm:text-base">
                {profile.userName || "Add your name"}
              </p>
              <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                {getRoleLabel(profile.role)}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {profile.phoneNumber || profile.email || "Tap edit to update your profile"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={openEditor}
          className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
        >
          <Pencil size={14} aria-hidden="true" />
          Edit
        </button>
      </div>

      {/* Hidden file picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Full-viewport centered profile editor popup matching CurrentQueueCard view-all dialog */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-md transition-opacity duration-200 sm:p-4"
          onClick={closeEditor}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-profile-dialog-title"
            className="flex max-h-[calc(100dvh-2rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl sm:max-h-[85vh] sm:rounded-3xl dark:border-[#253247] dark:bg-[#101827]"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6 dark:border-[#253247]">
              <div className="min-w-0">
                <h2
                  id="edit-profile-dialog-title"
                  className="text-base font-bold text-slate-900 dark:text-white sm:text-lg"
                >
                  Edit profile
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Update your photo, display name and phone number shown in queues and chats.
                </p>
              </div>
              <button
                type="button"
                disabled={uploadingPhoto || savingDetails || removingPhoto}
                onClick={closeEditor}
                aria-label="Close profile editor"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 disabled:opacity-50 dark:text-slate-300 dark:hover:bg-[#172A46]"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </header>

            <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6 sm:py-6">
              {/* WhatsApp-style circular avatar section */}
              <div className="flex flex-col items-center gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 dark:border-[#253247] dark:bg-[#0B1220] sm:flex-row sm:gap-6">
                <div className="relative shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenFilePicker}
                    aria-label="Choose profile photo"
                    className="group relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-white bg-blue-600 text-2xl font-bold text-white shadow-sm ring-2 ring-slate-200 transition hover:ring-blue-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-[#111C2E] dark:ring-[#253247] dark:hover:ring-blue-400 sm:h-28 sm:w-28"
                  >
                    {showAvatarImage && profile.photo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={profile.photo}
                        alt={profile.userName || "Profile photo"}
                        onError={() => setFailedPhotoUrl(profile.photo)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span aria-hidden="true">
                        {getInitials(profile.userName, profile.email)}
                      </span>
                    )}
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-950/55 text-[11px] font-semibold uppercase tracking-wide text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                      <Camera size={18} aria-hidden="true" />
                      Edit
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenFilePicker}
                    aria-label="Upload new profile photo"
                    className="absolute bottom-0 right-0 flex h-9 w-9 items-center justify-center rounded-full border-2 border-white bg-blue-600 text-white shadow-sm transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:border-[#0B1220]"
                  >
                    <Camera size={16} aria-hidden="true" />
                  </button>
                </div>

                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <h3 className="truncate text-lg font-semibold text-slate-900 dark:text-white">
                      {profile.userName || "Add your name"}
                    </h3>
                    <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                      {getRoleLabel(profile.role)}
                    </span>
                  </div>
                  {profile.email && (
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {profile.email}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      onClick={handleOpenFilePicker}
                      disabled={uploadingPhoto || removingPhoto}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:opacity-60"
                    >
                      <Camera size={14} aria-hidden="true" />
                      {profile.photo ? "Change photo" : "Add photo"}
                    </button>
                    {profile.photo && (
                      <button
                        type="button"
                        onClick={() => void handleRemovePhoto()}
                        disabled={uploadingPhoto || removingPhoto}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:opacity-60 dark:border-[#253247] dark:bg-[#111C2E] dark:text-slate-300 dark:hover:border-red-500/30 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                      >
                        {removingPhoto ? (
                          <LoaderCircle size={14} className="animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 size={14} aria-hidden="true" />
                        )}
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {photoFeedback && (
                <p role="status" className="mt-3 text-sm text-green-700 dark:text-green-400">
                  {photoFeedback}
                </p>
              )}
              {photoError && !cropSourceUrl && (
                <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-300">
                  {photoError}
                </p>
              )}

              {/* Name & phone form */}
              <form
                id="edit-profile-form"
                onSubmit={handleSaveDetails}
                className="mt-5 space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <UserRound
                        size={14}
                        className="text-blue-600 dark:text-blue-400"
                        aria-hidden="true"
                      />
                      Display name
                    </span>
                    <input
                      type="text"
                      value={userName}
                      maxLength={MAX_NAME_LENGTH}
                      onChange={(event) => {
                        setUserName(event.target.value);
                        setDetailsFeedback("");
                        setDetailsError("");
                      }}
                      placeholder="Your name"
                      autoComplete="name"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500"
                    />
                  </label>

                  <label className="block">
                    <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                      <Phone
                        size={14}
                        className="text-blue-600 dark:text-blue-400"
                        aria-hidden="true"
                      />
                      Phone number
                    </span>
                    <input
                      type="tel"
                      value={phoneNumber}
                      maxLength={MAX_PHONE_LENGTH}
                      onChange={(event) => {
                        setPhoneNumber(event.target.value);
                        setDetailsFeedback("");
                        setDetailsError("");
                      }}
                      placeholder="+233 24 123 4567"
                      autoComplete="tel"
                      className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500"
                    />
                  </label>
                </div>

                {detailsFeedback && (
                  <p role="status" className="text-sm text-green-700 dark:text-green-400">
                    {detailsFeedback}
                  </p>
                )}
                {detailsError && (
                  <p role="alert" className="text-sm text-red-600 dark:text-red-300">
                    {detailsError}
                  </p>
                )}
              </form>
            </div>

            <footer className="flex items-center justify-end gap-2.5 border-t border-slate-100 px-5 py-4 sm:px-6 dark:border-[#253247]">
              <button
                type="button"
                disabled={uploadingPhoto || savingDetails || removingPhoto}
                onClick={closeEditor}
                className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-[#253247] dark:text-slate-200 dark:hover:bg-[#172A46]"
              >
                Close
              </button>
              <button
                type="submit"
                form="edit-profile-form"
                disabled={!isDirty || savingDetails}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {savingDetails ? (
                  <>
                    <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
                    Saving...
                  </>
                ) : (
                  <>
                    <Check size={15} aria-hidden="true" />
                    Save profile
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      )}

      {cropSourceUrl && (
        <AvatarCropModal
          imageUrl={cropSourceUrl}
          isUploading={uploadingPhoto}
          error={photoError}
          onCancel={handleCloseCrop}
          onSave={handleSaveCroppedPhoto}
        />
      )}
    </>
  );

  if (embedded) {
    return previewRow;
  }

  return (
    <section
      aria-labelledby="customer-profile-settings-heading"
      className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#253247] dark:bg-[#111C2E] sm:p-5"
    >
      <div className="mb-3">
        <h2
          id="customer-profile-settings-heading"
          className="text-sm font-semibold text-slate-900 dark:text-white"
        >
          Profile &amp; contact
        </h2>
      </div>
      {previewRow}
    </section>
  );
}
