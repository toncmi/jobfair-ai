import { WelcomePreview } from "@/components/kiosk/WelcomePreview";

/** Local visual preview of the kiosk welcome screen; start is intentionally inert. */
export default function PreviewPage() {
  return (
    <div data-station="photo" style={{ height: "100dvh", overflow: "hidden", background: "var(--station)" }}>
      <WelcomePreview />
    </div>
  );
}
