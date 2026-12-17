import { Suspense } from "react";
import ProjectDetails, {
  ProjectDetailsSkeleton,
} from "@/components/nearby/ProjectDetails";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function ProjectPage({ params }: ProjectPageProps) {
  return (
    <Suspense
      fallback={<ProjectDetailsSkeleton />}
    >
      <ProjectPageContent params={params} />
    </Suspense>
  );
}

async function ProjectPageContent({ params }: ProjectPageProps) {
  const { projectId } = await params;
  return <ProjectDetails key={projectId} projectId={projectId} />;
}
