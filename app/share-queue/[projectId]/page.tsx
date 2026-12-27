import { Suspense } from "react";
import ShareQueueBoard from "@/components/queue/ShareQueueBoard";
import LoadingState from "@/components/ui/LoadingState";

type ShareQueuePageProps = {
  params: Promise<{ projectId: string }>;
};

async function ShareQueueContent({ params }: ShareQueuePageProps) {
  const { projectId } = await params;
  let decodedProjectId = projectId;
  try {
    decodedProjectId = decodeURIComponent(projectId);
  } catch {
    decodedProjectId = projectId;
  }
  return <ShareQueueBoard projectId={decodedProjectId.trim()} />;
}

export default function ShareQueuePage({ params }: ShareQueuePageProps) {
  return (
    <Suspense
      fallback={
        <LoadingState
          variant="fullscreen"
          label="Loading queue display"
          description="Connecting to live waiting list…"
          className="min-h-dvh"
        />
      }
    >
      <ShareQueueContent params={params} />
    </Suspense>
  );
}
