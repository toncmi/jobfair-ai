import { notFound } from "next/navigation";
import { KioskApp } from "@/components/kiosk/KioskApp";
import { isActivityCode } from "@/lib/activities";

export default async function KioskPage({
  params,
}: {
  params: Promise<{ activity: string }>;
}) {
  const { activity } = await params;
  if (!isActivityCode(activity)) notFound();
  return <KioskApp code={activity} />;
}
