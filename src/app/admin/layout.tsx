import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./admin.css";

export const metadata: Metadata = {
  title: "ผู้ดูแล อาชีพแห่งอนาคต",
  robots: { index: false, follow: false },
};

/** Staff screens, unlike the kiosk, may be zoomed. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function AdminLayout({ children }: { children: ReactNode }) {
  return <div className="adm">{children}</div>;
}
