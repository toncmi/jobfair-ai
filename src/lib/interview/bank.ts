import type { InterviewSetup } from "./content";
export function english(setup:Pick<InterviewSetup,"style"|"position">,wanted=8){
    const role=({"customer-service":"customer service",admin:"office administration",sales:"sales",warehouse:"warehouse operations",restaurant:"restaurant service",accounting:"accounting",programmer:"software development",technician:"technical maintenance","online-marketing":"online marketing"})[setup.position];
    return {questions:[setup.style==="manager"?`How would you measure success in ${role}?`:setup.style==="friendly"?`What excites you about ${role}?`:`Why do you want to work in ${role}?`,"Tell me about a time you solved a problem.","How would you handle a complaint from a customer?","How do you check your work for errors?","Give an example of working with a team.","How do you prioritize competing deadlines?","What skill would you like to improve?","What would you do in your first week?"].slice(0,wanted)};
  }
  export const personalize=(setup:Pick<InterviewSetup,'style'>,questions:string[])=>questions.map((q,i)=>i!==0||!setup.style||setup.style==="hr"?q:((setup.style==="manager"?"ถ้าคุณเป็นผู้รับผิดชอบงานนี้ ":"ลองเล่าให้พี่ฟังหน่อย ")+q).slice(0,300));
export const extra=["เมื่อมีงานเร่งด่วนเข้ามาพร้อมกัน คุณจะจัดลำดับอย่างไร","คุณจะรับมืออย่างไรเมื่อเพื่อนร่วมงานเห็นต่าง","คุณจะวัดผลการทำงานของตัวเองในเดือนแรกอย่างไร"];
