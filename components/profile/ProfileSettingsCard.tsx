"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertCircle,
  Camera,
  Check,
  LoaderCircle,
  Phone,
  Save,
  Trash2,
  UserRound,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { uploadToCloudinary } from "@/lib/cloudinary/client";
import {
  getMetadataText,
  getProfileInitials,
  getSafeProfileImageUrl,
  validateProfileInput,
  validateProfilePhotoFile,
} from "@/lib/profile/validation";

export type ProfileUpdatedDetail = {
  userId: string;
  name: string;
  photo: string | null;
  phoneNumber: string | null;
};

type ProfileSettingsCardProps = {
  embedded?: boolean;
};

const inputClass =
  "h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-white dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:bg-[#0B1220]";

function getErrorMessage(error: unknown, fallback: string) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message.trim()
  ) {
    return error.message;
  }
  return fallback;
}

export default function ProfileSettingsCard({
  embedded = false,
}: ProfileSettingsCardProps) {
  const supabase = useMemo(() => createClient(), []);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState<string>("");
  const [displayName, setDisplayName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [savedSnapshot, setSavedSnapshot] = useState<{
    displayName: string;
    phoneNumber: string;
    photoUrl: string | null;
  }>({
    displayName: "",
    phoneNumber: "",
    photoUrl: null,
  });
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
      }
    };
  }, [previewObjectUrl]);

  useEffect(() => {
    let active = true;

    const loadProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!user) {
          if (active) {
            setError("Sign in to view and update your profile.");
          }
          return;
        }

        const { data: roleRow, error: roleError } = await supabase
          .from("roles")
          .select("id, user_name, photo, phone_number")
          .eq("user_id", user.id)
          .maybeSingle();

        if (roleError) throw roleError;

        const metadata = user.user_metadata as Record<string, unknown>;
        const initialName =
          roleRow?.user_name?.trim() ||
          getMetadataText(metadata, ["full_name", "name", "display_name"]) ||
          "";
        const initialPhone =
          roleRow?.phone_number?.trim() ||
          getMetadataText(metadata, ["phone_number", "phone"]) ||
          "";
        const initialPhoto = getSafeProfileImageUrl(
          roleRow?.photo ??
            getMetadataText(metadata, [
              "avatar_url",
              "picture",
              "photo_url",
              "profile_image",
              "image_url",
            ]),
        );

        if (!active) return;
        setUserId(user.id);
        setEmail(user.email ?? "");
        setDisplayName(initialName);
        setPhoneNumber(initialPhone);
        setPhotoUrl(initialPhoto);
        setSavedSnapshot({
          displayName: initialName,
          phoneNumber: initialPhone,
          photoUrl: initialPhoto,
        });
      } catch (loadError) {
        console.error("Could not load profile details:", loadError);
        if (active) {
          setError(
            getErrorMessage(
              loadError,
              "Your profile details could not be loaded.",
            ),
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadProfile();

    const handleProfileSync = (event: Event) => {
      const detail = (event as CustomEvent<ProfileUpdatedDetail>).detail;
      if (!detail) return;
      setDisplayName(detail.name);
      setPhoneNumber(detail.phoneNumber ?? "");
      setPhotoUrl(getSafeProfileImageUrl(detail.photo));
      setPhotoRemoved(false);
      setSelectedFile(null);
      setPreviewObjectUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setSavedSnapshot({
        displayName: detail.name,
        phoneNumber: detail.phoneNumber ?? "",
        photoUrl: getSafeProfileImageUrl(detail.photo),
      });
    };

    window.addEventListener("buzaid:profile-updated", handleProfileSync);
    return () => {
      active = false;
      window.removeEventListener("buzaid:profile-updated", handleProfileSync);
    };
  }, [supabase]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validation = validateProfilePhotoFile(file);
    if (!validation.ok) {
      setError(validation.error);
      setSuccess(null);
      return;
    }

    setError(null);
    setSuccess(null);
    setPhotoRemoved(false);
    setSelectedFile(file);
    setPreviewObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(file);
    });
  };

  const handleRemovePhoto = () => {
    setError(null);
    setSuccess(null);
    setSelectedFile(null);
    setPreviewObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
    setPhotoUrl(null);
    setPhotoRemoved(true);
  };

  const displayedPhoto = previewObjectUrl ?? (photoRemoved ? null : photoUrl);
  const isDirty =
    Boolean(selectedFile) ||
    (photoRemoved && savedSnapshot.photoUrl !== null) ||
    displayName.trim() !== savedSnapshot.displayName ||
    phoneNumber.trim() !== savedSnapshot.phoneNumber;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || loading || !userId) return;

    setError(null);
    setSuccess(null);

    const validation = validateProfileInput({ displayName, phoneNumber });
    if (!validation.ok) {
      setError(validation.error);
      return;
    }

    setSaving(true);
    try {
      let nextPhotoUrl = photoRemoved ? null : getSafeProfileImageUrl(photoUrl);

      if (selectedFile) {
        const uploaded = await uploadToCloudinary(selectedFile, "profile-photo");
        const safeUploadedUrl = getSafeProfileImageUrl(uploaded.secureUrl);
        if (!safeUploadedUrl) {
          throw new Error("The uploaded profile photo URL could not be verified.");
        }
        nextPhotoUrl = safeUploadedUrl;
      }

      const { data: updatedRow, error: updateError } = await supabase
        .from("roles")
        .update({
          user_name: validation.value.user_name,
          phone_number: validation.value.phone_number,
          photo: nextPhotoUrl,
        })
        .eq("user_id", userId)
        .select("id, user_name, photo, phone_number")
        .maybeSingle();

      if (updateError) throw updateError;
      if (!updatedRow) {
        throw new Error(
          "Your profile could not be saved to the database. Make sure your account role record allows profile updates.",
        );
      }

      // Best-effort sync to auth metadata so OAuth fallbacks stay aligned.
      const { error: metadataError } = await supabase.auth.updateUser({
        data: {
          full_name: validation.value.user_name,
          name: validation.value.user_name,
          display_name: validation.value.user_name,
          phone_number: validation.value.phone_number,
          avatar_url: nextPhotoUrl,
        },
      });
      if (metadataError) {
        console.warn("Saved to database, could not sync auth metadata:", metadataError.message);
      }

      const savedName = updatedRow.user_name?.trim() || validation.value.user_name;
      const savedPhone = updatedRow.phone_number?.trim() ?? null;
      const savedPhoto = getSafeProfileImageUrl(updatedRow.photo);

      setDisplayName(savedName);
      setPhoneNumber(savedPhone ?? "");
      setPhotoUrl(savedPhoto);
      setPhotoRemoved(false);
      setSelectedFile(null);
      setPreviewObjectUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      setSavedSnapshot({
        displayName: savedName,
        phoneNumber: savedPhone ?? "",
        photoUrl: savedPhoto,
      });
      setSuccess("Profile saved.");

      window.dispatchEvent(
        new CustomEvent<ProfileUpdatedDetail>("buzaid:profile-updated", {
          detail: {
            userId,
            name: savedName,
            photo: savedPhoto,
            phoneNumber: savedPhone,
          },
        }),
      );
    } catch (saveError) {
      console.error("Could not save profile:", saveError);
      setError(
        getErrorMessage(
          saveError,
          "Could not save your profile changes. Please try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const formContent = loading ? (
    <div role="status" className="flex items-center gap-3 py-4 text-sm text-slate-500 dark:text-slate-400">
      <LoaderCircle size={17} className="animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
      Loading your profile…
    </div>
  ) : (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-5">
      {/* Avatar picker */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-full border-2 border-slate-200 bg-blue-50 text-blue-700 shadow-sm dark:border-[#253247] dark:bg-blue-500/15 dark:text-blue-300">
          {displayedPhoto ? (
            <Image
              src={displayedPhoto}
              alt={displayName || "Profile photo"}
              width={80}
              height={80}
              unoptimized
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-lg font-bold">
              {getProfileInitials(displayName) || <UserRound size={30} aria-hidden="true" />}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="sr-only"
              aria-label="Choose profile photo"
            />
            <button
              type="button"
              disabled={saving || !userId}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
            >
              <Camera size={14} aria-hidden="true" />
              {displayedPhoto ? "Change photo" : "Upload photo"}
            </button>

            {displayedPhoto && (
              <button
                type="button"
                disabled={saving || !userId}
                onClick={handleRemovePhoto}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10"
              >
                <Trash2 size={14} aria-hidden="true" />
                Remove
              </button>
            )}
          </div>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
            JPG, PNG or WebP up to 5 MB. Saved directly to your account profile.
          </p>
        </div>
      </div>

      {/* Inputs */}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Display name
          </span>
          <input
            type="text"
            autoComplete="name"
            required
            maxLength={80}
            disabled={saving || !userId}
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
              setSuccess(null);
            }}
            placeholder="Your full name"
            className={inputClass}
          />
        </label>

        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
            Phone number
          </span>
          <div className="relative">
            <Phone
              size={15}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="tel"
              autoComplete="tel"
              maxLength={30}
              disabled={saving || !userId}
              value={phoneNumber}
              onChange={(event) => {
                setPhoneNumber(event.target.value);
                setSuccess(null);
              }}
              placeholder="e.g. +233 24 123 4567"
              className={`${inputClass} pl-10`}
            />
          </div>
        </label>
      </div>

      {email && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Signed in as <span className="font-medium text-slate-700 dark:text-slate-200">{email}</span>
        </p>
      )}

      {error && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
        >
          <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      )}

      {success && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          <Check size={16} className="shrink-0" aria-hidden="true" />
          <span>{success}</span>
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="submit"
          disabled={saving || !userId || !isDirty}
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
        >
          {saving ? (
            <LoaderCircle size={15} className="animate-spin" aria-hidden="true" />
          ) : (
            <Save size={15} aria-hidden="true" />
          )}
          {saving ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );

  if (embedded) {
    return formContent;
  }

  return (
    <section
      aria-labelledby="profile-details-heading"
      className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-colors duration-200 dark:border-[#253247] dark:bg-[#111C2E] sm:p-6"
    >
      <div className="mb-5 flex items-start gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400">
          <UserRound size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2
            id="profile-details-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            Profile details
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Update your profile image, display name and phone number.
          </p>
        </div>
      </div>
      {formContent}
    </section>
  );
}
