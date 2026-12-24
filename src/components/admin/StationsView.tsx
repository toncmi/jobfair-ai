"use client";

import { useEffect, useState, type FormEvent } from "react";
import { MODEL_FIELDS, MODELS_BY_ACTIVITY } from "@/lib/admin/labels";
import type { StationView } from "@/lib/admin/stations";
import { adminFetch, errorText } from "./client";
import { formatDateTime } from "./format";

function numberOrNull(value: FormDataEntryValue | null) {
  const text = String(value ?? "").trim();
  return text === "" ? null : Number(text);
}

function StationForm({
  station,
  canEdit,
  onSaved,
}: {
  station: StationView;
  canEdit: boolean;
  onSaved: (station: StationView) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const models = MODELS_BY_ACTIVITY[station.activity] ?? [];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const body = {
        enabled: form.get("enabled") === "on",
        maxGenerationsPerSession: Number(form.get("maxGenerationsPerSession")),
        idleSeconds: Number(form.get("idleSeconds")),
        warningSeconds: Number(form.get("warningSeconds")),
        retentionHours: Number(form.get("retentionHours")),
        budgetLimitUsd: numberOrNull(form.get("budgetLimitUsd")),
        // Models this station does not use keep their stored value.
        models: Object.fromEntries(
          MODEL_FIELDS.map((field) => [
            field.key,
            models.includes(field.key) ? String(form.get(`model-${field.key}`) ?? "").trim() : station.models[field.key],
          ]),
        ),
      };
      const result = await adminFetch<{ station: StationView }>(`/api/admin/stations/${station.code}`, {
        method: "PUT",
        body,
      });
      onSaved(result.station);
      setSaved(`บันทึกแล้ว ${formatDateTime(result.station.updatedAt)}`);
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="adm-form" onSubmit={(event) => void submit(event)} key={station.updatedAt}>
      <fieldset className="adm-fieldset" disabled={!canEdit}>
        <legend>กิจกรรม</legend>
        <label className="adm-check adm-field--wide">
          <input type="checkbox" name="enabled" defaultChecked={station.enabled} />
          <span>
            เปิดให้ผู้เข้าร่วมใช้งาน
            <small>ปิดแล้วตู้จะแสดงว่ากิจกรรมปิดอยู่ คนที่กำลังใช้งานอยู่ทำต่อจนจบได้</small>
          </span>
        </label>
        <label className="adm-field">
          <span>จำนวนครั้งที่สร้างได้ต่อคน</span>
          <input
            type="number"
            name="maxGenerationsPerSession"
            min={1}
            max={10}
            required
            defaultValue={station.maxGenerationsPerSession}
          />
          <small>1 ถึง 10 ครั้ง ยิ่งมากยิ่งใช้งบมาก</small>
        </label>
        <label className="adm-field">
          <span>งบสูงสุดของสถานีนี้ (USD)</span>
          <input
            type="number"
            name="budgetLimitUsd"
            min={0}
            step="0.01"
            defaultValue={station.budgetLimitUsd ?? ""}
            placeholder="ไม่จำกัด"
          />
          <small>นับรวมทั้งงาน ครบแล้วสถานีจะไม่รับงานใหม่ เว้นว่างคือไม่จำกัด</small>
        </label>

        <legend>เวลาและข้อมูล</legend>
        <label className="adm-field">
          <span>ไม่มีใครแตะจอกี่วินาทีจึงเริ่มใหม่</span>
          <input type="number" name="idleSeconds" min={30} max={600} required defaultValue={station.idleSeconds} />
          <small>30 ถึง 600 วินาที</small>
        </label>
        <label className="adm-field">
          <span>เตือนก่อนเริ่มใหม่กี่วินาที</span>
          <input
            type="number"
            name="warningSeconds"
            min={5}
            max={60}
            required
            defaultValue={station.warningSeconds}
          />
          <small>5 ถึง 60 วินาที และน้อยกว่าเวลาเริ่มใหม่</small>
        </label>
        <label className="adm-field">
          <span>เก็บผลงานกี่ชั่วโมง</span>
          <input
            type="number"
            name="retentionHours"
            min={1}
            max={720}
            required
            defaultValue={station.retentionHours}
          />
          <small>ครบแล้วระบบลบไฟล์และข้อความของผู้เข้าร่วม ต้องตรงกับนโยบายข้อมูลส่วนบุคคลที่อนุมัติ</small>
        </label>

        <legend>โมเดล AI</legend>
        {MODEL_FIELDS.filter((field) => models.includes(field.key)).map((field) => (
          <label className="adm-field" key={field.key}>
            <span>{field.label}</span>
            <input
              type="text"
              name={`model-${field.key}`}
              defaultValue={station.models[field.key] ?? ""}
              placeholder={field.fallback}
              spellCheck={false}
              pattern="[A-Za-z0-9][A-Za-z0-9\-]*/[A-Za-z0-9][A-Za-z0-9.\-:]*"
            />
            <small>Model ID ของ OpenRouter เว้นว่างคือใช้ {field.fallback}</small>
          </label>
        ))}
      </fieldset>

      <div className="adm-form__actions">
        {canEdit ? (
          <button type="submit" className="adm-button" disabled={busy}>
            {busy ? "กำลังบันทึก" : "บันทึกการตั้งค่า"}
          </button>
        ) : (
          <p className="adm-note">บัญชีนี้ดูได้อย่างเดียว</p>
        )}
        {saved ? (
          <p className="adm-note" role="status">
            {saved}
          </p>
        ) : (
          <p className="adm-note">แก้ล่าสุด {formatDateTime(station.updatedAt)}</p>
        )}
        {error && (
          <p className="adm-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

export function StationsView({ canEdit }: { canEdit: boolean }) {
  const [stations, setStations] = useState<StationView[] | null>(null);
  const [selected, setSelected] = useState("photo");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<{ stations: StationView[] }>("/api/admin/stations")
      .then((result) => setStations(result.stations))
      .catch((caught: unknown) => setError(errorText(caught)));
  }, []);

  const station = stations?.find((item) => item.code === selected);

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>ตั้งค่าสถานี</h1>
        <p>ทุกการแก้ไขถูกบันทึกว่าใครแก้ เมื่อไร</p>
      </div>
      {error && (
        <p className="adm-error" role="alert">
          {error}
        </p>
      )}
      {stations && (
        <div className="adm-pick" role="group" aria-label="เลือกสถานี">
          {stations.map((item) => (
            <button
              key={item.code}
              type="button"
              data-station={item.code}
              aria-pressed={item.code === selected}
              onClick={() => setSelected(item.code)}
            >
              <i aria-hidden="true" />
              {item.stationNumber} {item.name}
            </button>
          ))}
        </div>
      )}
      {station && (
        <StationForm
          key={station.code}
          station={station}
          canEdit={canEdit}
          onSaved={(next) =>
            setStations((list) => list?.map((item) => (item.code === next.code ? next : item)) ?? null)
          }
        />
      )}
    </main>
  );
}
