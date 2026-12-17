import { ShieldCheck } from "lucide-react";

export default function ProjectDetailsFooter() {
  return (
    <div className="flex items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/70 px-4 py-4 dark:border-slate-700 dark:bg-slate-900/50">

      <ShieldCheck
        size={16}
        className="shrink-0 text-blue-600"
      />

      <p className="text-center text-[10px] leading-5 text-slate-500 dark:text-slate-400">
        Submitting saves your business details to the project. This form does not change your account role.
      </p>

    </div>
  );
}