"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ROLE_HELP, ROLE_LABELS } from "@/lib/admin/labels";
import { adminFetch, errorText } from "./client";
import { formatDateTime } from "./format";

type Role = keyof typeof ROLE_LABELS;
type User = {
  id: string;
  email: string;
  name: string;
  role: Role;
  disabled: boolean;
  lastLoginAt: string | null;
};

const ROLES = Object.keys(ROLE_LABELS) as Role[];

function Secret({ email, password, onClose }: { email: string; password: string; onClose: () => void }) {
  return (
    <div className="adm-secret" role="status">
      <span>รหัสผ่านชั่วคราวของ {email} แสดงครั้งเดียว ส่งให้เจ้าตัวทางช่องทางที่ปลอดภัย</span>
      <code>{password}</code>
      <button type="button" className="adm-button adm-button--quiet" style={{ justifySelf: "start", color: "inherit", boxShadow: "inset 0 0 0 1px currentColor" }} onClick={onClose}>
        จดแล้ว ซ่อนรหัสผ่าน
      </button>
    </div>
  );
}

export function UsersView({ selfId }: { selfId: string }) {
  const [users, setUsers] = useState<User[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setUsers((await adminFetch<{ users: User[] }>("/api/admin/users")).users);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const result = await adminFetch<{ user: User; password: string }>("/api/admin/users", {
        body: { email: form.get("email"), name: form.get("name"), role: form.get("role") },
      });
      setSecret({ email: result.user.email, password: result.password });
      setAdding(false);
      await load();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  async function change(user: User, body: Record<string, unknown>, confirmText?: string) {
    if (confirmText && !window.confirm(confirmText)) return;
    setError(null);
    try {
      const result = await adminFetch<{ user: User; password: string | null }>(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        body,
      });
      if (result.password) setSecret({ email: user.email, password: result.password });
      await load();
    } catch (caught) {
      setError(errorText(caught));
    }
  }

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>บัญชีผู้ดูแล</h1>
        <p>เฉพาะเจ้าของระบบเห็นหน้านี้</p>
      </div>

      <dl className="adm-note" style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0.2rem 1rem", marginBottom: "1.25rem" }}>
        {ROLES.map((role) => (
          <div key={role} style={{ display: "contents" }}>
            <dt style={{ fontWeight: 600, color: "var(--color-ink)" }}>{ROLE_LABELS[role]}</dt>
            <dd>{ROLE_HELP[role]}</dd>
          </div>
        ))}
      </dl>

      {secret && <Secret {...secret} onClose={() => setSecret(null)} />}
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}

      <section className="adm-section">
        <div className="adm-section__head">
          <h2>บัญชีทั้งหมด</h2>
          {!adding && (
            <button type="button" className="adm-button" onClick={() => setAdding(true)}>
              เพิ่มบัญชี
            </button>
          )}
        </div>
        {adding && (
          <form className="adm-form" onSubmit={(event) => void add(event)}>
            <label className="adm-field">
              <span>อีเมล</span>
              <input type="email" name="email" required maxLength={120} />
            </label>
            <label className="adm-field">
              <span>ชื่อที่แสดง</span>
              <input type="text" name="name" required maxLength={60} />
            </label>
            <label className="adm-field">
              <span>สิทธิ์</span>
              <select name="role" defaultValue="VIEWER">
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </label>
            <div className="adm-form__actions">
              <button type="submit" className="adm-button" disabled={busy}>
                {busy ? "กำลังเพิ่ม" : "เพิ่มบัญชี"}
              </button>
              <button type="button" className="adm-button adm-button--quiet" onClick={() => setAdding(false)}>
                ยกเลิก
              </button>
              <p className="adm-note">ระบบสร้างรหัสผ่านชั่วคราวให้ และแสดงครั้งเดียว</p>
            </div>
          </form>
        )}
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>ชื่อ</th>
                <th>อีเมล</th>
                <th>สิทธิ์</th>
                <th>เข้าล่าสุด</th>
                <th className="r">จัดการ</th>
              </tr>
            </thead>
            <tbody>
              {users?.map((user) => {
                const self = user.id === selfId;
                return (
                  <tr key={user.id} className={user.disabled ? "is-off" : undefined}>
                    <td>
                      {user.name}
                      {self && " (คุณ)"}
                      {user.disabled && " ปิดบัญชีแล้ว"}
                    </td>
                    <td>{user.email}</td>
                    <td>
                      <select
                        aria-label={`สิทธิ์ของ ${user.name}`}
                        value={user.role}
                        disabled={self || user.disabled}
                        onChange={(event) => void change(user, { role: event.target.value })}
                        style={{ width: "auto" }}
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : "ยังไม่เคย"}</td>
                    <td className="r">
                      <button
                        type="button"
                        className="adm-link"
                        onClick={() =>
                          void change(
                            user,
                            { resetPassword: true },
                            `ตั้งรหัสผ่านใหม่ให้ ${user.email} ใช่ไหม รหัสเดิมจะใช้ไม่ได้ทันที`,
                          )
                        }
                      >
                        ตั้งรหัสผ่านใหม่
                      </button>
                      {!self && (
                        <button
                          type="button"
                          className="adm-link"
                          onClick={() =>
                            void change(
                              user,
                              { disabled: !user.disabled },
                              user.disabled ? undefined : `ปิดบัญชี ${user.email} ใช่ไหม เจ้าตัวจะถูกออกจากระบบทันที`,
                            )
                          }
                        >
                          {user.disabled ? "เปิดบัญชี" : "ปิดบัญชี"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
