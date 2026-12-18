import { Suspense } from "react";
import ProjectDetails, { ProjectDetailsSkeleton } from "./ProjectDetails";

type ProjectDetailsRouteProps = {
  params: Promise<{ projectId: string }>;
};

async function ProjectDetailsContent({ params }: ProjectDetailsRouteProps) {
  const { projectId } = await params;
  return <ProjectDetails key={projectId} projectId={projectId} />;
}

export default function ProjectDetailsRoute({
  params,
}: ProjectDetailsRouteProps) {
  return (
    <Suspense fallback={<ProjectDetailsSkeleton />}>
      <ProjectDetailsContent params={params} />
    </Suspense>
  );
}
