import { PROJECT_DAYS } from "./ProjectDetails.types";
import type { ProjectDetailsFormData } from "./ProjectDetails.types";

interface Props {
  data: ProjectDetailsFormData;
}

function ReviewRow({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 py-3 dark:border-slate-700">

      <span className="shrink-0 text-[10px] font-medium text-slate-400">
        {label}
      </span>

      <span className="break-words text-right text-[11px] font-semibold text-slate-700 dark:text-slate-200">
        {value || "Not provided"}
      </span>

    </div>
  );
}

export default function ReviewSubmitStep({
  data,
}: Props) {
  const activeDays = PROJECT_DAYS.filter(
    (day) => data.working_hours[day.key].is_open
  );

  return (
    <div className="space-y-5">

      {/* Business information */}
      <section className="rounded-xl border border-slate-100 p-4 dark:border-slate-700">

        <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
          Business Information
        </h3>

        <ReviewRow
          label="Business Name"
          value={data.business_name}
        />

        <ReviewRow
          label="Category"
          value={data.category}
        />

        <ReviewRow
          label="Description"
          value={data.description}
        />

      </section>

      {/* Location */}
      <section className="rounded-xl border border-slate-100 p-4 dark:border-slate-700">

        <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
          Business Location
        </h3>

        <ReviewRow
          label="Country"
          value={data.country}
        />

        <ReviewRow
          label="City"
          value={data.city}
        />

        <ReviewRow
          label="Town"
          value={data.town}
        />

        <ReviewRow
          label="Village"
          value={data.village}
        />

        <ReviewRow
          label="Suburb"
          value={data.suburb}
        />

      </section>

      {/* Working hours */}
      <section className="rounded-xl border border-slate-100 p-4 dark:border-slate-700">

        <h3 className="mb-2 text-xs font-bold text-slate-800 dark:text-slate-200">
          Working Hours
        </h3>

        {activeDays.length === 0 ? (
          <p className="py-3 text-[11px] text-slate-400">
            No working days selected.
          </p>
        ) : (
          activeDays.map((day) => {
            const hours = data.working_hours[day.key];

            return (
              <ReviewRow
                key={day.key}
                label={day.label}
                value={`${hours.open} – ${hours.close}`}
              />
            );
          })
        )}

      </section>

      {/* Hidden coordinate reminder */}
      <p className="text-center text-[10px] leading-5 text-slate-400">
        Location coordinates will be saved automatically when available.
      </p>

    </div>
  );
}