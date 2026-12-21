import ProjectDetailsRoute from "@/components/nearby/ProjectDetailsRoute";

type RegisterCustomerPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function RegisterCustomerPage({
  params,
}: RegisterCustomerPageProps) {
  return <ProjectDetailsRoute params={params} />;
}
