import { Suspense } from "react";
import QRCodeServeForm from "./QRCodeServeForm";

type QRCodeServePageProps = {
  params: Promise<{ projectId: string }>;
};

async function QRCodeServePageContent({ params }: QRCodeServePageProps) {
  const { projectId } = await params;
  return <QRCodeServeForm projectId={projectId} />;
}

function QRCodeServeFallback() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 px-4 dark:bg-[#0B1220]">
      <p role="status" className="text-sm text-slate-500 dark:text-slate-400">
        Loading verification…
      </p>
    </main>
  );
}

export default function QRCodeServePage({
  params,
}: QRCodeServePageProps) {
  return (
    <Suspense fallback={<QRCodeServeFallback />}>
      <QRCodeServePageContent params={params} />
    </Suspense>
  );
}
