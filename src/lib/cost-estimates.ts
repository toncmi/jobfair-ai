/**
 * Rough upper estimates per job, in USD. Used to hold back budget for work that has
 * started but not reported its cost yet, and when a provider reports no cost at all.
 * Real costs measured in Phases 2 to 5 sit below these.
 */
const JOB_COST_ESTIMATE_USD: Record<string, number> = {
  photo_portrait: 0.1,
  photo_career_voice: 0.01,
  photo_custom_career: 0.01,
  business_plan: 0.02,
  business_assets: 0.15,
  interview_questions: 0.01,
  interview_transcribe: 0.01,
  interview_report: 0.05,
  interview_speech: 0.01,
  human_script: 0.01,
  // 15 seconds at $0.05 per second, plus margin.
  human_video: 0.8,
};

export function estimateJobCost(type: string) {
  return JOB_COST_ESTIMATE_USD[type] ?? 0.05;
}
