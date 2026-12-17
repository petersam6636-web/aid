"use client";

import type {
  DetailsField,
  ProjectDetailsFormData,
} from "./ProjectDetails.types";

interface Props {
  data: ProjectDetailsFormData;

  onChange: (
    field: DetailsField,
    value: string
  ) => void;
}

const inputClass =
  "h-11 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-500/20";

export default function DetailsStep({
  data,
  onChange,
}: Props) {
  const fields: {
    key: DetailsField;
    label: string;
    placeholder: string;
  }[] = [
    {
      key: "town",
      label: "Town",
      placeholder: "Enter town",
    },
    {
      key: "village",
      label: "Village",
      placeholder: "Enter village",
    },
    {
      key: "suburb",
      label: "Suburb",
      placeholder: "Enter suburb",
    },
  ];

  return (
    <div className="space-y-5">

      <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 dark:border-blue-500/20 dark:bg-blue-500/5">

        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          Complete Your Business Address
        </p>

        <p className="mt-1 text-[10px] leading-5 text-slate-500 dark:text-slate-400">
          Add the local area where customers can find your business. These details can be edited.
        </p>

      </div>

      {fields.map((field) => (
        <div key={field.key}>

          <label
            htmlFor={field.key}
            className="mb-2 block text-[11px] font-semibold text-slate-800 dark:text-slate-200"
          >
            {field.label}
          </label>

          <input
            id={field.key}
            type="text"
            value={data[field.key]}
            onChange={(e) =>
              onChange(field.key, e.target.value)
            }
            placeholder={field.placeholder}
            autoComplete="off"
            className={inputClass}
          />

        </div>
      ))}

    </div>
  );
}