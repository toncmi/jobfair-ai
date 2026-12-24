import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const directory = path.join(root, "claudedocs", "staging");
const { candidates } = JSON.parse(await readFile(path.join(directory, "interview-question-candidates.json"), "utf8"));
const groups = Map.groupBy(candidates, (item) => item.position + "/" + item.level);
const problems = [];
const lines = ["# แบบตรวจคลังคำถามสัมภาษณ์", "", "ร่างสำหรับเจ้าหน้าที่ตรวจ ทุกข้อยังปิดใช้งาน ไม่มีการนำเข้าฐานข้อมูล", "", "กรอกผู้ตรวจ วันที่ และข้อเสนอแก้ไขก่อนเปิดใช้งาน", "", "ผู้ตรวจ __________________ วันที่ __________________", ""];
for (const [group, items] of groups) {
  if (items.length !== 5) problems.push(group + " มีจำนวนข้อไม่ครบ 5");
  lines.push("## " + group, "");
  lines.push("ทักษะงานที่ฝึก — " + items[0].expectedPractice, "", "จุดเน้นระดับ — " + items[0].levelFocus, "");
  for (const [index, item] of items.entries()) {
    if (!item.text.trim() || item.text.length > 200 || item.enabled !== false) problems.push(group + " ข้อ " + (index + 1) + " ไม่ผ่านข้อกำหนด");
    lines.push("- [ ] ข้อ " + (index + 1) + " · " + item.text.length + " ตัวอักษร", "", item.text, "", "ข้อเสนอแก้ไข __________________", "");
  }
}
const repeated = Map.groupBy(candidates, (item) => item.text.split(" กรุณายกตัวอย่าง")[0]);
const repeatedCount = [...repeated.values()].filter((items) => items.length > 1).length;
lines.push("## ผลตรวจโครงสร้าง", "", "- จำนวนทั้งหมด " + candidates.length + " ข้อ ใน " + groups.size + " กลุ่ม", "- ข้อความแกนคำถามซ้ำข้ามระดับ " + repeatedCount + " ชุด", "- ตรวจระดับความยากก่อนนำเข้า ผู้จบใหม่เน้นการเรียนรู้ ระดับกลางเน้นปัญหางานจริง ระดับมีประสบการณ์เน้นกระบวนการและการถ่ายทอด", "- หลีกเลี่ยงการขอชื่อบุคคล บริษัท ลูกค้า และข้อมูลภายในจริง", "- ชุดนี้ยังไม่ยืนยันความหลากหลายเชิงความหมายหรือความเหมาะสมโดยผู้สัมภาษณ์", "");
if (problems.length) throw new Error(problems.join("\n"));
await writeFile(path.join(directory, "interview-question-review.md"), lines.join("\n"), "utf8");
console.log(JSON.stringify({ count: candidates.length, groups: groups.size, repeatedCoreQuestions: repeatedCount, disabled: true }));
