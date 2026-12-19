import { Suspense } from "react";
import QRCodeServeForm from "./QRCodeServeForm";

type QRCodeServePageProps = {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ id?: string | string[] }>;
};

async function QRCodeServePageContent({
  params,
  searchParams,
}: QRCodeServePageProps) {
  const [{ projectId }, query] = await Promise.all([params, searchParams]);
  const queueId = Array.isArray(query.id) ? query.id[0] ?? "" : query.id ?? "";
  return <QRCodeServeForm projectId={projectId} queueId={queueId} />;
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
  searchParams,
}: QRCodeServePageProps) {
  return (
    <Suspense fallback={<QRCodeServeFallback />}>
      <QRCodeServePageContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
