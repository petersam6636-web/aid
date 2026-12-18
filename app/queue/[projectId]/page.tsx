import { Suspense } from "react";
import ProjectDetails, {
  ProjectDetailsSkeleton,
} from "@/components/nearby/ProjectDetails";

type QueueBusinessPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function QueueBusinessPage({ params }: QueueBusinessPageProps) {
  return (
    <Suspense fallback={<ProjectDetailsSkeleton />}>
      <QueueBusinessPageContent params={params} />
    </Suspense>
  );
}

async function QueueBusinessPageContent({ params }: QueueBusinessPageProps) {
  const { projectId } = await params;
  return <ProjectDetails key={projectId} projectId={projectId} />;
}
