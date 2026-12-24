"use client";

import { useState } from "react";
import { withBase } from "@/lib/base-path";

type Step = "idle" | "confirm" | "busy" | "done" | "error";

/** The visitor's own "delete now". Two taps, because a deleted result cannot come back. */
export function EraseResult({ token }: { token: string }) {
  const [step, setStep] = useState<Step>("idle");

  async function erase() {
    setStep("busy");
    try {
      const response = await fetch(withBase(`/api/artifacts/${token}/erase`), { method: "POST" });
      if (!response.ok && response.status !== 404) throw new Error(String(response.status));
      setStep("done");
      // The files are gone: hide them so nothing on screen points at a missing file.
      document.querySelectorAll<HTMLElement>("[data-erasable]").forEach((element) => {
        element.querySelectorAll("video").forEach((video) => {
          video.pause();
          video.removeAttribute("src");
          video.querySelectorAll("source").forEach((source) => source.removeAttribute("src"));
          video.load();
        });
        element.hidden = true;
      });
    } catch {
      setStep("error");
    }
  }

  if (step === "done") {
    return (
      <p className="erase__warning" role="status">
        ลบผลงานของคุณแล้ว ลิงก์นี้ใช้ไม่ได้อีก
      </p>
    );
  }

  if (step === "confirm" || step === "busy") {
    return (
      <div className="erase">
        <p className="erase__warning">ลบแล้วกู้คืนไม่ได้ ไฟล์ทั้งหมดในหน้านี้จะหายไป</p>
        <div className="erase__row">
          <button
            type="button"
            className="erase__button erase__button--cancel"
            disabled={step === "busy"}
            onClick={() => setStep("idle")}
          >
            ยกเลิก
          </button>
          <button
            type="button"
            className="erase__button erase__button--confirm"
            disabled={step === "busy"}
            onClick={() => void erase()}
          >
            {step === "busy" ? "กำลังลบ" : "ลบเลย"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="erase">
      {step === "error" && (
        <p className="erase__warning" role="alert">
          ลบไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดลบอีกครั้ง
        </p>
      )}
      <button type="button" className="erase__button" onClick={() => setStep("confirm")}>
        ลบผลงานนี้ทันที
      </button>
    </div>
  );
}
