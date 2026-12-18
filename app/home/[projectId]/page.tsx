import ProjectDetailsRoute from "@/components/nearby/ProjectDetailsRoute";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function ProjectPage({ params }: ProjectPageProps) {
  return <ProjectDetailsRoute params={params} />;
}
