import { Attraction } from "@/components/kiosk/Attraction";
import Link from "next/link";
import Image from "next/image";
import { LOCAL_PRESENTER, ACTIVITIES, type ActivityCode } from "@/lib/activities";
import { withBase } from "@/lib/base-path";

const booths: Array<{
  code: ActivityCode;
  number: string;
  title: string;
  description: string;
  icon: "portrait" | "interview" | "video";
}> = [
  {
    code: "photo",
    number: "01",
    title: "ภาพตัวเองอาชีพที่ใฝ่ฝัน",
    description: "เลือกอาชีพที่ใฝ่ฝัน แล้วทดลองสร้างภาพกับ AI",
    icon: "portrait",
  },
  {
    code: "interview",
    number: "02",
    title: "ฝึกสัมภาษณ์งานกับ AI",
    description: "ฝึกตอบคำถามสัมภาษณ์ เพื่อเพิ่มความมั่นใจ",
    icon: "interview",
  },
  {
    code: "human",
    number: "03",
    title: LOCAL_PRESENTER ? "สร้างวิดีโอพิธีกรการ์ตูน" : "สร้างวิดีโอพิธีกรเสมือนจริง",
    description: "ฝึกสร้างสื่อวิดีโอและต่อยอดทักษะดิจิทัล",
    icon: "video",
  },
];

function BoothIcon({ type }: { type: (typeof booths)[number]["icon"] }) {
  if (type === "portrait") {
    return <svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 20h11l5-7h16l5 7h11a4 4 0 0 1 4 4v25a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V24a4 4 0 0 1 4-4Z" /><circle cx="32" cy="35" r="11" /><path d="M48 28h.02" /></svg>;
  }
  if (type === "interview") {
    return <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="24" y="7" width="16" height="32" rx="8" /><path d="M16 30v2a16 16 0 0 0 32 0v-2M32 48v9M23 57h18M12 20v8M52 20v8" /></svg>;
  }
  return <svg viewBox="0 0 64 64" aria-hidden="true"><rect x="5" y="11" width="54" height="42" rx="7" /><path d="m27 23 14 9-14 9zM15 59h34" /></svg>;
}

export default function HomePage() {
  return (
    <main className="fair-home"><Attraction />
      <div className="fair-circuit fair-circuit--top" aria-hidden="true" />
      <div className="fair-circuit fair-circuit--bottom" aria-hidden="true" />
      <div className="fair-wave" aria-hidden="true" />

      <header className="fair-header">
        <div className="fair-brand-mark" aria-hidden="true">AI</div>
        <div className="fair-brand-copy">
          <span>สำนักงานจัดหางานจังหวัดเชียงใหม่</span>
          <strong>JOB FAIR <i>2570</i></strong>
        </div>
        <div className="fair-header-tag"><span /> AI CAREER EXPERIENCE</div>
      </header>

      <section className="fair-intro" aria-labelledby="fair-title">
        <p className="fair-eyebrow">ค้นพบเส้นทางใหม่ของคุณ</p>
        <h1 id="fair-title">AI เพื่อค้นหาเส้นทางอาชีพ<br /><em>และเตรียมความพร้อม</em>สู่โลกการทำงาน</h1>
        <p className="fair-slogan"><strong>ได้งานตรงคน</strong><span>ได้คนตรงงาน</span></p>
        <p className="fair-prompt">เลือกประสบการณ์ที่อยากลอง</p>
      </section>

      <figure className="fair-hero-art" aria-label="บรรยากาศกิจกรรม AI เพื่ออาชีพ ภาพอาชีพ การสัมภาษณ์ และพิธีกรดิจิทัล">
        <Image
          src={withBase("/jobfair-career-experience.webp")}
          alt="ผู้เข้าร่วมงานสัมผัสประสบการณ์สร้างภาพอาชีพ ฝึกสัมภาษณ์งาน และสร้างวิดีโอพิธีกรด้วย AI ในบรรยากาศเชียงใหม่"
          width={1881}
          height={709}
          priority
          unoptimized
          sizes="(max-width: 760px) 100vw, 1240px"
          className="fair-hero-art__image"
        />
        <div className="fair-hero-art__wash" aria-hidden="true" />
        <svg className="fair-hero-art__signal" viewBox="0 0 1200 30" preserveAspectRatio="none" aria-hidden="true">
          <path className="fair-hero-art__route" d="M0 18H170L182 9H360L372 18H590L602 9H790L802 18H1010L1022 9H1200" />
          <path className="fair-hero-art__route-glow" d="M0 18H170L182 9H360L372 18H590L602 9H790L802 18H1010L1022 9H1200" />
          <circle className="fair-hero-art__node fair-hero-art__node--one" cx="350" cy="9" r="4" />
          <circle className="fair-hero-art__node fair-hero-art__node--two" cx="690" cy="9" r="4" />
          <circle className="fair-hero-art__node fair-hero-art__node--three" cx="1015" cy="9" r="4" />
        </svg>
        <figcaption><span className="fair-hero-art__pulse" /> อนาคตการทำงาน เริ่มต้นจากประสบการณ์ที่คุณได้ลอง</figcaption>
      </figure>

      <nav className="booth-grid" aria-label="เลือกกิจกรรม">
        {booths.map((booth, index) => {
          const activity = ACTIVITIES[booth.code];
          return (
            <Link className="booth-card" href={`/kiosk/${booth.code}`} key={booth.code} style={{ "--card-index": index } as React.CSSProperties}>
              <div className="booth-card__top"><span>BOOTH {booth.number}</span><span className="booth-card__arrow" aria-hidden="true">↗</span></div>
              <div className="booth-card__icon"><BoothIcon type={booth.icon} /></div>
              <h2>{booth.title}</h2>
              <p>{booth.description}</p>
              <div className="booth-card__action">เริ่มทดลองใช้งาน <span aria-hidden="true">→</span></div>
              <span className="booth-card__line" aria-hidden="true" />
              <span className="sr-only">{activity.stationName}</span>
            </Link>
          );
        })}
      </nav>

      <footer className="fair-footer"><Link href="/demo">ดูคลิปแนะนำสามบูธ →</Link><span>แตะการ์ดเพื่อเข้าสู่กิจกรรม</span><span>JOB FAIR CHIANG MAI 2570</span></footer>
    </main>
  );
}
