"use client";

import { withBase } from "@/lib/base-path";

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Calls an admin API. A lost session goes back to the sign-in page. */
export async function adminFetch<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(withBase(path), {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
  } catch {
    throw new AdminApiError(0, "NETWORK", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่");
  }
  const data = (await response.json().catch(() => null)) as
    | (T & { error?: { code: string; message: string } })
    | null;
  if (response.status === 401 && path !== "/api/admin/login") {
    window.location.assign(withBase("/admin/login"));
  }
  if (!response.ok) {
    throw new AdminApiError(
      response.status,
      data?.error?.code ?? "ERROR",
      data?.error?.message ?? "ระบบขัดข้อง ลองใหม่อีกครั้ง",
    );
  }
  return data as T;
}

export function errorText(error: unknown) {
  return error instanceof AdminApiError ? error.message : "ระบบขัดข้อง ลองใหม่อีกครั้ง";
}
