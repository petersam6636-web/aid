import { Suspense } from "react";
import LoadingState from "@/components/ui/LoadingState";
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
    <LoadingState
      variant="fullscreen"
      label="Loading verification"
      description="Preparing QR check-in…"
      className="min-h-dvh"
    />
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
