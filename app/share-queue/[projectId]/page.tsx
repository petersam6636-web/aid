import { Suspense } from "react";
import ShareQueueBoard from "@/components/queue/ShareQueueBoard";

type ShareQueuePageProps = {
  params: Promise<{ projectId: string }>;
};

async function ShareQueueContent({ params }: ShareQueuePageProps) {
  const { projectId } = await params;
  return <ShareQueueBoard projectId={projectId} />;
}

export default function ShareQueuePage({ params }: ShareQueuePageProps) {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 dark:bg-[#0B1220]">
          <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
            Loading queue display…
          </p>
        </main>
      }
    >
      <ShareQueueContent params={params} />
    </Suspense>
  );
}
