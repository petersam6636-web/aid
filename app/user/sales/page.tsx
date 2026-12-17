"use client";

import BusinessFinanceDashboard from "@/components/finance/BusinessFinanceDashboard";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";

export default function UserSalesPage() {
  const { project } = useUserWorkspace();

  if (project.status === "idle" || project.status === "loading") {
    return (
      <div className="flex min-h-64 items-center justify-center">
        <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
          Loading your business finances...
        </p>
      </div>
    );
  }

  if (project.status === "error" || !project.data) {
    return (
      <div
        role="alert"
        className="mx-auto mt-8 max-w-2xl rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
      >
        {project.error ?? "Your business project could not be loaded."}
      </div>
    );
  }

  return <BusinessFinanceDashboard projectId={project.data.id} />;
}
