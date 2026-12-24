"use client";

import { withBase } from "@/lib/base-path";

import { useState, type FormEvent } from "react";
import { adminFetch, errorText } from "./client";

export function LoginForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await adminFetch("/api/admin/login", {
        body: { email: form.get("email"), password: form.get("password") },
      });
      window.location.assign(withBase("/admin"));
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label className="adm-field">
        <span>อีเมล</span>
        <input type="email" name="email" autoComplete="username" required autoFocus />
      </label>
      <label className="adm-field">
        <span>รหัสผ่าน</span>
        <input type="password" name="password" autoComplete="current-password" required />
      </label>
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="adm-button" disabled={busy}>
        {busy ? "กำลังเข้าสู่ระบบ" : "เข้าสู่ระบบ"}
      </button>
    </form>
  );
}
