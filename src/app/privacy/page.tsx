import type { Metadata } from "next";
import {
  CONTROLLER_MISSING,
  dataRoute,
  PRIVACY_FACTS,
  PRIVACY_NOTICE_DATE,
  PRIVACY_RIGHTS,
} from "@/lib/privacy";
import { getPrivacySettings, stationPrivacy } from "@/lib/privacy-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "ข้อมูลของคุณในงานนี้" };

export default async function PrivacyPage() {
  const [settings, stations] = await Promise.all([getPrivacySettings(), stationPrivacy()]);
  const longest = Math.max(...stations.map((station) => station.retentionHours));

  return (
    <main className="phone privacy">
      <header className="privacy__head">
        <h1>ข้อมูลของคุณในงานนี้</h1>
        <dl className="privacy__who">
          <dt>ผู้ควบคุมข้อมูล</dt>
          <dd>{settings.controller || CONTROLLER_MISSING}</dd>
          {settings.contact && (
            <>
              <dt>ติดต่อ</dt>
              <dd>{settings.contact}</dd>
            </>
          )}
          {settings.dpo && (
            <>
              <dt>เจ้าหน้าที่คุ้มครองข้อมูล</dt>
              <dd>{settings.dpo}</dd>
            </>
          )}
        </dl>
      </header>

      <section className="privacy__section">
        <h2>ข้อมูลเดินทางอย่างไร</h2>
        <ol className="privacy-route">
          {dataRoute(longest).map((stop) => (
            <li key={stop.title}>
              <h3>{stop.title}</h3>
              <p>{stop.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="privacy__section">
        <h2>แต่ละสถานีใช้ข้อมูลอะไร</h2>
        <div className="privacy-stations">
          {stations.map((station) => (
            <article key={station.code} className="privacy-station" data-station={station.code}>
              <h3>{station.name}</h3>
              <dl>
                <dt>ข้อมูลที่ใช้</dt>
                <dd>{station.collects}</dd>
                <dt>เพื่อ</dt>
                <dd>{station.purpose}</dd>
                <dt>ส่งให้</dt>
                <dd>{station.providers.length ? `${station.providers.join(" และ ")} ผ่าน OpenRouter` : "ไม่ส่งออกนอกระบบ"}</dd>
                <dt>ลบภายใน</dt>
                <dd>{station.retentionHours} ชั่วโมง</dd>
              </dl>
            </article>
          ))}
        </div>
      </section>

      <section className="privacy__section privacy__facts">
        {PRIVACY_FACTS.map((fact) => (
          <div key={fact.title}>
            <h2>{fact.title}</h2>
            <p>{fact.text}</p>
          </div>
        ))}
      </section>

      <section className="privacy__section">
        <h2>สิทธิ์ของคุณ</h2>
        <ul className="privacy__rights">
          {PRIVACY_RIGHTS.map((right) => (
            <li key={right}>{right}</li>
          ))}
        </ul>
      </section>

      <p className="privacy__date">ประกาศเมื่อ {PRIVACY_NOTICE_DATE}</p>
    </main>
  );
}
