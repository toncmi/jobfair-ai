"use client";

import { ACTIVITIES } from "@/lib/activities";
import { WelcomeMotion } from "./WelcomeMotion";

export function WelcomePreview() {
  const activity = ACTIVITIES.photo;
  return (
    <div className="screen screen--station">
      <main className="screen__body screen__body--reading">
        <WelcomeMotion activityCode={activity.code} />
      </main>
      <aside className="ticket-slot">
        <div className="ticket">
          <div className="ticket__name">{activity.stationName}</div>
          <ol className="ticket__steps">
            {["เริ่มต้น", "ยินยอม", "ทำกิจกรรม", "สร้างผลงาน", "ดูผลงาน", "รับทางมือถือ"].map((step, index) => (
              <li key={step} className="ticket__step" data-state={index === 0 ? "current" : "next"}>
                <span className="ticket__hole" aria-hidden="true" />{step}
              </li>
            ))}
          </ol>
        </div>
      </aside>
      <div className="screen__actions">
        <WelcomeMotion activityCode={activity.code} busy={false} onStart={() => undefined} />
      </div>
    </div>
  );
}
