import Link from "next/link";
import { withBase } from "@/lib/base-path";

export default function DemoPage() {
  return (
    <main className="fair-home">
      <header className="fair-header">
        <Link href="/" className="script-back">← กลับหน้าเลือกบูธ</Link>
      </header>
      <section className="fair-intro">
        <p className="fair-eyebrow">JOB FAIR 2570 · CHIANG MAI</p>
        <h1>ลองรู้จักทั้งสามบูธ</h1>
        <p className="fair-prompt">ภาพสาธิตใช้ข้อมูลตัวอย่าง ผลงานของผู้เข้าร่วมสร้างตามกิจกรรมที่เลือก</p>
      </section>
      <video
        controls
        playsInline
        preload="metadata"
        poster={withBase("/jobfair-booths-demo.png")}
        style={{ width: "100%", maxWidth: 1100, maxHeight: "65dvh", margin: "0 auto", borderRadius: 20 }}
        aria-label="คลิปสาธิตบูธภาพอาชีพ สัมภาษณ์งาน และพิธีกรดิจิทัล ไม่มีเสียง"
      >
        <source src={withBase("/jobfair-booths-demo.mp4")} type="video/mp4" />
        เบราว์เซอร์นี้เล่นวิดีโอไม่ได้
      </video>
      <p className="fair-prompt" style={{ textAlign: "center" }}>คลิปไม่มีเสียง เลือกเล่นซ้ำได้จากแถบควบคุมวิดีโอ</p>
    </main>
  );
}
