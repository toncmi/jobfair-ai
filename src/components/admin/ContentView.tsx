"use client";

import { withBase } from "@/lib/base-path";

import { Fragment, useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LEVELS, MODES, POSITIONS } from "@/lib/interview/content";
import { CAREERS, careerImagePath } from "@/lib/photo/careers";
import { adminFetch, errorText } from "./client";

type Row = Record<string, unknown> & { id: string };

type Field =
  | { key: string; label: string; kind: "text" | "textarea"; max: number; help?: string; required?: boolean }
  | { key: string; label: string; kind: "list"; help?: string }
  | { key: string; label: string; kind: "number" }
  | { key: string; label: string; kind: "select"; options: readonly { id: string; label: string }[] }
  | { key: string; label: string; kind: "check"; help?: string };

type Resource = {
  name: string;
  label: string;
  intro: string;
  fields: Field[];
  columns: { label: string; render: (row: Row) => ReactNode }[];
  blank?: Record<string, unknown>;
  canAdd: boolean;
  canDelete: boolean;
};

/** Scenes shipped with the app. New ones are added with a deployment. */
const SCENE_OPTIONS = [
  { id: "", label: "ไม่มีรูป" },
  ...CAREERS.map((career) => ({ id: careerImagePath(career.slug), label: `ฉาก${career.nameTh}` })),
];

const positionLabel =(id: unknown) => POSITIONS.find((item) => item.id === id)?.label ?? String(id);
const levelLabel = (id: unknown) => LEVELS.find((item) => item.id === id)?.label ?? String(id);
const shown = (row: Row) => (row.enabled ? "แสดง" : "ซ่อน");

const SORT: Field = { key: "sortOrder", label: "ลำดับ", kind: "number" };
const ENABLED: Field = { key: "enabled", label: "แสดงบนตู้", kind: "check" };

const RESOURCES: Resource[] = [
  {
    name: "careers",
    label: "อาชีพ",
    intro: "อาชีพที่ให้เลือกในสถานีช่างภาพ AI เรียงตามลำดับจากน้อยไปมาก",
    canAdd: true,
    canDelete: true,
    blank: {
      nameTh: "",
      tagline: "",
      description: "",
      skills: [],
      promptHint: "",
      imagePath: "",
      emerging: false,
      sortOrder: 0,
      enabled: true,
    },
    fields: [
      { key: "nameTh", label: "ชื่ออาชีพ", kind: "text", max: 60, required: true },
      { key: "tagline", label: "ข้อความบนการ์ด", kind: "text", max: 40, help: "บรรทัดเดียวใต้ชื่อ ไม่เกิน 28 ตัวอักษรจะอ่านง่ายที่สุด" },
      { key: "imagePath", label: "รูปฉากบนการ์ด", kind: "select", options: SCENE_OPTIONS },
      { key: "emerging", label: "อาชีพเกิดใหม่", kind: "check", help: "การ์ดจะเป็นแถบสีเข้มและมีคำว่าอาชีพเกิดใหม่" },
      { key: "description", label: "คำอธิบาย", kind: "textarea", max: 300, help: "แสดงในภาพผลงาน" },
      { key: "skills", label: "ทักษะที่ต้องใช้", kind: "list", help: "คั่นแต่ละทักษะด้วยเครื่องหมายจุลภาค ไม่เกิน 5 ทักษะ" },
      {
        key: "promptHint",
        label: "ฉากและชุดสำหรับสร้างภาพ",
        kind: "textarea",
        max: 300,
        help: "เขียนเป็นภาษาอังกฤษ เช่น a chef in a white uniform, in a modern kitchen",
      },
      SORT,
      ENABLED,
    ],
    columns: [
      { label: "ลำดับ", render: (row) => String(row.sortOrder) },
      {
        label: "รูป",
        render: (row) =>
          row.imagePath ? (
            // Shipped with the app; small fixed images.
            // eslint-disable-next-line @next/next/no-img-element
            <img className="adm-scene" src={withBase(String(row.imagePath))} alt="" />
          ) : (
            "ไม่มีรูป"
          ),
      },
      {
        label: "อาชีพ",
        render: (row) => (
          <>
            {String(row.nameTh)}
            {row.emerging ? <div className="adm-note">อาชีพเกิดใหม่</div> : null}
          </>
        ),
      },
      { label: "ข้อความบนการ์ด", render: (row) => String(row.tagline ?? "") },
      { label: "บนตู้", render: shown },
    ],
  },
  {
    name: "business-categories",
    label: "หมวดธุรกิจ",
    intro: "หมวดที่ให้เลือกในสถานีสร้างธุรกิจ",
    canAdd: true,
    canDelete: true,
    blank: { nameTh: "", promptHint: "", sortOrder: 0, enabled: true },
    fields: [
      { key: "nameTh", label: "ชื่อหมวด", kind: "text", max: 60, required: true },
      { key: "promptHint", label: "คำแนะนำเพิ่มสำหรับ AI", kind: "textarea", max: 300, help: "ไม่บังคับ" },
      SORT,
      ENABLED,
    ],
    columns: [
      { label: "ลำดับ", render: (row) => String(row.sortOrder) },
      { label: "หมวด", render: (row) => String(row.nameTh) },
      { label: "บนตู้", render: shown },
    ],
  },
  {
    name: "interview-questions",
    label: "คำถามสัมภาษณ์",
    intro: `ถ้าตำแหน่งและระดับใดมีคำถามที่แสดงอยู่ครบจำนวนที่ผู้เข้าร่วมเลือก (${MODES.map((mode) => `${mode.questions} ข้อ`).join(" หรือ ")}) ระบบจะสุ่มจากคำถามชุดนี้ ถ้าไม่ครบ AI จะเขียนคำถามให้`,
    canAdd: true,
    canDelete: true,
    blank: { position: POSITIONS[0].id, level: LEVELS[0].id, text: "", sortOrder: 0, enabled: true },
    fields: [
      { key: "position", label: "ตำแหน่ง", kind: "select", options: POSITIONS },
      { key: "level", label: "ระดับประสบการณ์", kind: "select", options: LEVELS },
      {
        key: "text",
        label: "คำถาม",
        kind: "textarea",
        max: 200,
        required: true,
        help: "ห้ามถามเรื่องอายุ เพศ ศาสนา สถานภาพ ครอบครัว หรือสุขภาพ",
      },
      SORT,
      ENABLED,
    ],
    columns: [
      { label: "ตำแหน่ง", render: (row) => positionLabel(row.position) },
      { label: "ระดับ", render: (row) => levelLabel(row.level) },
      { label: "คำถาม", render: (row) => String(row.text) },
      { label: "ใช้งาน", render: (row) => (row.enabled ? "ใช้" : "ไม่ใช้") },
    ],
  },
  {
    name: "avatars",
    label: "พิธีกร",
    intro: "ตู้จะแสดงพิธีกรเฉพาะที่เปิดไว้ ยืนยันสิทธิ์ภาพและเสียงแล้ว และมีรหัสเสียง",
    canAdd: false,
    canDelete: false,
    fields: [
      { key: "name", label: "ชื่อที่แสดง", kind: "text", max: 40, required: true },
      { key: "voiceId", label: "รหัสเสียง HeyGen", kind: "text", max: 64, help: "ตัวอักษรและตัวเลขเท่านั้น" },
      {
        key: "licenseNote",
        label: "หมายเหตุสิทธิ์ภาพและเสียง",
        kind: "textarea",
        max: 500,
        help: "เขียนว่าตรวจอะไร กับใคร เมื่อไร อย่างน้อย 10 ตัวอักษร",
      },
      {
        key: "licenseVerified",
        label: "ยืนยันสิทธิ์ภาพและเสียงแล้ว",
        kind: "check",
        help: "ติ๊กเมื่อมีหลักฐานว่าใช้ภาพและเสียงนี้ในงานได้",
      },
      SORT,
      ENABLED,
    ],
    columns: [
      {
        label: "ภาพ",
        // Shipped with the app; small, fixed images.
        // eslint-disable-next-line @next/next/no-img-element
        render: (row) => <img className="adm-avatar" src={withBase(String(row.imagePath))} alt="" />,
      },
      { label: "ชื่อ", render: (row) => String(row.name) },
      {
        label: "สิทธิ์",
        render: (row) =>
          row.licenseVerified ? (
            "ยืนยันแล้ว"
          ) : (
            <span className="adm-failed">
              <span>ยังไม่ยืนยัน ตู้จะไม่แสดง</span>
            </span>
          ),
      },
      { label: "บนตู้", render: (row) => (row.enabled && row.licenseVerified && row.voiceId ? "แสดง" : "ไม่แสดง") },
    ],
  },
];

function readForm(fields: Field[], form: FormData) {
  return Object.fromEntries(
    fields.map((field) => {
      const raw = form.get(field.key);
      switch (field.kind) {
        case "check":
          return [field.key, raw === "on"];
        case "number":
          return [field.key, Number(raw ?? 0)];
        case "list":
          return [
            field.key,
            String(raw ?? "")
              .split(/[,，]/)
              .map((item) => item.trim())
              .filter(Boolean),
          ];
        default:
          return [field.key, String(raw ?? "")];
      }
    }),
  );
}

function FieldInput({ field, value }: { field: Field; value: unknown }) {
  switch (field.kind) {
    case "check":
      return (
        <label className="adm-check adm-field">
          <input type="checkbox" name={field.key} defaultChecked={Boolean(value)} />
          <span>
            {field.label}
            {"help" in field && field.help && <small>{field.help}</small>}
          </span>
        </label>
      );
    case "select":
      return (
        <label className="adm-field">
          <span>{field.label}</span>
          <select name={field.key} defaultValue={String(value ?? "")}>
            {field.options.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      );
    case "number":
      return (
        <label className="adm-field">
          <span>{field.label}</span>
          <input type="number" name={field.key} min={0} max={9999} required defaultValue={Number(value ?? 0)} />
        </label>
      );
    case "list":
      return (
        <label className="adm-field adm-field--wide">
          <span>{field.label}</span>
          <input type="text" name={field.key} defaultValue={((value as string[]) ?? []).join(", ")} />
          {field.help && <small>{field.help}</small>}
        </label>
      );
    case "textarea":
      return (
        <label className="adm-field adm-field--wide">
          <span>{field.label}</span>
          <textarea name={field.key} maxLength={field.max} required={field.required} defaultValue={String(value ?? "")} />
          {field.help && <small>{field.help}</small>}
        </label>
      );
    default:
      return (
        <label className="adm-field">
          <span>{field.label}</span>
          <input
            type="text"
            name={field.key}
            maxLength={field.max}
            required={field.required}
            defaultValue={String(value ?? "")}
          />
          {field.help && <small>{field.help}</small>}
        </label>
      );
  }
}

function Editor({
  resource,
  row,
  onDone,
  onCancel,
}: {
  resource: Resource;
  row: Row | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const values = row ?? resource.blank ?? {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body = readForm(resource.fields, new FormData(event.currentTarget));
      await adminFetch(`/api/admin/content/${resource.name}${row ? `/${row.id}` : ""}`, {
        method: row ? "PUT" : "POST",
        body,
      });
      onDone();
    } catch (caught) {
      setError(errorText(caught));
      setBusy(false);
    }
  }

  return (
    <form className="adm-form adm-form--row" onSubmit={(event) => void submit(event)}>
      {resource.fields.map((field) => (
        <FieldInput key={field.key} field={field} value={values[field.key]} />
      ))}
      <div className="adm-form__actions">
        <button type="submit" className="adm-button" disabled={busy}>
          {busy ? "กำลังบันทึก" : row ? "บันทึก" : `เพิ่ม${resource.label}`}
        </button>
        <button type="button" className="adm-button adm-button--quiet" onClick={onCancel}>
          ยกเลิก
        </button>
        {error && (
          <p className="adm-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </form>
  );
}

/** How many usable questions each position and level has, so gaps are visible. */
function QuestionCoverage({ rows }: { rows: Row[] }) {
  const [short, full] = [Math.min(...MODES.map((mode) => mode.questions)), Math.max(...MODES.map((mode) => mode.questions))];
  return (
    <div className="adm-table-wrap" style={{ marginBottom: "1.5rem" }}>
      <table className="adm-table">
        <caption style={{ padding: "0.6rem 0.8rem", textAlign: "left", fontWeight: 600 }}>
          จำนวนคำถามที่ใช้งานอยู่ ช่องที่ยังไม่ถึง {short} ข้อ AI จะเขียนคำถามให้
        </caption>
        <thead>
          <tr>
            <th>ตำแหน่ง</th>
            {LEVELS.map((level) => (
              <th key={level.id} className="r">
                {level.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {POSITIONS.map((position) => (
            <tr key={position.id}>
              <td>{position.label}</td>
              {LEVELS.map((level) => {
                const count = rows.filter(
                  (row) => row.enabled && row.position === position.id && row.level === level.id,
                ).length;
                return (
                  <td key={level.id} className="r">
                    <span className="num">{count}</span>
                    {count >= full ? (
                      <span className="adm-note"> ครบทุกโหมด</span>
                    ) : count >= short ? (
                      <span className="adm-note"> ครบโหมดสั้น</span>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ContentView({ canEdit }: { canEdit: boolean }) {
  const [active, setActive] = useState(RESOURCES[0]!);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await adminFetch<{ items: Row[] }>(`/api/admin/content/${active.name}`);
      setRows(result.items);
      setError(null);
    } catch (caught) {
      setError(errorText(caught));
    }
  }, [active]);

  useEffect(() => {
    setRows(null);
    setEditing(null);
    void load();
  }, [load]);

  async function remove(row: Row) {
    const name = String(row.nameTh ?? row.text ?? row.name ?? "");
    if (!window.confirm(`ลบ "${name}" ใช่ไหม ลบแล้วกู้คืนไม่ได้ ถ้าแค่ไม่อยากให้แสดง ให้ซ่อนแทน`)) return;
    try {
      await adminFetch(`/api/admin/content/${active.name}/${row.id}`, { method: "DELETE" });
      await load();
    } catch (caught) {
      setError(errorText(caught));
    }
  }

  const done = () => {
    setEditing(null);
    void load();
  };
  const columns = active.columns.length + (canEdit ? 1 : 0);

  return (
    <main className="adm-page">
      <div className="adm-page__head">
        <h1>เนื้อหาบนตู้</h1>
        <p>แก้แล้วมีผลกับผู้เข้าร่วมคนถัดไปทันที</p>
      </div>
      <div className="adm-segment" role="group" aria-label="ชุดเนื้อหา" style={{ marginBottom: "1.25rem" }}>
        {RESOURCES.map((resource) => (
          <button
            key={resource.name}
            type="button"
            aria-pressed={resource.name === active.name}
            onClick={() => setActive(resource)}
          >
            {resource.label}
          </button>
        ))}
      </div>

      <section>
        <div className="adm-section__head">
          <h2>{active.label}</h2>
          <p>{active.intro}</p>
          {canEdit && active.canAdd && editing !== "new" && (
            <button type="button" className="adm-button" onClick={() => setEditing("new")}>
              เพิ่ม{active.label}
            </button>
          )}
        </div>
        {error && (
          <p className="adm-error" role="alert">
            {error}
          </p>
        )}
        {active.name === "interview-questions" && rows && <QuestionCoverage rows={rows} />}
        {editing === "new" && (
          <Editor resource={active} row={null} onDone={done} onCancel={() => setEditing(null)} />
        )}
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                {active.columns.map((column) => (
                  <th key={column.label}>{column.label}</th>
                ))}
                {canEdit && <th className="r">จัดการ</th>}
              </tr>
            </thead>
            <tbody>
              {rows?.length === 0 && (
                <tr>
                  <td colSpan={columns} className="adm-empty">
                    ยังไม่มี{active.label} กด &quot;เพิ่ม{active.label}&quot; เพื่อเริ่ม
                  </td>
                </tr>
              )}
              {rows?.map((row) => (
                <Fragment key={row.id}>
                  <tr className={row.enabled ? undefined : "is-off"}>
                    {active.columns.map((column) => (
                      <td key={column.label}>{column.render(row)}</td>
                    ))}
                    {canEdit && (
                      <td className="r">
                        <button type="button" className="adm-link" onClick={() => setEditing(row.id)}>
                          แก้ไข
                        </button>
                        {active.canDelete && (
                          <button type="button" className="adm-link" onClick={() => void remove(row)}>
                            ลบ
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                  {editing === row.id && (
                    <tr>
                      <td colSpan={columns}>
                        <Editor resource={active} row={row} onDone={done} onCancel={() => setEditing(null)} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
