import LoadingState from "@/components/ui/LoadingState";

export default function UserWorkspaceLoading() {
  return (
    <LoadingState
      variant="section"
      label="Loading your workspace"
      description="Getting your business tools ready…"
      className="min-h-[70vh]"
    />
  );
}
