import { PROJECT_DAYS } from "./ProjectDetails.types";
import type {
  ProjectDayKey,
  ProjectWorkingHours,
} from "./ProjectDetails.types";

interface Props {
  workingHours: ProjectWorkingHours;
  onChange: (
    day: ProjectDayKey,
    field: "is_open" | "open" | "close",
    value: boolean | string,
  ) => void;
}

export default function WorkingHoursStep({
  workingHours,
  onChange,
}: Props) {
  return (
    <div className="space-y-3">
      {PROJECT_DAYS.map(({ key, label }) => {
        const day = workingHours[key];

        return (
          <section
            key={key}
            className="rounded-xl border border-slate-200 p-3 dark:border-slate-700"
          >
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {label}
              </span>
              <span className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                {day.is_open ? "Open" : "Closed"}
                <input
                  type="checkbox"
                  checked={day.is_open}
                  onChange={(event) =>
                    onChange(key, "is_open", event.target.checked)
                  }
                  className="h-4 w-4 rounded border-slate-300 accent-blue-600 focus:ring-blue-500 dark:border-slate-600"
                />
              </span>
            </label>

            {day.is_open && (
              <div className="mt-3 grid grid-cols-2 gap-3">
                <label className="space-y-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Opens
                  <input
                    type="time"
                    value={day.open}
                    onChange={(event) =>
                      onChange(key, "open", event.target.value)
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-500/20"
                  />
                </label>
                <label className="space-y-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Closes
                  <input
                    type="time"
                    value={day.close}
                    onChange={(event) =>
                      onChange(key, "close", event.target.value)
                    }
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-blue-500/20"
                  />
                </label>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}