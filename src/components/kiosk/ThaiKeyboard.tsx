"use client";

import { useState } from "react";

/** Standard Kedmanee layout, so anyone who types Thai finds keys where they expect. */
const THAI = [
  ["ๅ", "/", "-", "ภ", "ถ", "ุ", "ึ", "ค", "ต", "จ", "ข", "ช"],
  ["ๆ", "ไ", "ำ", "พ", "ะ", "ั", "ี", "ร", "น", "ย", "บ", "ล"],
  ["ฟ", "ห", "ก", "ด", "เ", "้", "่", "า", "ส", "ว", "ง", "ฃ"],
  ["ผ", "ป", "แ", "อ", "ิ", "ื", "ท", "ม", "ใ", "ฝ"],
];
const THAI_SHIFT = [
  ["+", "๑", "๒", "๓", "๔", "ู", "฿", "๕", "๖", "๗", "๘", "๙"],
  ["๐", '"', "ฎ", "ฑ", "ธ", "ํ", "๊", "ณ", "ฯ", "ญ", "ฐ", ","],
  ["ฤ", "ฆ", "ฏ", "โ", "ฌ", "็", "๋", "ษ", "ศ", "ซ", ".", "ฅ"],
  ["(", ")", "ฉ", "ฮ", "ฺ", "์", "?", "ฒ", "ฬ", "ฦ"],
];
const LATIN = [
  ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "&"],
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "'", "."],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l", ",", "!", "?"],
  ["z", "x", "c", "v", "b", "n", "m", "/", "(", ")"],
];

/** Vowels and tone marks have no base of their own, so they are shown on a dotted circle. */
const COMBINING_MARK = /^[ัิ-ฺ็-๎]$/;

function KeyLabel({ value }: { value: string }) {
  return COMBINING_MARK.test(value) ? <span aria-hidden="true">{`◌${value}`}</span> : value;
}

/** Removes one code point. Deleting a tone mark must not remove its consonant. */
export function deleteLast(value: string) {
  return Array.from(value).slice(0, -1).join("");
}

export function ThaiKeyboard({
  value,
  maxLength,
  onChange,
}: {
  value: string;
  maxLength: number;
  /** Takes an update function: taps faster than a render must not lose characters. */
  onChange: (update: (current: string) => string) => void;
}) {
  const [language, setLanguage] = useState<"thai" | "latin">("thai");
  const [shifted, setShifted] = useState(false);

  const rows =
    language === "latin"
      ? LATIN.map((row) => (shifted ? row.map((key) => key.toUpperCase()) : row))
      : shifted
        ? THAI_SHIFT
        : THAI;
  const full = value.length >= maxLength;

  const type = (key: string) => {
    onChange((current) =>
      current.length + key.length > maxLength ? current : current + key,
    );
    setShifted(false);
  };

  return (
    <div className="keyboard" role="group" aria-label="แป้นพิมพ์">
      {rows.slice(0, 3).map((row, index) => (
        <div className="keyboard__row" key={index}>
          {row.map((key) => (
            <button
              key={key}
              type="button"
              className="key"
              aria-label={key}
              disabled={full}
              onClick={() => type(key)}
            >
              <KeyLabel value={key} />
            </button>
          ))}
        </div>
      ))}
      <div className="keyboard__row">
        <button
          type="button"
          className="key key--control key--wide"
          aria-pressed={shifted}
          onClick={() => setShifted((current) => !current)}
        >
          ยกแป้น
        </button>
        {rows[3]?.map((key) => (
          <button
            key={key}
            type="button"
            className="key"
            aria-label={key}
            disabled={full}
            onClick={() => type(key)}
          >
            <KeyLabel value={key} />
          </button>
        ))}
        <button
          type="button"
          className="key key--control key--wide"
          disabled={!value}
          onClick={() => onChange(deleteLast)}
        >
          ลบ
        </button>
      </div>
      <div className="keyboard__row">
        <button
          type="button"
          className="key key--control key--wide"
          onClick={() => {
            setLanguage((current) => (current === "thai" ? "latin" : "thai"));
            setShifted(false);
          }}
        >
          {language === "thai" ? "ABC" : "กขค"}
        </button>
        <button
          type="button"
          className="key key--space"
          disabled={full || !value || value.endsWith(" ")}
          onClick={() => type(" ")}
        >
          เว้นวรรค
        </button>
      </div>
    </div>
  );
}
