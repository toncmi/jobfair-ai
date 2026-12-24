"use client";

import { useCallback, useEffect, useRef } from "react";
import { KioskApiError, kioskApi, type JobStatus } from "./api";

const POLL_MS = 2500;
const REQUEST_TIMEOUT_MS = 15000;
const JOB_DEADLINE_MS = 5 * 60_000;

export const FALLBACK_MESSAGE = "สร้างไม่สำเร็จ ลองอีกครั้ง";

const MESSAGES: Record<string, string> = {
  PHOTO_WORKER_OFFLINE: "ระบบสร้างภาพยังไม่พร้อม กรุณาแจ้งเจ้าหน้าที่เปิดตัวประมวลผล แล้วลองอีกครั้ง",
  AI_OUT_OF_CREDIT: "ระบบ AI ใช้งานไม่ได้ตอนนี้ แจ้งเจ้าหน้าที่ประจำจุด",
  AI_NOT_CONFIGURED: "ระบบ AI ใช้งานไม่ได้ตอนนี้ แจ้งเจ้าหน้าที่ประจำจุด",
  BUDGET_EXCEEDED: "กิจกรรมนี้ใช้งบที่ตั้งไว้ครบแล้ว แจ้งเจ้าหน้าที่ประจำจุด",
  GENERATION_LIMIT_REACHED: "ครบจำนวนครั้งที่สร้างได้แล้ว ใช้ผลล่าสุดหรือจบการใช้งาน",
};

export function messageFor(code: string | null | undefined) {
  return (code && MESSAGES[code]) || FALLBACK_MESSAGE;
}

/** Polls a job until the worker finishes. A brief network drop does not fail the job. */
export function useJobFollower(onSessionGone: () => void) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const generation = useRef(0);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => {
    generation.current += 1;
    pending.current?.abort();
    clearTimeout(timer.current);
  }, []);

  return useCallback(
    (jobId: string, onDone: (job: JobStatus) => void, onFailed: (message: string) => void) => {
      clearTimeout(timer.current);
      pending.current?.abort();
      const current = ++generation.current;
      const active = () => generation.current === current;
      const deadline = Date.now() + JOB_DEADLINE_MS;
      const tick = async () => {
        if (!active()) return;
        if (Date.now() >= deadline) return onFailed(FALLBACK_MESSAGE);
        const controller = new AbortController();
        pending.current = controller;
        const timeout = setTimeout(() => controller.abort(), Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()));
        try {
          const job = await kioskApi.job(jobId, controller.signal);
          if (!active()) return;
          if (job.status === "SUCCEEDED") return onDone(job);
          if (job.status === "FAILED" || job.status === "CANCELLED") {
            return onFailed(messageFor(job.errorCode));
          }
        } catch (caught) {
          if (!active()) return;
          if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) return onSessionGone();
        } finally {
          clearTimeout(timeout);
          if (pending.current === controller) pending.current = null;
        }
        if (Date.now() > deadline) return onFailed(FALLBACK_MESSAGE);
        timer.current = setTimeout(() => void tick(), POLL_MS);
      };
      void tick();
    },
    [onSessionGone],
  );
}
