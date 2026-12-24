/** Stage names match the Prisma SessionStage enum. */
export type Stage = "CONSENT" | "ACTIVITY" | "PROCESSING" | "RESULT" | "QR_CODE";

const ALLOWED: Record<Stage, readonly Stage[]> = {
  CONSENT: ["ACTIVITY"],
  ACTIVITY: ["PROCESSING"],
  // Failed generation returns to the activity so the visitor can retry. A video goes
  // straight to its QR code: the visitor does not wait at the kiosk for it.
  PROCESSING: ["RESULT", "ACTIVITY", "QR_CODE"],
  // A visitor may retake from the result screen.
  RESULT: ["QR_CODE", "ACTIVITY"],
  QR_CODE: [],
};

export function canTransition(from: Stage, to: Stage) {
  return ALLOWED[from].includes(to);
}
