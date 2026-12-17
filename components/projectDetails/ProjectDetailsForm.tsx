
"use client";

import { useMemo, useState } from "react";

import { createBrowserClient } from "@supabase/ssr";
import type { Database } from "@/types";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  LoaderCircle,
} from "lucide-react";

import ProjectDetailsHeader from "./ProjectDetailsHeader";
import ProjectDetailsProgress from "./ProjectDetailsProgress";
import ProjectDetailsFooter from "./ProjectDetailsFooter";
import ProjectLocationPermission from "./ProjectLocationPermission";

import BasicInformationStep from "./BasicInformationStep";
import LocationStep from "./LocationStep";
import DetailsStep from "./DetailsStep";
import WorkingHoursStep from "./WorkingHoursStep";
import ReviewSubmitStep from "./ReviewSubmitStep";
import ProjectSuccess from "./ProjectSuccess";

import type {
  BasicInformationField,
  DetailsField,
  LocationField,
  LocationStatus,
  ProjectDayKey,
  ProjectDetailsFormData,
  ProjectDetailsFormProps,
  ProjectDetailsSubmission,
} from "./ProjectDetails.types";

import {
  createInitialProjectData,
  getBrowserLocation,
  getLocationError,
  getOpenStreetMapAddress,
} from "./ProjectDetails.utils";

export default function ProjectDetailsForm({
  userId,
  onSubmitProject,
}: ProjectDetailsFormProps) {

  // =====================================
  // SUPABASE CLIENT
  // =====================================

  const supabase = useMemo(
    () =>
      createBrowserClient<Database>(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      ),
    []
  );

  // =====================================
  // FORM STATE
  // =====================================

  const [formData, setFormData] =
    useState<ProjectDetailsFormData>(
      createInitialProjectData
    );

  const [currentStep, setCurrentStep] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isCompleted, setIsCompleted] = useState(false);

  // =====================================
  // ERROR STATE
  // =====================================

  const [stepError, setStepError] = useState("");

  const [submitError, setSubmitError] = useState("");

  // =====================================
  // LOCATION STATE
  // =====================================

  const [showLocationPermission, setShowLocationPermission] =
    useState(true);

  const [locationStatus, setLocationStatus] =
    useState<LocationStatus>("idle");

  const [locationMessage, setLocationMessage] =
    useState("");

  // =====================================
  // BASIC INFORMATION
  // =====================================

  const updateBasicInformation = (
    field: BasicInformationField,
    value: string
  ) => {
    setFormData((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  // =====================================
  // LOCATION
  // =====================================

  const updateLocation = (
    field: LocationField,
    value: string
  ) => {
    setFormData((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  // =====================================
  // ADDITIONAL LOCATION DETAILS
  // =====================================

  const updateDetails = (
    field: DetailsField,
    value: string
  ) => {
    setFormData((previous) => ({
      ...previous,
      [field]: value,
    }));
  };

  // =====================================
  // WORKING HOURS
  // =====================================

  const updateWorkingHours = (
    day: ProjectDayKey,
    field: "is_open" | "open" | "close",
    value: boolean | string
  ) => {
    setFormData((previous) => {
      const currentDay = previous.working_hours[day];

      const updatedDay =
        field === "is_open"
          ? {
              ...currentDay,
              is_open: Boolean(value),
            }
          : field === "open"
            ? {
                ...currentDay,
                open: String(value),
              }
            : {
                ...currentDay,
                close: String(value),
              };

      return {
        ...previous,

        working_hours: {
          ...previous.working_hours,
          [day]: updatedDay,
        },
      };
    });
  };

  // =====================================
  // GET CURRENT LOCATION
  // =====================================

  const requestLocation = async () => {
    if (locationStatus === "loading") return;

    setLocationStatus("loading");
    setLocationMessage("");
    setShowLocationPermission(false);

    try {
      // Get coordinates from browser.
      const position = await getBrowserLocation();

      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;

      // Save coordinates in background state.
      // Never render them as form inputs.

      setFormData((previous) => ({
        ...previous,
        latitude,
        longitude,
      }));

      // Reverse geocode using OpenStreetMap.
      try {
        const result = await getOpenStreetMapAddress(
          latitude,
          longitude
        );

        const allAddressValues = [
          result.location.country,
          result.location.city,
          result.details.town,
          result.details.village,
          result.details.suburb,
        ];

        const hasAddress = allAddressValues.some(
          (value) => Boolean(value.trim())
        );

        setFormData((previous) => ({
          ...previous,
          ...result.location,
          ...result.details,
          latitude,
          longitude,
        }));

        if (hasAddress) {
          setLocationStatus("success");

          setLocationMessage(
            "Your location was detected successfully. We filled in the available address details."
          );
        } else {
          setLocationStatus("partial");

          setLocationMessage(
            "Your coordinates were captured, but no address details were returned. Please enter your address manually."
          );
        }

      } catch (error) {
        setLocationStatus("partial");

        setLocationMessage(
          error instanceof Error && error.message
            ? `Coordinates captured, but address lookup failed: ${error.message}`
            : "Your coordinates were captured, but we could not retrieve your address."
        );
      }

    } catch (error) {
      setLocationStatus("error");

      setLocationMessage(getLocationError(error));
    }
  };

  // =====================================
  // VALIDATE CURRENT STEP
  // =====================================

  const validateStep = (): boolean => {
    setStepError("");

    // Basic Information
    if (currentStep === 0) {
      if (!formData.business_logo) {
        setStepError("Please upload your business logo.");
        return false;
      }

      const supportedLogoTypes = [
        "image/jpeg",
        "image/png",
        "image/webp",
      ];
      if (!supportedLogoTypes.includes(formData.business_logo.type)) {
        setStepError("Please choose a JPG, PNG, or WebP image.");
        return false;
      }

      if (formData.business_logo.size > 5 * 1024 * 1024) {
        setStepError("Your business logo must be 5 MB or smaller.");
        return false;
      }

      if (!formData.business_name.trim()) {
        setStepError("Please enter your business name.");
        return false;
      }

      if (!formData.category.trim()) {
        setStepError("Please enter your business category.");
        return false;
      }
    }

    // Working Hours
    if (currentStep === 3) {
      for (const day of Object.values(
        formData.working_hours
      )) {
        if (!day.is_open) continue;

        if (!day.open || !day.close) {
          setStepError(
            "Please provide both opening and closing times for every open day."
          );

          return false;
        }

        if (day.close <= day.open) {
          setStepError(
            "Closing time must be later than opening time. Please check your working hours."
          );

          return false;
        }
      }
    }

    return true;
  };

  // =====================================
  // NEXT
  // =====================================

  const handleNext = () => {
    if (!validateStep()) return;

    setCurrentStep((previous) =>
      Math.min(previous + 1, 4)
    );
  };

  // =====================================
  // BACK
  // =====================================

  const handleBack = () => {
    setStepError("");
    setSubmitError("");

    setCurrentStep((previous) =>
      Math.max(previous - 1, 0)
    );
  };

  // =====================================
  // STEP SELECTION
  // =====================================

  const handleStepSelect = (step: number) => {
    if (step >= currentStep || isSubmitting) return;

    setStepError("");
    setSubmitError("");
    setCurrentStep(step);
  };

  // =====================================
  // SUBMIT PROJECT AND UPDATE ROLE
  // =====================================

  const handleSubmit = async () => {
    if (isSubmitting) return;

    if (!userId) {
      setSubmitError(
        "Your account could not be identified. Please sign in again."
      );

      return;
    }

    setIsSubmitting(true);
    setSubmitError("");

    const logoFile = formData.business_logo;
    if (!logoFile) {
      setIsSubmitting(false);
      setSubmitError("Please upload your business logo.");
      return;
    }

    const logoExtensionByType: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
    };
    const logoPath = `${userId}/${crypto.randomUUID()}.${logoExtensionByType[logoFile.type]}`;

    const projectData: ProjectDetailsSubmission = {
      user_id: userId,

      business_name: formData.business_name.trim(),

      business_logo: logoPath,

      category: formData.category.trim(),

      description:
        formData.description.trim() || null,

      country:
        formData.country.trim() || null,

      city:
        formData.city.trim() || null,

      town:
        formData.town.trim() || null,

      village:
        formData.village.trim() || null,

      suburb:
        formData.suburb.trim() || null,

      latitude: formData.latitude,

      longitude: formData.longitude,

      working_hours: formData.working_hours,
    };

    try {
      const { error: uploadError } = await supabase.storage
        .from("attachments")
        .upload(logoPath, logoFile, {
          cacheControl: "3600",
          contentType: logoFile.type,
          upsert: false,
        });

      if (uploadError) {
        throw new Error(`Could not upload your business logo: ${uploadError.message}`);
      }

      // =================================
      // 1. SAVE PROJECT
      // =================================

      try {
        await onSubmitProject(projectData);
      } catch (error) {
        const { error: cleanupError } = await supabase.storage
          .from("attachments")
          .remove([logoPath]);

        if (cleanupError) {
          const submitMessage =
            error instanceof Error ? error.message : "Project creation failed.";
          throw new Error(
            `${submitMessage} The uploaded logo could not be removed: ${cleanupError.message}`,
          );
        }

        throw error;
      }

      // =================================
      // 2. UPDATE USER ROLE
      // =================================

      const { data: roleUpdated, error: roleError } =
        await supabase.rpc(
          "update_my_role_to_user"
        );

      if (roleError) {
        throw new Error(
          `Project saved, but your account role could not be updated: ${roleError.message}`
        );
      }

      if (roleUpdated !== true) {
        throw new Error(
          "Project saved, but your role update was not confirmed."
        );
      }

      // =================================
      // 3. COMPLETE REGISTRATION
      // =================================

      setIsCompleted(true);

    } catch (error) {

      setSubmitError(
        error instanceof Error
          ? error.message
          : "We could not complete your registration. Please try again."
      );

    } finally {
      setIsSubmitting(false);
    }
  };

  // =====================================
  // SUCCESS SCREEN
  // =====================================

  if (isCompleted) {
    return (
      <main className="flex min-h-[100svh] items-center justify-center bg-slate-50 p-2 pb-[calc(90px+env(safe-area-inset-bottom))] dark:bg-[#0B1220] md:px-6 md:pt-4 md:pb-[calc(90px+env(safe-area-inset-bottom))]">

        <div className="w-full max-w-lg overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-xl shadow-slate-200/50 dark:border-slate-700 dark:bg-[#111C2E] dark:shadow-black/20">

          <ProjectDetailsHeader />

          <ProjectSuccess
            businessName={formData.business_name}
            loginUserId={userId}
          />

        </div>

      </main>
    );
  }

  // =====================================
  // MAIN FORM
  // =====================================

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 p-2 dark:bg-[#0B1220] md:p-6">

      <div className="mb-6 w-full max-w-3xl overflow-hidden rounded-[24px] border border-slate-200 bg-white shadow-xl shadow-slate-200/50 dark:border-slate-700 dark:bg-[#111C2E] dark:shadow-black/20">

        {/* OPTION E HEADER */}
        <ProjectDetailsHeader />

        {/* FORM CONTENT */}
        <div className="p-2.5 pb-3 sm:px-5 sm:pb-5 sm:pt-0">

          {/* STEP PROGRESS */}
          <ProjectDetailsProgress
            currentStep={currentStep}
            onStepSelect={handleStepSelect}
          />

          {/* STEP FORM */}
          <div className="mx-auto mt-8 min-h-[330px] w-full max-w-xl">

            {currentStep === 0 && (
              <BasicInformationStep
                data={formData}
                onChange={updateBasicInformation}
                onLogoChange={(business_logo) => {
                  setFormData((previous) => ({
                    ...previous,
                    business_logo,
                  }));
                  setStepError("");
                }}
              />
            )}

            {currentStep === 1 && (
              <LocationStep
                data={formData}
                status={locationStatus}
                message={locationMessage}
                onDetectLocation={requestLocation}
                onChange={updateLocation}
              />
            )}

            {currentStep === 2 && (
              <DetailsStep
                data={formData}
                onChange={updateDetails}
              />
            )}

            {currentStep === 3 && (
              <WorkingHoursStep
                workingHours={formData.working_hours}
                onChange={updateWorkingHours}
              />
            )}

            {currentStep === 4 && (
              <ReviewSubmitStep
                data={formData}
              />
            )}

          </div>

          {/* ERRORS */}
          {stepError && (
            <p
              role="alert"
              className="mx-auto mt-4 max-w-xl rounded-lg bg-red-50 p-3 text-center text-[11px] leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300"
            >
              {stepError}
            </p>
          )}

          {submitError && (
            <p
              role="alert"
              className="mx-auto mt-4 max-w-xl rounded-lg bg-red-50 p-3 text-center text-[11px] leading-5 text-red-600 dark:bg-red-500/10 dark:text-red-300"
            >
              {submitError}
            </p>
          )}

          {/* NAVIGATION */}
          <div className="relative mx-auto mt-8 flex min-h-12 w-full max-w-xl items-center justify-center border-t border-slate-100 pt-6 dark:border-slate-700">

            {/* BACK */}
            {currentStep > 0 && (
              <button
                type="button"
                onClick={handleBack}
                disabled={isSubmitting}
                className="absolute left-0 flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 transition hover:text-blue-600 disabled:opacity-50 dark:text-slate-400"
              >
                <ArrowLeft size={14} />
                Back
              </button>
            )}

            {/* NEXT */}
            {currentStep < 4 ? (
              <button
                type="button"
                onClick={handleNext}
                className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-7 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-200 transition hover:bg-blue-700 active:scale-[0.98]"
              >
                Next Step
                <ArrowRight size={15} />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-7 py-2.5 text-xs font-semibold text-white shadow-sm shadow-blue-200 transition hover:bg-blue-700 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <LoaderCircle
                      size={15}
                      className="animate-spin"
                    />
                    Creating Project...
                  </>
                ) : (
                  <>
                    Create Project
                    <CheckCircle2 size={15} />
                  </>
                )}
              </button>
            )}

          </div>

        </div>

        {/* OPTION E FOOTER */}
        <ProjectDetailsFooter />

      </div>

      {/* LOCATION PERMISSION */}
      {showLocationPermission && (
        <ProjectLocationPermission
          onAllow={requestLocation}
          onSkip={() => setShowLocationPermission(false)}
        />
      )}

    </main>
  );
}
