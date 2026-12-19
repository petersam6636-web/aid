import QRCodeServeForm from "./QRCodeServeForm";

export default async function QRCodeServePage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return <QRCodeServeForm projectId={projectId} />;
}
