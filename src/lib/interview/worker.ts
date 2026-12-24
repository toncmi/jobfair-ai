import {english,personalize,extra} from "./bank";
import { localPack } from "../local-pack";
import { randomInt, randomUUID } from "node:crypto";
import { Prisma } from "../../generated/prisma/client";
import { AiError, resolveModels, type AiProvider } from "../ai";
import { db } from "../db";
import { artifactExpiry, recordUsage, type LoadedJob } from "../job-support";
import { deleteStoredFile, readStoredFile, saveStoredFile } from "../storage";
import {
  evaluationSchema,
  questionsSchema,
  totalScore,
  trimEvaluationOutput,
  type InterviewSetup,
} from "./content";
import {
  buildEvaluationPrompt,
  buildQuestionsPrompt,
  EVALUATION_SCHEMA,
  EVALUATION_SYSTEM_PROMPT,
  questionCount,
  QUESTIONS_SCHEMA,
  QUESTIONS_SYSTEM_PROMPT,
} from "./prompts";
import { renderInterviewReport } from "./report-pdf";

function shuffle<T>(items: T[]) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/**
 * Questions written by staff come first. The model writes them only when the bank
 * has too few for this position and level.
 */
export async function runQuestions(job: LoadedJob, provider: AiProvider) {
  const { setup } = job.input as { setup: InterviewSetup };
  const models = resolveModels(job.session.kiosk.config?.modelConfig);
  const wanted = questionCount(setup.mode);

  if (setup.language==="en") {
return english(setup,wanted);
  }
  const bank = await db.interviewQuestion.findMany({
    where: { position: setup.position, level: setup.level, enabled: true },
    select: { text: true },
  });
  if (bank.length >= wanted) {
    return { questions: personalize(setup,shuffle(bank.map((item) => item.text)).slice(0, wanted)) };
  }

  const rehearsal = localPack()?.questions[setup.position + "/" + setup.level];
  if (rehearsal) {
    const questions = [...new Set([...bank.map(item => item.text), ...shuffle([...rehearsal])])];
    questions.push(...extra);
    return { questions: personalize(setup,shuffle([...new Set(questions)].slice(0, wanted))) };
  }

  const { value, usage } = await provider.generateJson({
    model: models.text,
    system: QUESTIONS_SYSTEM_PROMPT,
    prompt: buildQuestionsPrompt(setup),
    schemaName: "interview_questions",
    schema: QUESTIONS_SCHEMA,
  });
  await recordUsage(job, usage);

  const parsed = questionsSchema.safeParse(value);
  if (!parsed.success || parsed.data.questions.length < wanted) {
    throw new AiError("AI_BAD_OUTPUT", true);
  }
  return { questions: personalize(setup,parsed.data.questions.slice(0, wanted)) };
}

/** The recording is deleted as soon as there is text, whichever way the run ends. */
export async function runTranscribe(job: LoadedJob, provider: AiProvider) {
  const { voiceArtifactId, position } = job.input as { voiceArtifactId: string; position: number };
  const models = resolveModels(job.session.kiosk.config?.modelConfig);

  const voice = await db.artifact.findFirst({
    where: { id: voiceArtifactId, sessionId: job.sessionId, deletedAt: null },
  });
  if (!voice) throw new Error("Recording is no longer available");

  const interview=await db.aiJob.findFirst({where:{sessionId:job.sessionId,type:"interview_questions",status:"SUCCEEDED"},orderBy:{createdAt:"desc"},select:{input:true}});
  const language=(interview?.input as {setup?:InterviewSetup}|null)?.setup?.language;
  const { text, usage } = await provider.transcribe({
    model: models.transcribe,
    audio: await readStoredFile(voice.storagePath),
    format: "wav",
    language: language==="en"?"en":"th",
    sensitive: true,
  });
  await recordUsage(job, usage);

  await deleteStoredFile(voice.storagePath);
  await db.artifact.update({ where: { id: voice.id }, data: { deletedAt: new Date() } });

  return { position, text };
}

export async function runReport(job: LoadedJob, provider: AiProvider) {
  const { setup } = job.input as { setup: InterviewSetup };
  const models = resolveModels(job.session.kiosk.config?.modelConfig);

  const answers = await db.interviewAnswer.findMany({
    where: { sessionId: job.sessionId },
    orderBy: { position: "asc" },
  });

  const { value, usage } = await provider.generateJson({
    model: models.evaluate,
    system: EVALUATION_SYSTEM_PROMPT,
    prompt: buildEvaluationPrompt(
      setup,
      answers.map((answer) => ({
        question: answer.questionText,
        answer: answer.transcript,
        skipped: answer.skipped,
      })),
    ),
    schemaName: "interview_evaluation",
    schema: EVALUATION_SCHEMA,
  });
  await recordUsage(job, usage);

  const parsed = evaluationSchema.safeParse(trimEvaluationOutput(value));
  if (!parsed.success) throw new AiError("AI_BAD_OUTPUT", true);
  const evaluation = parsed.data;
  const total = totalScore(evaluation.scores);

  const fields = {
    scores: evaluation.scores as unknown as Prisma.InputJsonValue,
    strengths: evaluation.strengths as unknown as Prisma.InputJsonValue,
    improve: evaluation.improvements as unknown as Prisma.InputJsonValue,
    examples: evaluation.guidance as unknown as Prisma.InputJsonValue,
    totalScore: total,
  };
  await db.interviewReport.upsert({
    where: { sessionId: job.sessionId },
    update: fields,
    create: { sessionId: job.sessionId, ...fields },
  });

  const pdf = await renderInterviewReport(setup, evaluation);
  const storagePath = `${job.sessionId}/report-${randomUUID()}.pdf`;
  await saveStoredFile(storagePath, pdf);
  await db.artifact.create({
    data: {
      sessionId: job.sessionId,
      jobId: job.id,
      kind: "PDF",
      label: "report",
      mimeType: "application/pdf",
      storagePath,
      sizeBytes: pdf.length,
      expiresAt: artifactExpiry(job),
    },
  });

  return { ...evaluation, total };
}
