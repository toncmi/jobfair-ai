import {expect,it} from "vitest";
import {english,extra,personalize} from "@/lib/interview/bank";
import {POSITIONS,LEVELS,MODES,questionsSchema} from "@/lib/interview/content";
import {validatePack} from "@/lib/local-pack";
import {readFileSync} from "node:fs";


it("offers exactly 3, 5 and 8 questions in each English role and style",()=>{
 expect(MODES.map(m=>m.questions)).toEqual([3,5,8]);
 for(const {id:position} of POSITIONS)for(const style of ["friendly","manager","hr"] as const)for(const m of MODES){
 const {questions}=questionsSchema.parse(english({position,style},m.questions));
 expect(new Set(questions).size).toBe(m.questions);
 expect(questions.join(" ")).not.toContain("undefined");
 }
});
it("can form a full eight-question session for every local position and level",()=>{
 const pack=validatePack(JSON.parse(readFileSync("claudedocs/staging/booths.local.json","utf8")));
 for(const p of POSITIONS)for(const l of LEVELS){
 const questions=[...pack.questions[p.id+"/"+l.id]!,...extra];
 expect(new Set(questions).size).toBe(8);
 for(const style of ["friendly","manager","hr"] as const)questionsSchema.parse({questions:personalize({style},questions)});
 }
});
