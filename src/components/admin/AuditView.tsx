"use client";

import { useEffect, useState } from "react";
import { actionLabel, CONTENT_LABELS } from "@/lib/admin/labels";
import { adminFetch, errorText } from "./client";
import { formatDateTime } from "./format";

type Entry = {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: unknown;
  createdAt: string;
  admin: string | null;
};

const FIELD_LABELS: Record<string, string> = {
  enabled: "เปิดใช้งาน",
  maxGenerationsPerSession: "สร้างได้ต่อคน",
  idleSeconds: "เวลาเริ่มใหม่",
  warningSeconds: "เวลาเตือน",
  retentionHours: "เก็บผลงาน (ชั่วโมง)",
  budgetLimitUsd: "งบ (USD)",
  models: "โมเดล",
  nameTh: "ชื่อ",
  name: "ชื่อ",
  description: "คำอธิบาย",
  skills: "ทักษะ",
  promptHint: "คำแนะนำ AI",
  sortOrder: "ลำดับ",
  text: "คำถาม",
  position: "ตำแหน่ง",
  level: "ระดับ",
  voiceId: "รหัสเสียง",
  licenseNote: "หมายเหตุสิทธิ์",
  licenseVerified: "ยืนยันสิทธิ์",
  role: "สิทธิ์",
  disabled: "ปิดบัญชี",
};

function show(value: unknown) {
  if (value === null || value === undefined || value === "") return "ว่าง";
  if (value === true) return "ใช่";
  if (value === false) return "ไม่";
  if (Array.isArray(value)) return value.join(", ") || "ว่าง";
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, item]) => item);
    return entries.length ? entries.map(([key, item]) => `${key}: ${String(item)}`).join(", ") : "ค่าเริ่มต้น";
  }
  return String(value);
}

function Changes({ metadata }: { metadata: unknown }) {
  const changes = (metadata as { changes?: Record<string, { from: unknown; to: unknown }> } | null)?.changes;
  if (!changes) return null;
  return (
    <ul className="adm-audit-change">
      {Object.entries(changes).map(([key, change]) => (
        <li key={key}>
          <b>{FIELD_LABELS[key] ?? key}</b> {show(change.from)} เป็น {show(change.to)}
        </li>
      ))}
    </ul>
  );
}

const STATION_NUMBERS: Record<string, number> = { photo: 1, business: 2, interview: 3, human: 4 };

function target(entry: Entry) {
  if (entry.targetType === "kiosk") {
    return `สถานี ${STATION_NUMBERS[entry.targetId ?? ""] ?? entry.targetId}`;
  }
  if (entry.targetType && CONTENT_LABELS[entry.targetType]) {
    const metadata = entry.metadata as { values?: Record<string, unknown>; label?: unknown } | null;
    const values = metadata?.values;
    const name = values?.nameTh ?? values?.text ?? values?.name ?? metadata?.label;
    return name ? `${CONTENT_LABELS[entry.targetType]}: ${String(name)}` : CONTENT_LABELS[entry.targetType];
  }
  if (entry.targetType === "admin_user") {
    const email = (entry.metadata as { email?: string } | null)?.email;
    return email ? `บัญชี ${email}` : "บัญชีผู้ดูแล";
  }
  return "";
}

export function AuditView() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(before?: string) {
    try {
      const result = await adminFetch<{ entries: Entry[] }>(
        `/api/admin/audit${before ? `?before=${encodeURIComponent(before)}` : ""}`,
      );
      setEntries((list) => (before ? [...list, ...result.entries] : result.entries));
      setMore(result.entries.length === 50);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>บันทึกการใช้งาน</h1>
        <p>การเข้าสู่ระบบและการแก้ไขทุกครั้ง ใหม่สุดอยู่บน</p>
      </div>
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th>เวลา</th>
              <th>ผู้ทำ</th>
              <th>รายการ</th>
              <th>สิ่งที่เปลี่ยน</th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 && !error && (
              <tr>
                <td colSpan={4} className="adm-empty">
                  {loaded ? "ยังไม่มีบันทึก" : "กำลังโหลด"}
                </td>
              </tr>
            )}
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  {formatDateTime(entry.createdAt)}
                </td>
                <td>{entry.admin ?? "ระบบ"}</td>
                <td>
                  {entry.action === "admin.locked" ? (
                    <span className="adm-failed">
                      <span>{actionLabel(entry.action)}</span>
                    </span>
                  ) : (
                    actionLabel(entry.action)
                  )}
                  {target(entry) && <div className="adm-note">{target(entry)}</div>}
                </td>
                <td>
                  <Changes metadata={entry.metadata} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {more && entries.length > 0 && (
        <p style={{ marginTop: "1rem" }}>
          <button
            type="button"
            className="adm-button adm-button--quiet"
            onClick={() => void load(entries[entries.length - 1]!.createdAt)}
          >
            ดูบันทึกก่อนหน้า
          </button>
        </p>
      )}
    </main>
  );
}
