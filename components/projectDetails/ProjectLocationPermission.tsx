import {
  Check,
  LocateFixed,
  MapPin,
  ShieldCheck,
  X,
} from "lucide-react";

interface Props {
  onAllow: () => void;
  onSkip: () => void;
}

export default function ProjectLocationPermission({
  onAllow,
  onSkip,
}: Props) {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/40 px-4 py-6 backdrop-blur-sm">

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-dialog-title"
        className="relative w-full max-w-[510px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-[#111C2E]"
      >

        {/* Accent */}
        <div className="h-1 w-full bg-gradient-to-r from-blue-700 to-sky-400" />

        <button
          type="button"
          onClick={onSkip}
          aria-label="Close location permission"
          className="absolute right-3 top-3 rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X size={17} />
        </button>

        <div className="flex flex-col items-center gap-5 p-6 sm:flex-row sm:items-center sm:gap-6 sm:p-7">

          {/* Illustration */}
          <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-500/10">

            <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">

              <MapPin size={34} strokeWidth={1.8} />

            </div>

          </div>

          {/* Content */}
          <div className="min-w-0 flex-1">

            <h2
              id="location-dialog-title"
              className="text-center text-base font-bold text-slate-900 dark:text-white sm:text-left"
            >
              Allow Location Access
            </h2>

            <p className="mt-2 text-center text-xs leading-5 text-slate-500 dark:text-slate-400 sm:text-left">
              We need access to your location to automatically
              find your country, city and local address details.
            </p>

            {/* Benefits */}
            <div className="mt-4 space-y-3">

              <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">

                <LocateFixed size={15} className="shrink-0 text-blue-600" />

                Get your current location

              </div>

              <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">

                <MapPin size={15} className="shrink-0 text-blue-600" />

                Automatically fill address fields

              </div>

              <div className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">

                <ShieldCheck size={15} className="shrink-0 text-blue-600" />

                Edit your address anytime

              </div>

            </div>

            {/* Actions */}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">

              <button
                type="button"
                onClick={onSkip}
                className="rounded-xl border border-slate-200 px-5 py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Not Now
              </button>

              <button
                type="button"
                onClick={onAllow}
                className="flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-blue-700"
              >
                <Check size={15} />
                Allow Location
              </button>

            </div>

          </div>

        </div>

        {/* Privacy footer */}
        <div className="flex justify-center border-t border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-900/50">

          <p className="flex items-center gap-2 text-[10px] text-slate-400">

            <ShieldCheck size={13} />

            Your location helps us complete your business address.

          </p>

        </div>

      </div>

    </div>
  );
}