"use client";

import Image from "next/image";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  LoaderCircle,
  Plus,
  Trash2,
  UploadCloud,
  Wrench,
  X,
} from "lucide-react";

import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  deleteCloudinaryAssets,
  uploadToCloudinary,
  type CloudinaryAsset,
} from "@/lib/cloudinary/client";
import { createClient } from "@/lib/supabase/client";
import type { Service, ServiceSub } from "@/types";

type ServiceOptionDraft = {
  key: string;
  name: string;
  description: string;
  price: string;
  image: File | null;
};

type ServiceDraft = {
  name: string;
  category: string;
  description: string;
  price: string;
  image: File | null;
  options: ServiceOptionDraft[];
};

type ManagedService = Service & { options: ServiceSub[] };

const imageExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const inputClass =
  "mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400 dark:focus:ring-blue-400/15";

const primaryButtonClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-semibold text-white transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B1220] disabled:cursor-not-allowed disabled:opacity-60";

const secondaryButtonClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:border-blue-500/50 dark:hover:bg-blue-500/10 dark:hover:text-blue-200";

const serviceCategories = [
  "Auto repair & maintenance",
  "Beauty & skincare",
  "Dental care",
  "Education & tutoring",
  "Electronics & phone repair",
  "Fitness & personal training",
  "Food & catering",
  "Haircare & barbering",
  "Healthcare & consultation",
  "Home maintenance",
  "Laundry & cleaning",
  "Manicure & pedicure",
  "Massage & wellness",
  "Pet care",
  "Pharmacy",
  "Photography & events",
  "Plumbing & electrical",
  "Professional services",
  "Restaurant & beverages",
];

function createEmptyDraft(): ServiceDraft {
  return {
    name: "",
    category: "",
    description: "",
    price: "",
    image: null,
    options: [],
  };
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  ) {
    return error.message;
  }
  return "Something went wrong while loading services.";
}

function formatPrice(price: number | null): string | null {
  if (price === null || !Number.isFinite(price)) return null;
  return new Intl.NumberFormat("en-GH", {
    style: "currency",
    currency: "GHS",
    maximumFractionDigits: 2,
  }).format(price);
}

function ServiceCategoryField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [isOtherCategory, setIsOtherCategory] = useState(
    Boolean(value) && !serviceCategories.includes(value),
  );
  const selectValue = isOtherCategory ? "Other" : value;

  return (
    <div>
      <label
        htmlFor="service-category"
        className="text-sm font-medium text-slate-700 dark:text-slate-200"
      >
        Category <span className="text-rose-600">*</span>
      </label>
      <select
        id="service-category"
        value={selectValue}
        onChange={(event) => {
          if (event.target.value === "Other") {
            setIsOtherCategory(true);
            onChange("");
            return;
          }

          setIsOtherCategory(false);
          onChange(event.target.value);
        }}
        className={`${inputClass} h-11 py-0`}
        required
      >
        <option value="" disabled>
          Choose a service category
        </option>
        {serviceCategories.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
        <option value="Other">Other</option>
      </select>
      {isOtherCategory && (
        <input
          type="text"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Enter a service category"
          maxLength={100}
          className={inputClass}
          aria-label="Custom service category"
          required
        />
      )}
    </div>
  );
}

function ServiceImageField({
  file,
  onChange,
  label,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  label: string;
}) {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  const selectImage = (image: File | null) => {
    setPreviewUrl(image ? URL.createObjectURL(image) : null);
    onChange(image);
  };

  return (
    <label
      htmlFor={inputId}
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        const nextTarget = event.relatedTarget;
        if (
          nextTarget instanceof Node &&
          event.currentTarget.contains(nextTarget)
        ) {
          return;
        }
        setIsDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setIsDragging(false);
        selectImage(event.dataTransfer.files[0] ?? null);
      }}
      className={`group flex min-h-36 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-6 text-center transition focus-within:ring-2 focus-within:ring-blue-500 focus-within:ring-offset-2 dark:focus-within:ring-offset-[#0B1220] ${
        isDragging
          ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200"
          : "border-slate-300 bg-slate-50/60 text-slate-600 hover:border-blue-400 hover:bg-blue-50/70 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-300 dark:hover:border-blue-500/60 dark:hover:bg-blue-500/5"
      }`}
    >
      <span className="relative flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl bg-blue-100 text-blue-700 transition group-hover:scale-105 dark:bg-blue-500/15 dark:text-blue-300">
        {previewUrl ? (
          <Image
            src={previewUrl}
            alt=""
            fill
            unoptimized
            sizes="64px"
            className="object-cover"
          />
        ) : (
          <UploadCloud size={24} aria-hidden="true" />
        )}
      </span>
      <span className="mt-3 block max-w-full truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
        {file?.name ?? "Drag and drop an image here"}
      </span>
      <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        or <span className="font-semibold text-blue-700 dark:text-blue-300">browse to upload</span>
      </span>
      <span className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
        Optional · JPG, PNG or WebP · Max 5 MB
      </span>
      <input
        id={inputId}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        aria-label={label}
        onChange={(event) => {
          selectImage(event.currentTarget.files?.[0] ?? null);
          event.currentTarget.value = "";
        }}
      />
    </label>
  );
}

function FormField({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  min,
  step,
  multiline = false,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: string;
  min?: string;
  step?: string;
  multiline?: boolean;
  required?: boolean;
}) {
  const fieldId = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (!multiline || !textareaRef.current) return;
    textareaRef.current.style.height = "auto";
    textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
  }, [multiline, value]);

  return (
    <div>
      <label
        htmlFor={fieldId}
        className="text-sm font-medium text-slate-800 dark:text-slate-200"
      >
        {label}
        {required && <span className="ml-1 text-red-500">*</span>}
      </label>
      {multiline ? (
        <textarea
          ref={textareaRef}
          id={fieldId}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onInput={(event) => {
            event.currentTarget.style.height = "auto";
            event.currentTarget.style.height = `${event.currentTarget.scrollHeight}px`;
          }}
          placeholder={placeholder}
          rows={1}
          className={`${inputClass} min-h-24 resize-none overflow-hidden py-3`}
        />
      ) : (
        <input
          id={fieldId}
          type={type}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          min={min}
          step={step}
          required={required}
          className={`${inputClass} h-11`}
        />
      )}
    </div>
  );
}

function ServiceDialog({
  title,
  description,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() =>
      closeButtonRef.current?.focus(),
    );
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };

    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-5"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#101827] sm:max-h-[calc(100dvh-2.5rem)] sm:rounded-3xl"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800 sm:px-6">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="truncate text-lg font-bold text-slate-950 dark:text-white"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                {description}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {children}
        </div>
      </section>
    </div>
  );
}

export default function ServicesManagement() {
  const { project, loadProject } = useUserWorkspace();
  const supabase = useMemo(() => createClient(), []);
  const [services, setServices] = useState<ManagedService[]>([]);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [isAdding, setIsAdding] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ServiceDraft>(createEmptyDraft);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [serviceDetails, setServiceDetails] =
    useState<ManagedService | null>(null);
  const [optionService, setOptionService] = useState<ManagedService | null>(
    null,
  );
  const [optionDraft, setOptionDraft] = useState<
    Omit<ServiceOptionDraft, "key">
  >({
    name: "",
    description: "",
    price: "",
    image: null,
  });
  const [optionError, setOptionError] = useState("");
  const [optionNotice, setOptionNotice] = useState("");
  const [isSavingOption, setIsSavingOption] = useState(false);

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  const projectId = project.data?.id;

  useEffect(() => {
    if (!projectId) return;

    let active = true;

    const loadServices = async () => {
      try {
        const { data: serviceRows, error: serviceError } = await supabase
          .from("services")
          .select(
            "id, project_id, service_name, category, description, price, image_url, created_at, updated_at",
          )
          .eq("project_id", projectId)
          .order("created_at", { ascending: false });

        if (serviceError) throw serviceError;

        const serviceIds = (serviceRows ?? []).map((service) => service.id);
        let optionRows: ServiceSub[] = [];

        if (serviceIds.length > 0) {
          const { data, error } = await supabase
            .from("service_sub")
            .select(
              "id, service_id, name, description, price, image_url, created_at, updated_at",
            )
            .in("service_id", serviceIds)
            .order("created_at", { ascending: true });

          if (error) throw error;
          optionRows = data ?? [];
        }

        if (!active) return;

        const optionsByService = new Map<string, ServiceSub[]>();
        for (const option of optionRows) {
          const options = optionsByService.get(option.service_id) ?? [];
          options.push(option);
          optionsByService.set(option.service_id, options);
        }

        setServices(
          (serviceRows ?? []).map((service) => ({
            ...service,
            options: optionsByService.get(service.id) ?? [],
          })),
        );
        setListStatus("ready");
      } catch (error) {
        if (!active) return;
        setListError(getErrorMessage(error));
        setListStatus("error");
      }
    };

    void loadServices();
    return () => {
      active = false;
    };
  }, [projectId, reloadKey, supabase]);

  const updateDraft = useCallback(
    <Key extends keyof Omit<ServiceDraft, "options">>(
      field: Key,
      value: ServiceDraft[Key],
    ) => {
      setDraft((current) => ({ ...current, [field]: value }));
    },
    [],
  );

  const updateOption = (
    key: string,
    field: keyof Omit<ServiceOptionDraft, "key">,
    value: string | File | null,
  ) => {
    setDraft((current) => ({
      ...current,
      options: current.options.map((option) =>
        option.key === key ? { ...option, [field]: value } : option,
      ),
    }));
  };

  const addOption = () => {
    setDraft((current) => ({
      ...current,
      options: [
        ...current.options,
        {
          key: crypto.randomUUID(),
          name: "",
          description: "",
          price: "",
          image: null,
        },
      ],
    }));
    setFormError("");
  };

  const removeOption = (key: string) => {
    setDraft((current) => ({
      ...current,
      options: current.options.filter((option) => option.key !== key),
    }));
  };

  const beginAdding = () => {
    setDraft(createEmptyDraft());
    setStep(0);
    setFormError("");
    setNotice("");
    setIsAdding(true);
  };

  const closeServiceDetails = useCallback(() => {
    setServiceDetails(null);
  }, []);

  const closeAddServiceDialog = useCallback(() => {
    setIsAdding(false);
    setFormError("");
  }, []);

  const closeOptionDialog = useCallback(() => {
    if (isSavingOption) return;
    setOptionService(null);
    setOptionError("");
    setOptionNotice("");
  }, [isSavingOption]);

  const openOptionDialog = useCallback((service: ManagedService) => {
    setOptionDraft({
      name: "",
      description: "",
      price: "",
      image: null,
    });
    setOptionError("");
    setOptionNotice("");
    setServiceDetails(null);
    setOptionService(service);
  }, []);

  const validateStep = () => {
    if (step === 0) {
      if (!draft.name.trim() || !draft.category.trim()) {
        setFormError("Add a service name and category to continue.");
        return false;
      }

      const price = draft.price.trim() ? Number(draft.price) : null;
      if (price !== null && (!Number.isFinite(price) || price < 0)) {
        setFormError("Enter a valid service price or leave it blank.");
        return false;
      }

      if (
        draft.image &&
        (!imageExtensions[draft.image.type] ||
          draft.image.size > 5 * 1024 * 1024)
      ) {
        setFormError("Choose a JPG, PNG or WebP image smaller than 5 MB.");
        return false;
      }
    }

    if (step === 1) {
      for (const option of draft.options) {
        if (!option.name.trim()) {
          setFormError("Give each service option a name, or remove the empty option.");
          return false;
        }
        const price = option.price.trim() ? Number(option.price) : null;
        if (price !== null && (!Number.isFinite(price) || price < 0)) {
          setFormError(`Enter a valid price for ${option.name}.`);
          return false;
        }
        if (
          option.image &&
          (!imageExtensions[option.image.type] ||
            option.image.size > 5 * 1024 * 1024)
        ) {
          setFormError(`Choose a JPG, PNG or WebP image under 5 MB for ${option.name}.`);
          return false;
        }
      }
    }

    setFormError("");
    return true;
  };

  const uploadImage = async (
    file: File | null,
    uploadedAssets: CloudinaryAsset[],
  ) => {
    if (!file) return null;
    if (!imageExtensions[file.type] || file.size > 5 * 1024 * 1024) {
      throw new Error("Choose a JPG, PNG or WebP image smaller than 5 MB.");
    }
    if (!project.data?.user_id) {
      throw new Error("Could not verify the business owner for image upload.");
    }

    const asset = await uploadToCloudinary(file, "service-image");
    uploadedAssets.push(asset);
    if (!asset.secureUrl) {
      throw new Error(`Cloudinary did not return a URL for ${file.name}.`);
    }
    return asset.secureUrl;
  };

  const addServiceOption = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!optionService) return;

    const name = optionDraft.name.trim();
    const price = optionDraft.price.trim() ? Number(optionDraft.price) : null;
    if (!name) {
      setOptionError("Enter a name for this service option.");
      return;
    }
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      setOptionError("Enter a valid price or leave it blank.");
      return;
    }
    if (
      optionDraft.image &&
      (!imageExtensions[optionDraft.image.type] ||
        optionDraft.image.size > 5 * 1024 * 1024)
    ) {
      setOptionError("Choose a JPG, PNG or WebP image smaller than 5 MB.");
      return;
    }

    setIsSavingOption(true);
    setOptionError("");
    setOptionNotice("");
    const uploadedAssets: CloudinaryAsset[] = [];

    try {
      const imageUrl = await uploadImage(optionDraft.image, uploadedAssets);
      const { data: addedOption, error } = await supabase
        .from("service_sub")
        .insert({
          service_id: optionService.id,
          name,
          description: optionDraft.description.trim() || null,
          price,
          image_url: imageUrl,
        })
        .select("*")
        .single();

      if (error) throw error;

      setOptionService((current) =>
        current?.id === optionService.id
          ? { ...current, options: [...current.options, addedOption] }
          : current,
      );
      setOptionDraft({ name: "", description: "", price: "", image: null });
      setOptionNotice(`${name} was added. You can add another sub-service.`);
      setListStatus("loading");
      setReloadKey((current) => current + 1);
    } catch (error) {
      const originalMessage = getErrorMessage(error);
      if (uploadedAssets.length > 0) {
        try {
          await deleteCloudinaryAssets(uploadedAssets);
        } catch (cleanupError) {
          setOptionError(
            `${originalMessage} The uploaded image could not be removed: ${
              cleanupError instanceof Error
                ? cleanupError.message
                : "Unknown cleanup error."
            }`,
          );
          return;
        }
      }
      setOptionError(originalMessage);
    } finally {
      setIsSavingOption(false);
    }
  };

  const addService = async () => {
    if (!projectId || !project.data?.user_id) {
      setFormError("Your business workspace is not available. Reload and try again.");
      return;
    }
    if (!validateStep()) return;

    setIsSaving(true);
    setFormError("");
    const uploadedAssets: CloudinaryAsset[] = [];
    let createdServiceId: string | null = null;

    try {
      const serviceImageUrl = await uploadImage(draft.image, uploadedAssets);
      const optionRows = [];

      for (const option of draft.options) {
        const imageUrl = await uploadImage(option.image, uploadedAssets);
        optionRows.push({
          name: option.name.trim(),
          description: option.description.trim() || null,
          price: option.price.trim() ? Number(option.price) : null,
          image_url: imageUrl,
        });
      }

      const { data: service, error: serviceError } = await supabase
        .from("services")
        .insert({
          project_id: projectId,
          service_name: draft.name.trim(),
          category: draft.category.trim(),
          description: draft.description.trim() || null,
          price: draft.price.trim() ? Number(draft.price) : null,
          image_url: serviceImageUrl,
        })
        .select("id")
        .single();

      if (serviceError) throw serviceError;
      createdServiceId = service.id;

      if (optionRows.length > 0) {
        const { error } = await supabase
          .from("service_sub")
          .insert(
            optionRows.map((option) => ({
              ...option,
              service_id: service.id,
            })),
          );
        if (error) throw error;
      }

      setNotice(`${draft.name.trim()} was added.`);
      setDraft(createEmptyDraft());
      setStep(0);
      setIsAdding(false);
      setListStatus("loading");
      setReloadKey((current) => current + 1);
    } catch (error) {
      const cleanupErrors: string[] = [];

      if (createdServiceId) {
        const { error: optionsError } = await supabase
          .from("service_sub")
          .delete()
          .eq("service_id", createdServiceId);
        if (optionsError) {
          cleanupErrors.push(`Could not remove incomplete service options: ${optionsError.message}`);
        }

        const { error: serviceError } = await supabase
          .from("services")
          .delete()
          .eq("id", createdServiceId)
          .eq("project_id", projectId);
        if (serviceError) {
          cleanupErrors.push(`Could not remove the incomplete service: ${serviceError.message}`);
        }
      }

      if (uploadedAssets.length > 0) {
        try {
          await deleteCloudinaryAssets(uploadedAssets);
        } catch (cleanupError) {
          cleanupErrors.push(
            `Could not remove uploaded images: ${
              cleanupError instanceof Error
                ? cleanupError.message
                : "Unknown cleanup error."
            }`,
          );
        }
      }

      const originalMessage = getErrorMessage(error);
      setFormError(
        cleanupErrors.length > 0
          ? `${originalMessage} ${cleanupErrors.join(" ")}`
          : originalMessage,
      );
    } finally {
      setIsSaving(false);
    }
  };

  if (project.status === "idle" || project.status === "loading") {
    return (
      <main className="mx-auto w-full max-w-5xl py-10" role="status">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Loading your business…
        </p>
      </main>
    );
  }

  if (project.status === "error" || !project.data) {
    return (
      <main className="mx-auto w-full max-w-5xl py-10">
        <p className="text-sm text-rose-600 dark:text-rose-400">
          {project.error ?? "No business project is linked to this account."}
        </p>
      </main>
    );
  }

  return (
    <>
    <main className="mx-auto w-full max-w-5xl py-6 sm:py-9">
        <>
          <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-600 dark:text-blue-400">
                Business workspace
              </p>
              <h1 className="mt-2 text-2xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-3xl">
                Services
              </h1>
              <p className="mt-2 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
                Manage the services customers can book or join a queue for.
              </p>
            </div>
            <button
              type="button"
              onClick={beginAdding}
              className={`${primaryButtonClass} min-h-11 px-5 shadow-sm shadow-blue-900/15`}
            >
              <Plus size={17} />
              Add service
            </button>
          </header>

          {notice && (
            <p
              role="status"
              className="mb-5 text-sm font-medium text-green-700 dark:text-green-400"
            >
              {notice}
            </p>
          )}

          {listStatus === "loading" ? (
            <div className="flex items-center gap-2 py-10 text-sm text-slate-500 dark:text-slate-400" role="status">
              <LoaderCircle size={16} className="animate-spin" />
              Loading services…
            </div>
          ) : listStatus === "error" ? (
            <div className="py-6">
              <p className="text-sm text-rose-600 dark:text-rose-400">
                Could not load services: {listError}
              </p>
              <button
                type="button"
                onClick={() => {
                  setListError("");
                  setListStatus("loading");
                  setReloadKey((current) => current + 1);
                }}
                className={`${secondaryButtonClass} mt-4`}
              >
                Try again
              </button>
            </div>
          ) : services.length === 0 ? (
            <div className="border-y border-slate-200 py-12 text-center dark:border-slate-800">
              <Wrench size={24} className="mx-auto text-slate-400" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-white">
                No services added yet
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Add a service to show customers what your business offers.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {services.map((service) => (
                <li key={service.id} className="flex gap-4 py-5 sm:gap-5">
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    {service.image_url ? (
                      <Image
                        src={service.image_url}
                        alt=""
                        fill
                        unoptimized
                        sizes="64px"
                        className="object-cover"
                      />
                    ) : (
                      <Wrench size={21} />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h2 className="font-semibold text-slate-900 dark:text-white">
                        {service.service_name}
                      </h2>
                      {formatPrice(service.price) && (
                        <span className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                          {formatPrice(service.price)}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                      {service.category}
                    </p>
                    {service.description && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                        {service.description}
                      </p>
                    )}
                    {service.options.length > 0 && (
                      <div className="mt-4">
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Options
                        </p>
                        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
                          {service.options.map((option) => (
                            <li
                              key={option.id}
                              className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"
                            >
                              {option.image_url && (
                                <span className="relative h-7 w-7 overflow-hidden rounded-md bg-slate-100 dark:bg-slate-800">
                                  <Image
                                    src={option.image_url}
                                    alt=""
                                    fill
                                    unoptimized
                                    sizes="28px"
                                    className="object-cover"
                                  />
                                </span>
                              )}
                              <span>{option.name}</span>
                              {formatPrice(option.price) && (
                                <span className="font-medium text-slate-800 dark:text-slate-200">
                                  {formatPrice(option.price)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <button
                        type="button"
                        onClick={() => setServiceDetails(service)}
                        className="text-xs font-semibold text-blue-700 underline decoration-blue-300 underline-offset-4 transition hover:text-blue-800 dark:text-blue-300 dark:decoration-blue-500/50 dark:hover:text-blue-200"
                      >
                        View more
                      </button>
                      <button
                        type="button"
                        onClick={() => openOptionDialog(service)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300"
                      >
                        <Plus size={14} />
                        Add sub-service
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
    </main>
    {isAdding && (
      <ServiceDialog
        title="Add a service"
        description={
          ["Service details", "Optional sub-services", "Review and save"][step]
        }
        onClose={closeAddServiceDialog}
      >
        <section className="mx-auto w-full max-w-2xl">
            <header className="mb-8">
              <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
              {["Details", "Options", "Review"].map((stepName, index) => (
                <span
                  key={stepName}
                  className={`inline-flex items-center gap-2 ${
                    index === step
                      ? "font-semibold text-blue-700 dark:text-blue-300"
                      : index < step
                        ? "text-slate-700 dark:text-slate-300"
                        : "text-slate-400 dark:text-slate-500"
                  }`}
                >
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] ${
                      index < step
                        ? "border-blue-600 bg-blue-600 text-white"
                        : index === step
                          ? "border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300"
                          : "border-slate-300 dark:border-slate-700"
                    }`}
                  >
                    {index < step ? <Check size={13} /> : index + 1}
                  </span>
                  {stepName}
                </span>
              ))}
              </div>
            </header>

          {step === 0 ? (
            <div className="mx-auto w-full max-w-2xl space-y-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <FormField
                  label="Service name"
                  value={draft.name}
                  onChange={(value) => updateDraft("name", value)}
                  placeholder="e.g. Phone repairs"
                  required
                />
                <ServiceCategoryField
                  value={draft.category}
                  onChange={(value) => updateDraft("category", value)}
                />
              </div>
              <FormField
                label="Description"
                value={draft.description}
                onChange={(value) => updateDraft("description", value)}
                placeholder="Describe what this service includes"
                multiline
              />
              <div className="max-w-sm">
                <FormField
                  label="Starting price (GHS)"
                  value={draft.price}
                  onChange={(value) => updateDraft("price", value)}
                  placeholder="Optional"
                  type="number"
                  min="0"
                  step="0.01"
                />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Service image
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add a photo to help customers recognize this service.
                </p>
                <div className="mt-3">
                  <ServiceImageField
                    file={draft.image}
                    onChange={(image) => updateDraft("image", image)}
                    label="Add service image"
                  />
                </div>
              </div>
            </div>
          ) : step === 1 ? (
            <div className="mx-auto w-full max-w-2xl">
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                    Service options
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Optional variations, such as iPhone or Samsung A23 repairs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={addOption}
                  className={secondaryButtonClass}
                >
                  <Plus size={16} />
                  Add option
                </button>
              </div>

              {draft.options.length === 0 ? (
                <p className="border-y border-slate-200 py-6 text-sm text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No options added. You can continue without them.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {draft.options.map((option, index) => (
                    <div key={option.key} className="py-5 first:pt-0">
                      <div className="mb-4 flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                          Option {index + 1}
                        </h3>
                        <button
                          type="button"
                          onClick={() => removeOption(option.key)}
                          aria-label={`Remove option ${index + 1}`}
                          className="rounded-lg p-2 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-500/10 dark:hover:text-rose-300"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <FormField
                          label="Option name"
                          value={option.name}
                          onChange={(value) =>
                            updateOption(option.key, "name", value)
                          }
                          placeholder="e.g. iPhone 13"
                          required
                        />
                        <FormField
                          label="Price (GHS)"
                          value={option.price}
                          onChange={(value) =>
                            updateOption(option.key, "price", value)
                          }
                          placeholder="Optional"
                          type="number"
                          min="0"
                          step="0.01"
                        />
                        <div className="sm:col-span-2">
                          <FormField
                            label="Description"
                            value={option.description}
                            onChange={(value) =>
                              updateOption(option.key, "description", value)
                            }
                            placeholder="Optional details"
                            multiline
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <ServiceImageField
                            file={option.image}
                            onChange={(image) =>
                              updateOption(option.key, "image", image)
                            }
                            label="Add option image"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto w-full max-w-2xl">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Check your service
              </h2>
              <div className="mt-5 space-y-5 border-y border-slate-200 py-5 dark:border-slate-800">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Service
                  </p>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-white">
                    {draft.name}
                  </p>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    {draft.category}
                    {draft.price.trim()
                      ? ` · ${formatPrice(Number(draft.price))}`
                      : ""}
                  </p>
                  {draft.description && (
                    <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                      {draft.description}
                    </p>
                  )}
                  {draft.image && (
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      Image: {draft.image.name}
                    </p>
                  )}
                </div>
                {draft.options.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Options
                    </p>
                    <ul className="mt-2 space-y-2">
                      {draft.options.map((option) => (
                        <li
                          key={option.key}
                          className="flex flex-wrap justify-between gap-x-4 text-sm text-slate-800 dark:text-slate-200"
                        >
                          <span>{option.name}</span>
                          {option.price.trim() && (
                            <span>{formatPrice(Number(option.price))}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}

          {formError && (
            <p
              role="alert"
              className="mx-auto mt-5 w-full max-w-2xl text-sm text-rose-600 dark:text-rose-400"
            >
              {formError}
            </p>
          )}

          <div className="mx-auto mt-8 flex w-full max-w-2xl flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setFormError("");
                if (step === 0) {
                  setIsAdding(false);
                } else {
                  setStep((current) => current - 1);
                }
              }}
              disabled={isSaving}
              className={secondaryButtonClass}
            >
              <ArrowLeft size={16} />
              {step === 0 ? "Cancel" : "Back"}
            </button>
            {step < 2 ? (
              <button
                type="button"
                onClick={() => {
                  if (validateStep()) setStep((current) => current + 1);
                }}
                className={primaryButtonClass}
              >
                Continue
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void addService()}
                disabled={isSaving}
                className={primaryButtonClass}
              >
                {isSaving ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Check size={16} />
                )}
                {isSaving ? "Saving service…" : "Save service"}
              </button>
            )}
          </div>
        </section>
      </ServiceDialog>
    )}
    {serviceDetails && (
      <ServiceDialog
        title={serviceDetails.service_name}
        onClose={closeServiceDetails}
      >
        <div className="space-y-6">
          {serviceDetails.image_url && (
            <div className="relative aspect-[16/7] overflow-hidden rounded-2xl bg-slate-100 dark:bg-slate-800">
              <Image
                src={serviceDetails.image_url}
                alt={`${serviceDetails.service_name} service`}
                fill
                unoptimized
                sizes="(max-width: 672px) 100vw, 600px"
                className="object-cover"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                {serviceDetails.category}
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Service
              </p>
            </div>
            {formatPrice(serviceDetails.price) && (
              <p className="text-lg font-bold text-slate-950 dark:text-white">
                {formatPrice(serviceDetails.price)}
              </p>
            )}
          </div>
          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Description
            </h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-600 dark:text-slate-300">
              {serviceDetails.description || "No description provided."}
            </p>
          </div>
          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Service options
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {serviceDetails.options.length}
              </span>
            </div>
            {serviceDetails.options.length === 0 ? (
              <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">
                No sub-services added yet.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-200 dark:divide-slate-800">
                {serviceDetails.options.map((option) => (
                  <li
                    key={option.id}
                    className="flex items-start gap-3 py-4 first:pt-1"
                  >
                    {option.image_url ? (
                      <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                        <Image
                          src={option.image_url}
                          alt=""
                          fill
                          unoptimized
                          sizes="48px"
                          className="object-cover"
                        />
                      </span>
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
                        <Wrench size={17} />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                          {option.name}
                        </h4>
                        {formatPrice(option.price) && (
                          <span className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                            {formatPrice(option.price)}
                          </span>
                        )}
                      </div>
                      {option.description && (
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-5 text-slate-600 dark:text-slate-400">
                          {option.description}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => openOptionDialog(serviceDetails)}
              className={`${secondaryButtonClass} mt-4`}
            >
              <Plus size={15} />
              Add sub-service
            </button>
          </div>
        </div>
      </ServiceDialog>
    )}
    {optionService && (
      <ServiceDialog
        title="Add sub-service"
        description={`Add an option for ${optionService.service_name}.`}
        onClose={closeOptionDialog}
      >
        <form onSubmit={addServiceOption} className="space-y-5">
          {optionService.options.length > 0 && (
            <section
              aria-label="Added sub-services"
              className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900/50"
            >
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Sub-services
                </h3>
                <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                  {optionService.options.length}
                </span>
              </div>
              <ul className="max-h-32 space-y-1.5 overflow-y-auto text-sm text-slate-600 dark:text-slate-300">
                {optionService.options.map((option) => (
                  <li
                    key={option.id}
                    className="flex items-center justify-between gap-3"
                  >
                    <span className="truncate">{option.name}</span>
                    {formatPrice(option.price) && (
                      <span className="shrink-0 text-xs font-medium">
                        {formatPrice(option.price)}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <FormField
            label="Option name"
            value={optionDraft.name}
            onChange={(value) =>
              setOptionDraft((current) => ({ ...current, name: value }))
            }
            placeholder="e.g. iPhone 13 repair"
            required
          />
          <FormField
            label="Price (GHS)"
            value={optionDraft.price}
            onChange={(value) =>
              setOptionDraft((current) => ({ ...current, price: value }))
            }
            placeholder="Optional"
            type="number"
            min="0"
            step="0.01"
          />
          <FormField
            label="Description"
            value={optionDraft.description}
            onChange={(value) =>
              setOptionDraft((current) => ({
                ...current,
                description: value,
              }))
            }
            placeholder="Describe this option"
            multiline
          />
          <div>
            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Option image
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Optional image for this sub-service.
            </p>
            <div className="mt-3">
              <ServiceImageField
                file={optionDraft.image}
                onChange={(image) =>
                  setOptionDraft((current) => ({ ...current, image }))
                }
                label="Add option image"
              />
            </div>
          </div>
          {optionError && (
            <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
              {optionError}
            </p>
          )}
          {optionNotice && (
            <p
              role="status"
              className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              {optionNotice}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <button
              type="button"
              onClick={closeOptionDialog}
              disabled={isSavingOption}
              className={secondaryButtonClass}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingOption}
              className={primaryButtonClass}
            >
              {isSavingOption ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Plus size={16} />
              )}
              {isSavingOption
                ? "Adding sub-service…"
                : optionNotice
                  ? "Add another sub-service"
                  : "Add sub-service"}
            </button>
          </div>
        </form>
      </ServiceDialog>
    )}
    </>
  );
}
