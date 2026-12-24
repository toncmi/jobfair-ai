import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {createHash} from "node:crypto";
import {english,extra,personalize} from "../src/lib/interview/bank";
import {POSITIONS} from "../src/lib/interview/content";
import {INTERVIEWERS,phrase,englishPhrase,PHRASE_IDS} from "../src/lib/interview/interviewer";
const dir="claudedocs/staging/speech";
mkdirSync(dir,{recursive:true});
const lines=new Set<string>();
for(const id of PHRASE_IDS)for(const n of [3,5,8]){
 lines.add(englishPhrase(id,n));
 for(const who of INTERVIEWERS)lines.add(phrase(who,id,n));
}
const bank=Object.values(JSON.parse(readFileSync("claudedocs/staging/booths.local.json","utf8")).questions).flat() as string[];
for(const style of ["hr","friendly","manager"] as const){
 for(const position of POSITIONS) for(const q of english({position:position.id,style}).questions)lines.add(q);
 for(const q of [...extra,...bank])lines.add(personalize({style},[q])[0]!);
}
writeFileSync(dir+"/lines.json",JSON.stringify([...lines].map(text=>({text,key:createHash("sha256").update(text).digest("hex")}))));
