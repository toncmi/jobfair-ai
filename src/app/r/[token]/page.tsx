import { withBase } from "@/lib/base-path";
import { headers } from "next/headers";
import type { ReactNode } from "react";
import { ACTIVITIES, AI_IMAGE_NOTICE } from "@/lib/activities";
import { ApiError, clientIpFrom } from "@/lib/api";
import { findDownloadBundle } from "@/lib/artifacts";
import { INCOME_DISCLAIMER, LOGO_DISCLAIMER, businessPlanSchema } from "@/lib/business/content";
import { AI_VIDEO_NOTICE } from "@/lib/human/content";
import { CONTENT_ONLY_NOTICE, PRACTICE_NOTICE } from "@/lib/interview/content";
import { portraitOutputSchema } from "@/lib/photo/service";
import { enforceRateLimit } from "@/lib/rate-limit";
import Link from "next/link";
import { EraseResult } from "@/components/phone/EraseResult";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = {
  card: "บันทึกการ์ดไว้แชร์",
  kit: "ดาวน์โหลดชุดแบรนด์ (PDF)",
  logo: "ดาวน์โหลดโลโก้",
  ad: "ดาวน์โหลดภาพโฆษณา",
  story: "บันทึกภาพ Story",
  motion: "บันทึกคลิปอาชีพ 9 วินาที",
  portrait: "ดาวน์โหลดภาพ",
  report: "ดาวน์โหลดรายงาน (PDF)",
  video: "ดาวน์โหลดวิดีโอ (MP4)",
};
/** Fixed order, whatever order the files were created in. */
const ORDER = ["card", "story", "motion", "video", "portrait", "report", "kit", "logo", "ad"];

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="phone">
      <div className="phone__message">
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
    </main>
  );
}

const STATION_BY_ACTIVITY = Object.fromEntries(
  Object.values(ACTIVITIES).map((activity) => [activity.dbActivity, activity.code]),
);

export default async function ResultPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const requestHeaders = await headers();
  const ip = clientIpFrom(requestHeaders);

  try {
    await enforceRateLimit(`result-page:${ip}`, 30, 60_000);
  } catch (error) {
    if (error instanceof ApiError) {
      return <Message title="เปิดหน้านี้ไม่ได้ตอนนี้">รอสักครู่ แล้วเปิดลิงก์อีกครั้ง</Message>;
    }
    throw error;
  }

  const bundle = await findDownloadBundle(token);
  if (!bundle) {
    return (
      <Message title="ลิงก์นี้หมดอายุแล้ว">
        ระบบลบผลงานตามระยะเวลาที่แจ้งไว้แล้ว ถ้าต้องการผลงานใหม่ ไปที่จุดกิจกรรมได้เลย
      </Message>
    );
  }

  if (bundle.state === "pending") {
    return (
      <main className="phone">
        {/* The video keeps being made after the visitor leaves the kiosk. */}
        <meta httpEquiv="refresh" content="20" />
        <div className="phone__message">
          <h1>วิดีโอของคุณกำลังสร้าง</h1>
          <p>หน้านี้จะตรวจสถานะทุก 20 วินาที เก็บลิงก์ไว้แล้วกลับมาดูภายหลังได้</p>
        </div>
      </main>
    );
  }
  if (bundle.state === "failed") {
    return (
      <Message title="สร้างวิดีโอไม่สำเร็จ">
        ระบบไม่ได้คิดค่าใช้จ่ายและไม่มีวิดีโอให้ดาวน์โหลด กลับไปที่จุดกิจกรรมเพื่อลองใหม่ได้
      </Message>
    );
  }

  const isPortrait = bundle.main.label === "portrait";
  const isVideo = bundle.main.label === "video";
  const plan = businessPlanSchema.safeParse(bundle.main.job?.output);
  const portrait = portraitOutputSchema.safeParse(bundle.main.job?.output);
  const isReport = bundle.main.label === "report";
  const title = isVideo
    ? "วิดีโอพิธีกรของคุณ"
    : isReport
    ? "รายงานการฝึกสัมภาษณ์"
    : isPortrait && portrait.success
      ? `คุณในอาชีพ${portrait.data.careerName}`
      : plan.success
        ? plan.data.brandName
        : "ผลงานของคุณ";

  const files = [...bundle.files].sort((a, b) => ORDER.indexOf(a.label) - ORDER.indexOf(b.label));
  const fileUrl = (id: string) => withBase(`/api/artifacts/${token}?file=${id}`);
  const expires = new Intl.DateTimeFormat("th-TH", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Bangkok",
  }).format(bundle.main.expiresAt);

  return (
    <main className="phone" data-station={STATION_BY_ACTIVITY[bundle.main.session.activity]}>
      <header className="phone__head">
        <h1 className="phone__brand">{title}</h1>
        {!isPortrait && plan.success && <p className="phone__slogan">{plan.data.slogan}</p>}
      </header>
      <div className="phone__list" data-erasable>
        {files.map((file) => (
          <section key={file.id} className={file.label === "card" ? "phone__card" : undefined}>
            {file.kind === "IMAGE" && (
              // Private file behind the token, so the image optimizer does not apply.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="phone__preview"
                src={fileUrl(file.id)}
                alt={file.label === "card" ? "การ์ดผลงานสำหรับแชร์" : ""}
              />
            )}
            {file.kind === "VIDEO" && (
              <video className="phone__preview" src={fileUrl(file.id)} controls playsInline preload="metadata" />
            )}
            <a className="phone__download" href={fileUrl(file.id)} download>
              {LABELS[file.label] ?? "ดาวน์โหลดไฟล์"}
            </a>
          </section>
        ))}
      </div>
      {isPortrait && portrait.success && (
        <div className="phone__career" data-erasable>
          <p>{portrait.data.description}</p>
          {portrait.data.skills.length > 0 && (
            <>
              <h2>ทักษะที่ควรมี</h2>
              <ul>
                {portrait.data.skills.map((skill) => (
                  <li key={skill}>{skill}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <div className="phone__notes" data-erasable>
        <p>ลิงก์นี้ใช้ได้ถึง {expires} หลังจากนั้นระบบจะลบไฟล์ทั้งหมด</p>
        {isVideo ? (
          <p>{AI_VIDEO_NOTICE}</p>
        ) : isReport ? (
          <>
            <p>{PRACTICE_NOTICE}</p>
            <p>{CONTENT_ONLY_NOTICE}</p>
          </>
        ) : isPortrait ? (
          <p>{AI_IMAGE_NOTICE}</p>
        ) : (
          <>
            <p>{LOGO_DISCLAIMER}</p>
            <p>{INCOME_DISCLAIMER}</p>
          </>
        )}
      </div>
      <div className="phone__privacy">
        <Link href="/privacy">อ่านเรื่องข้อมูลของคุณ</Link>
        <EraseResult token={token} />
      </div>
    </main>
  );
}
