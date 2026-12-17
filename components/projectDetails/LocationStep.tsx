"use client";

import {
  CheckCircle2,
  LocateFixed,
  LoaderCircle,
  MapPin,
} from "lucide-react";

import type {
  LocationField,
  LocationStatus,
  ProjectDetailsFormData,
} from "./ProjectDetails.types";

interface Props {
  data: ProjectDetailsFormData;
  status: LocationStatus;
  message: string;

  onDetectLocation: () => void;

  onChange: (
    field: LocationField,
    value: string
  ) => void;
}

const inputClass =
  "h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-500/20";

export default function LocationStep({
  data,
  status,
  message,
  onDetectLocation,
  onChange,
}: Props) {
  return (
    <div className="space-y-6">

      {/* Location detection */}
      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-500/20 dark:bg-blue-500/5">

        <div className="flex items-center gap-3">

          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-blue-600 dark:bg-slate-800 dark:text-blue-300">

            {status === "loading" ? (
              <LoaderCircle
                size={19}
                className="animate-spin"
              />
            ) : status === "success" ? (
              <CheckCircle2 size={19} />
            ) : (
              <MapPin size={19} />
            )}

          </div>

          <div className="min-w-0 flex-1">

            <h3 className="text-xs font-bold text-slate-800 dark:text-slate-200">
              {status === "success"
                ? "Location Detected"
                : status === "loading"
                  ? "Finding Your Location"
                  : "Find Your Location"}
            </h3>

            <p className="mt-1 text-[10px] leading-4 text-slate-500 dark:text-slate-400">
              Automatically fill your country and city using your device location.
            </p>

          </div>

        </div>

        <button
          type="button"
          disabled={status === "loading"}
          onClick={onDetectLocation}
          className="mt-4 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
        >

          {status === "loading" ? (
            <>
              <LoaderCircle size={15} className="animate-spin" />
              Detecting Location...
            </>
          ) : (
            <>
              <LocateFixed size={15} />
              Use My Current Location
            </>
          )}

        </button>

        {message && (
          <div
            role="status"
            className={`mt-3 rounded-lg p-3 text-[10px] leading-5 ${
              status === "error"
                ? "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300"
                : status === "partial"
                  ? "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"
                  : "bg-white text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            {message}
          </div>
        )}

      </div>

      {/* Country */}
      <div>

        <label
          htmlFor="project_country"
          className="mb-2 block text-[11px] font-semibold text-slate-800 dark:text-slate-200"
        >
          Country
        </label>

        <input
          id="project_country"
          type="text"
          value={data.country}
          onChange={(e) =>
            onChange("country", e.target.value)
          }
          placeholder="Enter country"
          autoComplete="country-name"
          className={inputClass}
        />

      </div>

      {/* City */}
      <div>

        <label
          htmlFor="project_city"
          className="mb-2 block text-[11px] font-semibold text-slate-800 dark:text-slate-200"
        >
          City
        </label>

        <input
          id="project_city"
          type="text"
          value={data.city}
          onChange={(e) =>
            onChange("city", e.target.value)
          }
          placeholder="Enter city"
          autoComplete="address-level2"
          className={inputClass}
        />

      </div>

      <p className="text-center text-[10px] leading-5 text-slate-400">
        Address information provided by{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
          className="font-medium text-blue-600 hover:underline"
        >
          OpenStreetMap contributors
        </a>
      </p>

    </div>
  );
}