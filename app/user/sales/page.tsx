"use client";

import BusinessFinanceDashboard from "@/components/finance/BusinessFinanceDashboard";
import { ErrorState } from "@/components/ui/ErrorState";
import LoadingState from "@/components/ui/LoadingState";
import { useUserWorkspace } from "@/components/UserWorkspaceProvider";

export default function UserSalesPage() {
  const { project, loadProject } = useUserWorkspace();

  if (project.status === "idle" || project.status === "loading") {
    return (
      <LoadingState
        variant="section"
        label="Loading your business finances"
        description="Fetching sales, income and expenses…"
        className="min-h-[60vh]"
      />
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
