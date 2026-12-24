"use client";

import { withBase } from "@/lib/base-path";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROLE_LABELS } from "@/lib/admin/labels";
import { adminFetch } from "./client";

type Role = keyof typeof ROLE_LABELS;

const TABS = [
  { href: "/admin", label: "ภาพรวม" },
  { href: "/admin/stations", label: "สถานี" },
  { href: "/admin/content", label: "เนื้อหา" },
  { href: "/admin/users", label: "ผู้ดูแล", owner: true },
  { href: "/admin/privacy", label: "ข้อมูลส่วนบุคคล", owner: true },
  { href: "/admin/audit", label: "บันทึก" },
];

export function AdminBar({ name, role }: { name: string; role: Role }) {
  const pathname = usePathname();

  async function signOut() {
    await adminFetch("/api/admin/logout", { body: {} }).catch(() => undefined);
    window.location.assign(withBase("/admin/login"));
  }

  return (
    <header className="adm-bar">
      <div className="adm-bar__brand">
        อาชีพแห่งอนาคต<span>ผู้ดูแล</span>
      </div>
      <nav className="adm-tabs" aria-label="ส่วนของระบบผู้ดูแล">
        {TABS.filter((tab) => !tab.owner || role === "OWNER").map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            className="adm-tab"
            aria-current={pathname === tab.href ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="adm-bar__who">
        <span>
          {name} ({ROLE_LABELS[role]})
        </span>
        <button type="button" onClick={() => void signOut()}>
          ออกจากระบบ
        </button>
      </div>
    </header>
  );
}
