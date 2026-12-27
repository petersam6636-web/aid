import LoadingState from "@/components/ui/LoadingState";

export default function AppLoading() {
  return (
    <LoadingState
      variant="fullscreen"
      label="Loading Buzaid"
      description="Preparing your page…"
    />
  );
}
