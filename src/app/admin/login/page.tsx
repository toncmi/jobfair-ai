import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/admin/LoginForm";
import { ADMIN_COOKIE, adminForToken } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const STATIONS = ["photo", "business", "interview", "human"];

export default async function LoginPage() {
  if (await adminForToken((await cookies()).get(ADMIN_COOKIE)?.value)) redirect("/admin");

  return (
    <main className="adm-login">
      {STATIONS.map((station) => (
        <i key={station} data-station={station} aria-hidden="true" />
      ))}
      <div className="adm-login__body">
        <h1>ผู้ดูแลระบบ</h1>
        <p>อาชีพแห่งอนาคต ดูสถานะทั้ง 4 สถานี ตั้งค่า และแก้เนื้อหา</p>
        <LoginForm />
      </div>
    </main>
  );
}
