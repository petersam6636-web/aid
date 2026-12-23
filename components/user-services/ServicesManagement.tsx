"use client";

import Image from "next/image";
import {
  useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type FormEvent, type MouseEvent, type ReactNode,
} from "react";
import {
  ArrowLeft, ArrowRight, Check, ChevronDown, LoaderCircle, Plus, Search,
  Trash2, UploadCloud, Wrench, X,
} from "lucide-react";

import { useUserWorkspace } from "@/components/UserWorkspaceProvider";
import {
  deleteCloudinaryAssets, uploadToCloudinary, type CloudinaryAsset,
} from "@/lib/cloudinary/client";
import { createClient } from "@/lib/supabase/client";
import type { Service, ServiceSub } from "@/types";

/* ---------- Types and constants ---------- */

type OptionFields = { name: string; description: string; price: string; image: File | null };
type OptionDraft = OptionFields & { key: string };
type ServiceDraft = OptionFields & { category: string; options: OptionDraft[] };
type ManagedService = Service & { options: ServiceSub[] };

const emptyOption: OptionFields = { name: "", description: "", price: "", image: null };
const emptyDraft: ServiceDraft = { ...emptyOption, category: "", options: [] };

const imageTypes = ["image/jpeg", "image/png", "image/webp"];
const maxImageSize = 5 * 1024 * 1024;

const serviceCategories = [
  "Auto repair & maintenance", "Beauty & skincare", "Dental care",
  "Education & tutoring", "Electronics & phone repair",
  "Fitness & personal training", "Food & catering", "Haircare & barbering",
  "Healthcare & consultation", "Home maintenance", "Laundry & cleaning",
  "Manicure & pedicure", "Massage & wellness", "Pet care", "Pharmacy",
  "Photography & events", "Plumbing & electrical", "Professional services",
  "Restaurant & beverages",
];

const inputClass =
  "mt-2 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700 dark:bg-[#0B1220] dark:text-slate-100";
const buttonBase =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60";
const primaryButtonClass = `${buttonBase} bg-blue-600 text-white shadow-sm hover:bg-blue-700`;
const secondaryButtonClass = `${buttonBase} border border-slate-200 text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-blue-500/10`;
const footerClass =
  "sticky bottom-0 -mx-5 mt-6 flex justify-between gap-3 border-t border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#101827]";

/* ---------- Helpers ---------- */

function getErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "Something went wrong. Please try again.";
}

function formatPrice(price: number | null): string | null {
  if (price === null || !Number.isFinite(price)) return null;
  return new Intl.NumberFormat("en-GH", { style: "currency", currency: "GHS" }).format(price);
}

const toPrice = (value: string) => (value.trim() ? Number(value) : null);

const isBadImage = (file: File | null) =>
  !!file && (!imageTypes.includes(file.type) || file.size > maxImageSize);

function checkFields({ price, image }: OptionFields): string {
  const amount = toPrice(price);
  if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
    return "Enter a valid price or leave it blank.";
  }
  if (isBadImage(image)) return "Choose a JPG, PNG or WebP image smaller than 5 MB.";
  return "";
}

/* ---------- Form fields ---------- */

function FormField({
  label, value, onChange, placeholder, type = "text", multiline = false, required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: "text" | "number";
  multiline?: boolean;
  required?: boolean;
}) {
  const id = useId();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const element = textareaRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [value]);

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-800 dark:text-slate-200">
        {label}
        {required && <span className="ml-1 text-rose-500">*</span>}
      </label>
      {multiline ? (
        <textarea
          ref={textareaRef}
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={`${inputClass} min-h-24 resize-none overflow-hidden py-3`}
        />
      ) : (
        <input
          id={id}
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          min={type === "number" ? "0" : undefined}
          step={type === "number" ? "0.01" : undefined}
          className={`${inputClass} h-11`}
        />
      )}
    </div>
  );
}

function CategoryField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  const [isOther, setIsOther] = useState(Boolean(value) && !serviceCategories.includes(value));

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium text-slate-800 dark:text-slate-200">
        Category <span className="text-rose-500">*</span>
      </label>
      <select
        id={id}
        value={isOther ? "Other" : value}
        onChange={(e) => {
          const other = e.target.value === "Other";
          setIsOther(other);
          onChange(other ? "" : e.target.value);
        }}
        className={`${inputClass} h-11`}
      >
        <option value="" disabled>Choose a category</option>
        {serviceCategories.map((category) => (
          <option key={category} value={category}>{category}</option>
        ))}
        <option value="Other">Other</option>
      </select>
      {isOther && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Enter a category"
          aria-label="Custom category"
          maxLength={100}
          className={`${inputClass} h-11`}
        />
      )}
    </div>
  );
}

function ImageField({
  file, onChange, label,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
  label: string;
}) {
  const [isDragging, setIsDragging] = useState(false);
  const previewRef = useRef<HTMLImageElement>(null);

  useEffect(() => {
    if (!file || !previewRef.current) return;
    const url = URL.createObjectURL(file);
    previewRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <label
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        onChange(e.dataTransfer.files[0] ?? null);
      }}
      className={`flex w-full cursor-pointer items-center gap-4 rounded-2xl border-2 border-dashed p-4 transition focus-within:ring-2 focus-within:ring-blue-500 ${
        isDragging
          ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
          : "border-slate-300 hover:border-blue-400 dark:border-slate-700"
      }`}
    >
      <span className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10">
        {file ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={previewRef} alt="" className="h-full w-full object-cover" />
        ) : (
          <UploadCloud size={22} />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
          {file?.name ?? label}
        </span>
        <span className="text-xs text-slate-500">Drag or browse · JPG, PNG, WebP · Max 5 MB</span>
      </span>
      <input
        type="file"
        accept={imageTypes.join(",")}
        aria-label={label}
        className="sr-only"
        onChange={(e) => {
          onChange(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
    </label>
  );
}

/* ---------- Side panel (bottom sheet on phones) ---------- */

function SidePanel({
  title, description, onClose, children, origin,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
  origin?: { x: number; y: number };
}) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  const [shown, setShown] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
    setShown(false);
    window.setTimeout(() => onCloseRef.current(), 180);
  }, [closing]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = requestAnimationFrame(() => {
      setShown(true);
      closeRef.current?.focus();
    });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      onClick={requestClose}
      className={`fixed inset-0 z-[100] flex items-end justify-end bg-slate-950/50 backdrop-blur-sm transition-opacity duration-150 sm:items-stretch ${
        shown && !closing ? "opacity-100" : "opacity-0"
      }`}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className={`flex h-[92dvh] w-full origin-top-right flex-col rounded-t-3xl bg-white shadow-2xl transition-all duration-[180ms] ease-out motion-reduce:transition-none dark:bg-[#101827] sm:h-full sm:max-w-lg sm:rounded-l-3xl sm:rounded-tr-none ${
          shown && !closing
            ? "translate-y-0 scale-100 opacity-100 sm:translate-x-0"
            : "translate-y-6 scale-[0.96] opacity-0 sm:translate-x-8 sm:translate-y-0"
        }`}
        style={
          origin
            ? { transformOrigin: `${origin.x}px ${origin.y}px` }
            : undefined
        }
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-slate-950 dark:text-white">{title}</h2>
            <p className="mt-1 text-sm text-slate-500">{description}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={requestClose}
            aria-label="Close"
            className="rounded-full p-2 text-slate-500 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-500 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pt-5">{children}</div>
      </section>
    </div>
  );
}

function Thumb({ url, small = false }: { url: string | null; small?: boolean }) {
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300 ${
        small ? "h-10 w-10" : "h-14 w-14"
      }`}
    >
      {url ? (
        <Image src={url} alt="" fill unoptimized sizes="56px" className="object-cover" />
      ) : (
        <Wrench size={18} />
      )}
    </span>
  );
}

/* ---------- Page ---------- */

export default function ServicesManagement() {
  const { project, loadProject } = useUserWorkspace();
  const supabase = useMemo(() => createClient(), []);
  const [services, setServices] = useState<ManagedService[]>([]);
  const [listStatus, setListStatus] = useState<"loading" | "ready" | "error">("loading");
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const [isAdding, setIsAdding] = useState(false);
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ServiceDraft>(emptyDraft);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  const [optionService, setOptionService] = useState<ManagedService | null>(null);
  const [optionDraft, setOptionDraft] = useState<OptionFields>(emptyOption);
  const [optionError, setOptionError] = useState("");
  const [optionNotice, setOptionNotice] = useState("");
  const [isSavingOption, setIsSavingOption] = useState(false);
  const [optionSaveSuccess, setOptionSaveSuccess] = useState(false);
  const [addPanelOrigin, setAddPanelOrigin] = useState<{ x: number; y: number }>();
  const [optionPanelOrigin, setOptionPanelOrigin] = useState<{ x: number; y: number }>();
  const [errorToast, setErrorToast] = useState("");

  const projectId = project.data?.id;

  useEffect(() => {
    void loadProject();
  }, [loadProject]);

  useEffect(() => {
    const message = formError || optionError;
    if (!message) {
      setErrorToast("");
      return;
    }
    setErrorToast(message);
    const timer = window.setTimeout(() => setErrorToast(""), 5000);
    return () => window.clearTimeout(timer);
  }, [formError, optionError]);

  useEffect(() => {
    if (!projectId) return;
    let active = true;

    const loadServices = async () => {
      try {
        const { data: serviceRows, error: serviceError } = await supabase
          .from("services")
          .select("id, project_id, service_name, category, description, price, image_url, created_at, updated_at")
          .eq("project_id", projectId)
          .order("created_at", { ascending: false });
        if (serviceError) throw serviceError;

        const ids = (serviceRows ?? []).map((service) => service.id);
        let optionRows: ServiceSub[] = [];
        if (ids.length > 0) {
          const { data, error } = await supabase
            .from("service_sub")
            .select("id, service_id, name, description, price, image_url, created_at, updated_at")
            .in("service_id", ids)
            .order("created_at", { ascending: true });
          if (error) throw error;
          optionRows = data ?? [];
        }
        if (!active) return;

        setServices(
          (serviceRows ?? []).map((service) => ({
            ...service,
            options: optionRows.filter((option) => option.service_id === service.id),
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

  const reload = () => {
    setListError("");
    setListStatus("loading");
    setReloadKey((key) => key + 1);
  };

  const updateDraft = (changes: Partial<ServiceDraft>) =>
    setDraft((current) => ({ ...current, ...changes }));

  const updateOption = (key: string, changes: Partial<OptionFields>) =>
    setDraft((current) => ({
      ...current,
      options: current.options.map((o) => (o.key === key ? { ...o, ...changes } : o)),
    }));

  const addOption = () => {
    setDraft((current) => ({
      ...current,
      options: [...current.options, { ...emptyOption, key: crypto.randomUUID() }],
    }));
    setFormError("");
  };

  const removeOption = (key: string) =>
    setDraft((current) => ({ ...current, options: current.options.filter((o) => o.key !== key) }));

  const beginAdding = (event: MouseEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setAddPanelOrigin({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    setDraft(emptyDraft);
    setStep(0);
    setFormError("");
    setSaveSuccess(false);
    setNotice("");
    setIsAdding(true);
  };

  const closeAddPanel = useCallback(() => {
    if (isSaving) return;
    setIsAdding(false);
    setFormError("");
  }, [isSaving]);

  const openOptionPanel = (
    service: ManagedService,
    event: MouseEvent<HTMLButtonElement>,
  ) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setOptionPanelOrigin({
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    });
    setOptionDraft(emptyOption);
    setOptionError("");
    setOptionNotice("");
    setOptionSaveSuccess(false);
    setOptionService(service);
  };

  const closeOptionPanel = useCallback(() => {
    if (isSavingOption) return;
    setOptionService(null);
  }, [isSavingOption]);

  const validateStep = () => {
    let message = "";
    if (step === 0) {
      message =
        !draft.name.trim() || !draft.category.trim()
          ? "Add a service name and category to continue."
          : checkFields(draft);
    } else {
      for (const [index, option] of draft.options.entries()) {
        const problem = option.name.trim() ? checkFields(option) : "Add a name or remove it.";
        if (problem) {
          message = `Sub-service ${index + 1}: ${problem}`;
          break;
        }
      }
    }
    setFormError(message);
    return !message;
  };

  const uploadImage = async (file: File | null, uploaded: CloudinaryAsset[]) => {
    if (!file) return null;
    if (isBadImage(file)) throw new Error("Choose a JPG, PNG or WebP image smaller than 5 MB.");
    if (!project.data?.user_id) {
      throw new Error("Could not verify the business owner for image upload.");
    }
    const asset = await uploadToCloudinary(file, "service-image");
    uploaded.push(asset);
    if (!asset.secureUrl) throw new Error(`Cloudinary did not return a URL for ${file.name}.`);
    return asset.secureUrl;
  };

  const removeUploads = async (uploaded: CloudinaryAsset[]) => {
    if (uploaded.length === 0) return "";
    try {
      await deleteCloudinaryAssets(uploaded);
      return "";
    } catch (error) {
      return ` Could not remove uploaded images: ${getErrorMessage(error)}`;
    }
  };

  const addServiceOption = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!optionService) return;

    const name = optionDraft.name.trim();
    const problem = name ? checkFields(optionDraft) : "Enter a name for this sub-service.";
    if (problem) {
      setOptionError(problem);
      return;
    }

    setIsSavingOption(true);
    setOptionError("");
    setOptionNotice("");
    const uploaded: CloudinaryAsset[] = [];

    try {
      const imageUrl = await uploadImage(optionDraft.image, uploaded);
      const { data: added, error } = await supabase
        .from("service_sub")
        .insert({
          service_id: optionService.id,
          name,
          description: optionDraft.description.trim() || null,
          price: toPrice(optionDraft.price),
          image_url: imageUrl,
        })
        .select("*")
        .single();
      if (error) throw error;

      setOptionService((current) =>
        current ? { ...current, options: [...current.options, added] } : current,
      );
      setOptionDraft(emptyOption);
      setOptionNotice(`${name} was added. You can add another.`);
      setOptionSaveSuccess(true);
      window.setTimeout(() => setOptionSaveSuccess(false), 1500);
      reload();
    } catch (error) {
      const cleanup = await removeUploads(uploaded);
      setOptionError(getErrorMessage(error) + cleanup);
    } finally {
      window.setTimeout(() => setIsSavingOption(false), 180);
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
    const uploaded: CloudinaryAsset[] = [];
    let createdId: string | null = null;

    try {
      const serviceImageUrl = await uploadImage(draft.image, uploaded);
      const optionRows = [];
      for (const option of draft.options) {
        optionRows.push({
          name: option.name.trim(),
          description: option.description.trim() || null,
          price: toPrice(option.price),
          image_url: await uploadImage(option.image, uploaded),
        });
      }

      const { data: service, error: serviceError } = await supabase
        .from("services")
        .insert({
          project_id: projectId,
          service_name: draft.name.trim(),
          category: draft.category.trim(),
          description: draft.description.trim() || null,
          price: toPrice(draft.price),
          image_url: serviceImageUrl,
        })
        .select("id")
        .single();
      if (serviceError) throw serviceError;
      createdId = service.id;

      if (optionRows.length > 0) {
        const { error } = await supabase
          .from("service_sub")
          .insert(optionRows.map((option) => ({ ...option, service_id: service.id })));
        if (error) throw error;
      }

      setNotice(`${draft.name.trim()} was added.`);
      setOpenId(service.id);
      setQuery("");
      setSaveSuccess(true);
      window.setTimeout(() => setIsAdding(false), 180);
      reload();
    } catch (error) {
      let message = getErrorMessage(error);

      if (createdId) {
        const { error: optionsError } = await supabase
          .from("service_sub").delete().eq("service_id", createdId);
        if (optionsError) {
          message += ` Could not remove incomplete sub-services: ${optionsError.message}`;
        }
        const { error: rowError } = await supabase
          .from("services").delete().eq("id", createdId).eq("project_id", projectId);
        if (rowError) message += ` Could not remove the incomplete service: ${rowError.message}`;
      }

      setFormError(message + (await removeUploads(uploaded)));
    } finally {
      window.setTimeout(() => setIsSaving(false), 180);
    }
  };

  if (project.status === "idle" || project.status === "loading") {
    return (
      <main role="status" className="mx-auto w-full max-w-3xl py-10 text-sm text-slate-500">
        Loading your business…
      </main>
    );
  }

  if (project.status === "error" || !project.data) {
    return (
      <main className="mx-auto w-full max-w-3xl py-10 text-sm text-rose-600">
        {project.error ?? "No business project is linked to this account."}
      </main>
    );
  }

  const term = query.trim().toLowerCase();
  const visible = services.filter((s) =>
    [s.service_name, s.category, ...s.options.map((o) => o.name)]
      .join(" ")
      .toLowerCase()
      .includes(term),
  );

  return (
    <>
      <main className="mx-auto w-full max-w-3xl py-6 sm:py-9">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-950 dark:text-white">Services</h1>
            <p className="mt-1 text-sm text-slate-500">What customers can book or queue for.</p>
          </div>
          <button type="button" onClick={beginAdding} className={primaryButtonClass}>
            <Plus size={17} /> New service
          </button>
        </header>

        <div className="relative mb-4 mt-4">
          <Search size={16} className="absolute left-3.5 top-1/2 mt-1 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search services or sub-services"
            aria-label="Search services"
            className={`${inputClass} h-11 pl-10`}
          />
        </div>

        {notice && (
          <p role="status" className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
            {notice}
          </p>
        )}

        {listStatus === "loading" && services.length === 0 ? (
          <div role="status" aria-label="Loading services" className="space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : listStatus === "error" ? (
          <div className="py-6 text-center">
            <p className="text-sm text-rose-600">Could not load services: {listError}</p>
            <button type="button" onClick={reload} className={`${secondaryButtonClass} mt-4`}>
              Try again
            </button>
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 py-12 text-center text-sm text-slate-500 dark:border-slate-700">
            {services.length === 0 ? "No services yet. Create your first one." : "No match found."}
          </div>
        ) : (
          <ul className="space-y-3">
            {visible.map((service) => {
              const open = openId === service.id;
              const count = service.options.length;
              return (
                <li key={service.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#111C2E]">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? null : service.id)}
                    className="flex w-full items-center gap-3 p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <Thumb url={service.image_url} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-slate-900 dark:text-white">
                        {service.service_name}
                      </span>
                      <span className="block truncate text-xs text-slate-500">
                        {service.category} · {count} sub-service{count === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">
                      {formatPrice(service.price)}
                    </span>
                    <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform duration-300 ${open ? "rotate-180" : ""}`} />
                  </button>

                  <div className={`grid transition-all duration-300 ${open ? "visible grid-rows-[1fr]" : "invisible grid-rows-[0fr]"}`}>
                    <div className="overflow-hidden">
                      <div className="border-t border-slate-100 p-4 dark:border-slate-800">
                        {service.description && (
                          <p className="mb-3 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300">
                            {service.description}
                          </p>
                        )}
                        <ul className="ml-2 border-l-2 border-blue-100 pl-4 dark:border-blue-500/20">
                          {service.options.map((option) => (
                            <li key={option.id} className="flex items-center gap-3 py-2">
                              <Thumb url={option.image_url} small />
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium text-slate-900 dark:text-white">
                                  {option.name}
                                </span>
                                {option.description && (
                                  <span className="block text-xs text-slate-500">{option.description}</span>
                                )}
                              </span>
                              <span className="text-sm font-semibold text-blue-700 dark:text-blue-300">
                                {formatPrice(option.price)}
                              </span>
                            </li>
                          ))}
                        </ul>
                        <button
                          type="button"
                          onClick={(event) => openOptionPanel(service, event)}
                          className={`${secondaryButtonClass} mt-3 w-full border-dashed`}
                        >
                          <Plus size={15} /> Add sub-service
                        </button>
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </main>

      {isAdding && (
        <SidePanel
          title="New service"
          description={step === 0 ? "Step 1 of 2: Service details" : "Step 2 of 2: Sub-services (optional)"}
          onClose={closeAddPanel}
          origin={addPanelOrigin}
        >
          <div className="mb-5 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
            <div className={`h-full rounded-full bg-blue-600 transition-all duration-300 ${step === 0 ? "w-1/2" : "w-full"}`} />
          </div>

          {step === 0 ? (
            <div className="space-y-5">
              <FormField label="Service name" value={draft.name} onChange={(name) => updateDraft({ name })} placeholder="e.g. Phone repair" required />
              <CategoryField value={draft.category} onChange={(category) => updateDraft({ category })} />
              <FormField label="Starting price (GHS)" value={draft.price} onChange={(price) => updateDraft({ price })} placeholder="Optional" type="number" />
              <FormField label="Description" value={draft.description} onChange={(description) => updateDraft({ description })} placeholder="What is included?" multiline />
              <ImageField file={draft.image} onChange={(image) => updateDraft({ image })} label="Add service image" />
            </div>
          ) : (
            <div className="space-y-3">
              {draft.options.map((option, index) => (
                <div key={option.key} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Sub-service {index + 1}</h3>
                    <button type="button" onClick={() => removeOption(option.key)} aria-label={`Remove sub-service ${index + 1}`} className="p-2 text-slate-400 hover:text-rose-600">
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <FormField label="Name" value={option.name} onChange={(name) => updateOption(option.key, { name })} placeholder="e.g. Screen replacement" required />
                  <FormField label="Price (GHS)" value={option.price} onChange={(price) => updateOption(option.key, { price })} placeholder="Optional" type="number" />
                  <details>
                    <summary className="cursor-pointer text-sm font-medium text-blue-600">Description and photo</summary>
                    <div className="mt-3 space-y-3">
                      <FormField label="Description" value={option.description} onChange={(description) => updateOption(option.key, { description })} placeholder="Optional" multiline />
                      <ImageField file={option.image} onChange={(image) => updateOption(option.key, { image })} label="Add sub-service image" />
                    </div>
                  </details>
                </div>
              ))}
              <button type="button" onClick={addOption} className={`${secondaryButtonClass} w-full border-dashed`}>
                <Plus size={16} /> Add sub-service
              </button>
            </div>
          )}

          {formError && <p role="alert" className="mt-4 text-sm text-rose-600">{formError}</p>}

          <div className={footerClass}>
            <button
              type="button"
              disabled={isSaving}
              className={secondaryButtonClass}
              onClick={() => {
                setFormError("");
                if (step === 0) closeAddPanel();
                else setStep(0);
              }}
            >
              <ArrowLeft size={16} /> {step === 0 ? "Cancel" : "Back"}
            </button>
            {step === 0 ? (
              <button type="button" className={primaryButtonClass} onClick={() => validateStep() && setStep(1)}>
                Continue <ArrowRight size={16} />
              </button>
            ) : (
              <button type="button" disabled={isSaving} className={primaryButtonClass} onClick={() => void addService()}>
                {saveSuccess ? (
                  <Check size={16} className="scale-110 transition-transform duration-150" />
                ) : isSaving ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Check size={16} />
                )}
                {saveSuccess ? "Saved" : isSaving ? "Saving…" : "Save service"}
              </button>
            )}
          </div>
        </SidePanel>
      )}

      {optionService && (
        <SidePanel
          title="Add sub-service"
          description={`Under ${optionService.service_name}`}
          onClose={closeOptionPanel}
          origin={optionPanelOrigin}
        >
          <form onSubmit={addServiceOption} className="space-y-5">
            <FormField label="Name" value={optionDraft.name} onChange={(name) => setOptionDraft((c) => ({ ...c, name }))} placeholder="e.g. Battery replacement" required />
            <FormField label="Price (GHS)" value={optionDraft.price} onChange={(price) => setOptionDraft((c) => ({ ...c, price }))} placeholder="Optional" type="number" />
            <FormField label="Description" value={optionDraft.description} onChange={(description) => setOptionDraft((c) => ({ ...c, description }))} placeholder="Optional" multiline />
            <ImageField file={optionDraft.image} onChange={(image) => setOptionDraft((c) => ({ ...c, image }))} label="Add sub-service image" />
            {optionError && <p role="alert" className="text-sm text-rose-600">{optionError}</p>}
            {optionNotice && <p role="status" className="text-sm text-emerald-600">{optionNotice}</p>}
            <div className={footerClass}>
              <button type="button" onClick={closeOptionPanel} disabled={isSavingOption} className={secondaryButtonClass}>
                Done
              </button>
              <button type="submit" disabled={isSavingOption} className={primaryButtonClass}>
                {optionSaveSuccess ? (
                  <Check size={16} className="scale-110 transition-transform duration-150" />
                ) : isSavingOption ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Plus size={16} />
                )}
                {optionSaveSuccess ? "Added" : isSavingOption ? "Adding…" : "Add sub-service"}
              </button>
            </div>
          </form>
        </SidePanel>
      )}

      {errorToast && (
        <div
          role="alert"
          className="fixed bottom-5 left-1/2 z-[200] w-[calc(100%-32px)] max-w-md -translate-x-1/2 rounded-2xl border border-rose-200 bg-white px-4 py-3 text-sm font-medium text-rose-700 shadow-2xl transition-all duration-150 dark:border-rose-500/30 dark:bg-[#111827] dark:text-rose-300"
        >
          <div className="flex items-start gap-3">
            <span className="mt-0.5 h-2 w-2 shrink-0 rounded-full bg-rose-500" />
            <p className="leading-5">{errorToast}</p>
          </div>
        </div>
      )}
    </>
  );
}