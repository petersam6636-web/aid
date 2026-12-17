import { Suspense } from "react";
import ProjectDetails from "@/components/nearby/ProjectDetails";

type ProjectPageProps = {
  params: Promise<{ projectId: string }>;
};

export default function ProjectPage({ params }: ProjectPageProps) {
  return (
    <Suspense
      fallback={
        <main
          role="status"
          className="mx-auto min-h-screen w-full max-w-5xl px-4 py-10 text-sm text-slate-500 dark:text-slate-400 sm:px-6"
        >
          Loading business details...
        </main>
      }
    >
      <ProjectPageContent params={params} />
    </Suspense>
  );
}

async function ProjectPageContent({ params }: ProjectPageProps) {
  const { projectId } = await params;
  return <ProjectDetails projectId={projectId} />;
}
