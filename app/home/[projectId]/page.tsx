import ProjectDetails from "@/components/nearby/ProjectDetails";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { projectId } = await params;
  return <ProjectDetails projectId={projectId} />;
}
