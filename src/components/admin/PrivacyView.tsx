"use client";

import { useEffect, useState, type FormEvent } from "react";
import { adminFetch, errorText } from "./client";

type Settings = { controller: string; contact: string; dpo: string };

export function PrivacyView() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<{ settings: Settings; url: string }>("/api/admin/privacy")
      .then((result) => {
        setSettings(result.settings);
        setUrl(result.url);
      })
      .catch((caught) => setError(errorText(caught)));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setSaved(false);
    setError(null);
    try {
      const result = await adminFetch<{ settings: Settings }>("/api/admin/privacy", {
        method: "PUT",
        body: { controller: form.get("controller"), contact: form.get("contact"), dpo: form.get("dpo") },
      });
      setSettings(result.settings);
      setSaved(true);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>ข้อมูลส่วนบุคคล</h1>
        <p>ชื่อและช่องทางติดต่อนี้แสดงบนหน้าจอขอความยินยอมของทุกตู้ และในหน้านโยบายที่ผู้เข้าร่วมสแกนอ่าน</p>
      </div>

      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}

      {settings === null ? (
        !error && <p className="adm-note">กำลังโหลด</p>
      ) : (
        <form className="adm-form" onSubmit={(event) => void save(event)}>
          <label className="adm-field adm-field--wide">
            <span>ผู้ควบคุมข้อมูล</span>
            <input type="text" name="controller" defaultValue={settings.controller} maxLength={160} required />
            <small>ชื่อหน่วยงานหรือบริษัทที่จัดงานและรับผิดชอบข้อมูลของผู้เข้าร่วม</small>
          </label>
          <label className="adm-field adm-field--wide">
            <span>ช่องทางติดต่อ</span>
            <input type="text" name="contact" defaultValue={settings.contact} maxLength={200} required />
            <small>อีเมลหรือเบอร์โทรที่ผู้เข้าร่วมใช้ขอดูหรือขอลบข้อมูลได้ หลังวันงานยังต้องมีคนตอบ</small>
          </label>
          <label className="adm-field adm-field--wide">
            <span>เจ้าหน้าที่คุ้มครองข้อมูลส่วนบุคคล (ถ้ามี)</span>
            <input type="text" name="dpo" defaultValue={settings.dpo} maxLength={160} />
          </label>
          <div className="adm-form__actions">
            <button type="submit" className="adm-button" disabled={busy}>
              {busy ? "กำลังบันทึก" : "บันทึก"}
            </button>
            {saved && (
              <span className="adm-note" role="status">
                บันทึกแล้ว ตู้จะแสดงข้อมูลใหม่ภายใน 15 วินาที
              </span>
            )}
            {url && (
              <a className="adm-link" href={url} target="_blank" rel="noreferrer">
                เปิดหน้านโยบายที่ผู้เข้าร่วมเห็น
              </a>
            )}
          </div>
        </form>
      )}
    </main>
  );
}
