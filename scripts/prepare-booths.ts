import {readFileSync,writeFileSync,renameSync} from "node:fs";
import {validatePack,groupKeys} from "../src/lib/local-pack";

const dir = "claudedocs/staging/";
const read = (name:string) => JSON.parse(readFileSync(dir + name,"utf8"));
const rows: {enabled:boolean;status:string;position:string;level:string;text:string}[] = read("interview-question-candidates.json").candidates;
if (rows.length !== groupKeys.length*5 || rows.some(r=>r.enabled !== false || r.status !== "pending_staff_review"))
  throw Error("Expected disabled rehearsal questions");
const questions = Object.fromEntries(groupKeys.map(key=>[key,rows.filter(r=>r.position+"/"+r.level===key).map(r=>r.text)]));
const pack = validatePack({...read("booth-examples.json"), questions});
const path = dir+"booths.local.json";
writeFileSync(path+".tmp",JSON.stringify(pack,null,2));
renameSync(path+".tmp",path);
console.log("Rehearsal pack",Object.keys(pack.scenes).length,rows.length,Object.keys(pack.scripts).length);
