import ProjectDetailsRoute from "@/components/nearby/ProjectDetailsRoute";

type QueueBusinessPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function QueueBusinessPage({ params }: QueueBusinessPageProps) {
  return <ProjectDetailsRoute params={params} />;
}
