import { createThaiDoc, PDF_MUTED } from "../pdf/thai-doc";
import {
  CONTENT_ONLY_NOTICE,
  LEVELS,
  POSITIONS,
  PRACTICE_NOTICE,
  RUBRIC,
  totalScore,
  type Evaluation,
  type InterviewSetup,
} from "./content";

const ROYAL = "#1c3bb8";

export function renderInterviewReport(setup: InterviewSetup, evaluation: Evaluation) {
  const { doc, margin, width, write, heading, finish } = createThaiDoc("รายงานการฝึกสัมภาษณ์");

  write("รายงานการฝึกสัมภาษณ์", { font: "display", size: 26, lineGap: 4 });
  write(POSITIONS.find((item) => item.id === setup.position)?.label ?? "", {
    font: "textBold",
    size: 15,
    lineGap: 0,
  });
  write(LEVELS.find((item) => item.id === setup.level)?.label ?? "", { color: PDF_MUTED });

  doc.y += 6;
  write(`คะแนนรวม ${totalScore(evaluation.scores)} จาก 100`, {
    font: "display",
    size: 20,
    color: ROYAL,
  });
  write(PRACTICE_NOTICE, { size: 10, color: PDF_MUTED });

  heading("คะแนนรายด้าน", ROYAL);
  for (const item of RUBRIC) {
    const score = evaluation.scores[item.id];
    write(`${item.label} (น้ำหนัก ${item.weight}%): ${score}`, { lineGap: 1 });
    const y = doc.y;
    doc.rect(margin, y, width, 6).fill("#dfe3f0");
    doc.rect(margin, y, (width * score) / 100, 6).fill(ROYAL);
    doc.y = y + 14;
  }

  heading("จุดแข็ง", ROYAL);
  for (const item of evaluation.strengths) write(`• ${item}`);

  heading("จุดที่ควรปรับปรุง", ROYAL);
  for (const item of evaluation.improvements) write(`• ${item}`);

  heading("แนวทางการตอบ", ROYAL);
  for (const item of evaluation.guidance) {
    write(item.question, { font: "textBold", lineGap: 0 });
    write(item.tip, { color: PDF_MUTED, lineGap: 2 });
    doc.y += 5;
  }

  doc.y += 12;
  write(CONTENT_ONLY_NOTICE, { size: 10, color: PDF_MUTED });

  return finish();
}
