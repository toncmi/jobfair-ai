import "dotenv/config";
import assert from "node:assert/strict";
import {localPack, portraitHint, validatePack, groupKeys} from "../src/lib/local-pack";
import {runQuestions} from "../src/lib/interview/worker";
import {db} from "../src/lib/db";
import {aiQueueStats} from "../src/lib/queues";
import {portraitPrompt} from "../src/lib/photo/worker";
import type {LoadedJob} from "../src/lib/job-support";
import type {AiProvider} from "../src/lib/ai";

async function check() {
  Object.assign(process.env,{NODE_ENV:"development"});
  const pack = localPack();
  assert(pack);
  assert.throws(()=>validatePack({...pack, scripts:{...pack.scripts, shop:"https://example.com"}}));
  const careers = await db.careerCategory.findMany({where:{enabled:true}});
  let scenes=0;
  for (const c of careers) {
    if (!Object.hasOwn(pack.scenes,c.slug)) continue;
    assert(portraitPrompt(portraitHint(c)).includes(pack.scenes[c.slug]!));
    scenes++;
  }
  assert(scenes>0);
  const provider = {generateJson:()=>{throw Error("Unexpected paid call")}} as unknown as AiProvider;
  let local=0;
  for(const key of groupKeys) {
    const [position,level]=key.split("/");
    for(const mode of ["short","full"]) {
      const job = {input:{setup:{position,level,mode}},session:{kiosk:{config:null}}} as unknown as LoadedJob;
      const {questions}=await runQuestions(job,provider);
      assert.equal(new Set(questions).size,mode==="short"?3:5);
      if (questions.some(q=>pack.questions[key]!.includes(q))) local++;
    }
  }
  const res = await fetch("http://127.0.0.1:3900/api/human/options",{headers:{"X-Kiosk":"human"}});
  assert(res.ok);
  const {topics,avatars}=await res.json();
  assert.equal(topics.length,5);
  for(const t of topics) assert.equal(t.example, process.env.NEXT_PUBLIC_LOCAL_PRESENTER === "1" ? pack.scripts[t.id]?.replaceAll("ค่ะ", "ครับ") : pack.scripts[t.id]);
  console.log({scenes, local, cases:groupKeys.length*2, topics:topics.length,avatars:avatars.length,queue:await aiQueueStats()});
  Object.assign(process.env,{NODE_ENV:"production"});
  assert.equal(localPack(),undefined);
  Object.assign(process.env,{NODE_ENV:"development", JOBFAIR_LOCAL_PACK:"0"});
  assert.equal(localPack(),undefined);
  assert.equal(portraitHint(careers[0]!),careers[0]!.promptHint??careers[0]!.nameTh);
}
check().then(()=>process.exit(0),err=>{console.error(err);process.exit(1)});
