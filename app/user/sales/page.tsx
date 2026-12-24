"use client";

import BusinessFinanceDashboard from "@/components/finance/BusinessFinanceDashboard";
import { ErrorState } from "@/components/ui/ErrorState";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";

export default function UserSalesPage() {
  const { project, loadProject } = useUserWorkspace();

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
      <ErrorState
        compact
        title="We couldn't load your finances"
        description={
          project.error ??
          "Your business information isn't available right now. Please try again."
        }
        onRetry={() => void loadProject(true)}
        retryLabel="Try again"
        homeHref="/user"
        homeLabel="Dashboard"
      />
    );
  }

  return <BusinessFinanceDashboard projectId={project.data.id} />;
}
