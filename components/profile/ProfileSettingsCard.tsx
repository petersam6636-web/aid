"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  Camera,
  Check,
  LoaderCircle,
  Pencil,
  Phone,
  Save,
  Trash2,
  UserRound,
  X,
} from "lucide-react";

import { createClient } from "@/lib/supabase/client";
import { uploadToCloudinary } from "@/lib/cloudinary/client";
import LoadingState from "@/components/ui/LoadingState";
import ProfilePhotoCropModal from "@/components/profile/ProfilePhotoCropModal";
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

type ProfileSnapshot = {
  displayName: string;
  phoneNumber: string;
  photoUrl: string | null;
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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  // Saved profile values shown in the compact summary card.
  const [savedProfile, setSavedProfile] = useState<ProfileSnapshot>({
    displayName: "",
    phoneNumber: "",
    photoUrl: null,
  });

  // Draft values edited inside the centered popup modal.
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [draftPhone, setDraftPhone] = useState("");
  const [draftPhotoUrl, setDraftPhotoUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [cropSourceFile, setCropSourceFile] = useState<File | null>(null);
  const [previewObjectUrl, setPreviewObjectUrl] = useState<string | null>(null);
  const [photoRemoved, setPhotoRemoved] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Track broken image URLs so a failed photo gracefully falls back to initials.
  const [failedSummaryPhoto, setFailedSummaryPhoto] = useState<string | null>(null);
  const [failedModalPhoto, setFailedModalPhoto] = useState<string | null>(null);

  const clearPreviewUrl = useCallback(() => {
    setPreviewObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  }, []);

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
      setLoadError(null);
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!user) {
          if (active) {
            setLoadError("Sign in to view and update your profile.");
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
        const initialPhoto = dbPhoto ?? metadataPhoto;

        if (!active) return;
        setUserId(user.id);
        setEmail(user.email ?? "");
        setSavedProfile({
          displayName: initialName,
          phoneNumber: initialPhone,
          photoUrl: initialPhoto,
        });
      } catch (error) {
        console.error("Could not load profile details:", error);
        if (active) {
          setLoadError(
            getErrorMessage(
              error,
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
      const syncedPhoto = getSafeProfileImageUrl(detail.photo);
      setSavedProfile({
        displayName: detail.name,
        phoneNumber: detail.phoneNumber ?? "",
        photoUrl: syncedPhoto,
      });
      setFailedSummaryPhoto(null);
    };

    window.addEventListener("buzaid:profile-updated", handleProfileSync);
    return () => {
      active = false;
      window.removeEventListener("buzaid:profile-updated", handleProfileSync);
    };
  }, [supabase]);

  const openEditModal = () => {
    setDraftName(savedProfile.displayName);
    setDraftPhone(savedProfile.phoneNumber);
    setDraftPhotoUrl(savedProfile.photoUrl);
    setSelectedFile(null);
    clearPreviewUrl();
    setPhotoRemoved(false);
    setModalError(null);
    setFailedModalPhoto(null);
    setSaveSuccess(null);
    setIsEditOpen(true);
  };

  const closeEditModal = useCallback(() => {
    if (saving || cropSourceFile) return;
    setIsEditOpen(false);
    setSelectedFile(null);
    clearPreviewUrl();
    setPhotoRemoved(false);
    setModalError(null);
  }, [clearPreviewUrl, cropSourceFile, saving]);

  useEffect(() => {
    if (!isEditOpen || cropSourceFile) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeEditModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [closeEditModal, cropSourceFile, isEditOpen]);

  useEffect(() => {
    if (!saveSuccess) return;
    const timer = window.setTimeout(() => setSaveSuccess(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [saveSuccess]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    const validation = validateProfilePhotoFile(file);
    if (!validation.ok) {
      setModalError(validation.error);
      return;
    }

    setModalError(null);
    setCropSourceFile(file);
  };

  const handleCropCancel = () => {
    setCropSourceFile(null);
  };

  const handleCropConfirm = (croppedFile: File) => {
    setCropSourceFile(null);
    setModalError(null);
    setPhotoRemoved(false);
    setFailedModalPhoto(null);
    setSelectedFile(croppedFile);
    setPreviewObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return URL.createObjectURL(croppedFile);
    });
  };

  const handleRemovePhoto = () => {
    setModalError(null);
    setSelectedFile(null);
    clearPreviewUrl();
    setDraftPhotoUrl(null);
    setPhotoRemoved(true);
    setFailedModalPhoto(null);
  };

  const summaryPhoto =
    savedProfile.photoUrl && failedSummaryPhoto !== savedProfile.photoUrl
      ? savedProfile.photoUrl
      : null;

  const modalPhotoCandidate =
    previewObjectUrl ?? (photoRemoved ? null : draftPhotoUrl);
  const modalPhoto =
    modalPhotoCandidate && failedModalPhoto !== modalPhotoCandidate
      ? modalPhotoCandidate
      : null;

  const isDirty =
    Boolean(selectedFile) ||
    (photoRemoved && savedProfile.photoUrl !== null) ||
    draftName.trim() !== savedProfile.displayName ||
    draftPhone.trim() !== savedProfile.phoneNumber;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || loading || !userId) return;

    setModalError(null);

    const validation = validateProfileInput({
      displayName: draftName,
      phoneNumber: draftPhone,
    });
    if (!validation.ok) {
      setModalError(validation.error);
      return;
    }

    setSaving(true);
    try {
      let nextPhotoUrl = photoRemoved
        ? null
        : getSafeProfileImageUrl(draftPhotoUrl);

      if (selectedFile) {
        const uploaded = await uploadToCloudinary(selectedFile, "profile-photo");
        const safeUploadedUrl = getSafeProfileImageUrl(uploaded.secureUrl);
        if (!safeUploadedUrl) {
          throw new Error(
            "The uploaded profile photo URL could not be verified.",
          );
        }
        nextPhotoUrl = safeUploadedUrl;
      }

      const { data: updatedRow, error: updateError } = await supabase
        .from("roles")
        .update({
          user_name: validation.value.user_name,
          phone_number: validation.value.phone_number,
          photo: nextPhotoUrl,
          updated_at: new Date().toISOString(),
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
        console.warn(
          "Saved to database, could not sync auth metadata:",
          metadataError.message,
        );
      }

      const savedName =
        updatedRow.user_name?.trim() || validation.value.user_name;
      const savedPhone = updatedRow.phone_number?.trim() ?? null;
      const savedPhoto = getSafeProfileImageUrl(updatedRow.photo);

      setSavedProfile({
        displayName: savedName,
        phoneNumber: savedPhone ?? "",
        photoUrl: savedPhoto,
      });
      setFailedSummaryPhoto(null);
      setSelectedFile(null);
      clearPreviewUrl();
      setPhotoRemoved(false);
      setModalError(null);
      setIsEditOpen(false);
      setSaveSuccess("Profile updated.");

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
      setModalError(
        getErrorMessage(
          saveError,
          "Could not save your profile changes. Please try again.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const summaryContent = loading ? (
    <div className="py-2">
      <LoadingState variant="inline" label="Loading your profile…" />
    </div>
  ) : loadError && !userId ? (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
    >
      <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{loadError}</span>
    </p>
  ) : (
    <div className="space-y-3">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-slate-200 bg-blue-50 text-lg font-bold text-blue-700 shadow-sm dark:border-[#253247] dark:bg-blue-500/15 dark:text-blue-300 sm:h-18 sm:w-18">
            {summaryPhoto ? (
              <Image
                src={summaryPhoto}
                alt={savedProfile.displayName || "Profile photo"}
                width={72}
                height={72}
                unoptimized
                onError={() => setFailedSummaryPhoto(summaryPhoto)}
                className="h-full w-full object-cover"
              />
            ) : (
              getProfileInitials(savedProfile.displayName) || (
                <UserRound size={26} aria-hidden="true" />
              )
            )}
          </div>

          <div className="min-w-0 space-y-1">
            <p className="truncate text-base font-bold text-slate-900 dark:text-white sm:text-lg">
              {savedProfile.displayName || "Unnamed account"}
            </p>
            <p className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
              <Phone
                size={14}
                className="shrink-0 text-slate-400 dark:text-slate-500"
                aria-hidden="true"
              />
              <span className="truncate">
                {savedProfile.phoneNumber || "No phone number added"}
              </span>
            </p>
            {email && (
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                {email}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={openEditModal}
          disabled={!userId}
          className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-[#172A46] dark:hover:text-blue-300 dark:focus-visible:ring-offset-[#111C2E]"
        >
          <Pencil size={15} aria-hidden="true" />
          Edit
        </button>
      </div>

      {saveSuccess && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-sm font-medium text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
        >
          <Check size={16} className="shrink-0" aria-hidden="true" />
          <span>{saveSuccess}</span>
        </p>
      )}
    </div>
  );

  const editModal = isEditOpen ? (
    <div
      className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={closeEditModal}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-profile-modal-title"
        className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-6 shadow-2xl dark:border-[#253247] dark:bg-[#111C2E]"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4 dark:border-[#253247]">
          <div className="min-w-0">
            <h2
              id="edit-profile-modal-title"
              className="text-lg font-bold text-slate-900 dark:text-white"
            >
              Edit profile
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Changes are saved directly to your account profile.
            </p>
          </div>
          <button
            type="button"
            onClick={closeEditModal}
            disabled={saving}
            aria-label="Close edit profile dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-[#172A46]"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-5">
          {/* Photo picker */}
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-slate-200 bg-blue-50 text-xl font-bold text-blue-700 shadow-sm dark:border-[#253247] dark:bg-blue-500/15 dark:text-blue-300">
              {modalPhoto ? (
                <Image
                  src={modalPhoto}
                  alt={draftName || "Profile photo preview"}
                  width={96}
                  height={96}
                  unoptimized
                  onError={() => setFailedModalPhoto(modalPhoto)}
                  className="h-full w-full object-cover"
                />
              ) : (
                getProfileInitials(draftName) || (
                  <UserRound size={34} aria-hidden="true" />
                )
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2">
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
                disabled={saving}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
              >
                <Camera size={14} aria-hidden="true" />
                {modalPhoto ? "Change photo" : "Upload photo"}
              </button>

              {modalPhoto && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleRemovePhoto}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-red-600 transition hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/30 dark:bg-transparent dark:text-red-300 dark:hover:bg-red-500/10"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  Remove
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              JPG, PNG or WebP up to 5 MB.
            </p>
          </div>

          {/* Inputs */}
          <div className="space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Display name
              </span>
              <input
                type="text"
                autoComplete="name"
                required
                maxLength={80}
                disabled={saving}
                value={draftName}
                onChange={(event) => {
                  setDraftName(event.target.value);
                  setModalError(null);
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
                  disabled={saving}
                  value={draftPhone}
                  onChange={(event) => {
                    setDraftPhone(event.target.value);
                    setModalError(null);
                  }}
                  placeholder="e.g. +233 24 123 4567"
                  className={`${inputClass} pl-10`}
                />
              </div>
            </label>
          </div>

          {modalError && (
            <p
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            >
              <AlertCircle
                size={16}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span>{modalError}</span>
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              onClick={closeEditModal}
              disabled={saving}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#253247] dark:bg-[#0B1220] dark:text-slate-200 dark:hover:bg-[#172A46]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !isDirty}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:focus-visible:ring-offset-[#111C2E]"
            >
              {saving ? (
                <LoaderCircle
                  size={15}
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Save size={15} aria-hidden="true" />
              )}
              {saving ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      </section>
    </div>
  ) : null;

  const cropModal = cropSourceFile ? (
    <ProfilePhotoCropModal
      file={cropSourceFile}
      onCancel={handleCropCancel}
      onConfirm={handleCropConfirm}
    />
  ) : null;

  if (embedded) {
    return (
      <>
        {summaryContent}
        {editModal}
        {cropModal}
      </>
    );
  }

  return (
    <>
      <section
        aria-labelledby="profile-details-heading"
        className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-colors duration-200 dark:border-[#253247] dark:bg-[#111C2E] sm:p-6"
      >
        <div className="mb-4 flex items-start gap-3.5">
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
              Your photo, display name and phone number.
            </p>
          </div>
        </div>
        {summaryContent}
      </section>
      {editModal}
      {cropModal}
    </>
  );
}
