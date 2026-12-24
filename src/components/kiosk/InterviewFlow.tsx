"use client";

import { withBase } from "@/lib/base-path";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ActivityDefinition } from "@/lib/activities";
import {
  CONTENT_ONLY_NOTICE,
  LEVELS,
  MAX_ANSWER_LENGTH,
  MODES,
  POSITIONS,
  PRACTICE_NOTICE,
  RUBRIC,
  type Evaluation,
} from "@/lib/interview/content";
import { KioskApiError, kioskApi, type Interviewer } from "./api";
import { openMicrophone, prepareRecording, type Microphone } from "./audio";
import { ActionError, Frame, type TicketState } from "./Screens";
import { ThaiKeyboard } from "./ThaiKeyboard";
import { FALLBACK_MESSAGE, messageFor, useJobFollower } from "./useJobFollower";
import { useInterviewerVoice } from "./useInterviewerVoice";
import { LevelMeter, VoiceBar } from "./VoiceBar";

type Step =
  | "position"
  | "level"
  | "mode"
  | "prepare"
  | "waitQuestions"
  | "asking"
  | "question"
  | "recording"
  | "transcribing"
  | "review"
  | "typing"
  | "waitReport"
  | "noAnswers"
  | "report"
  | "qr";

interface Choice {
  id: string;
  label: string;
}

const HEARD_NOTHING = "ไม่ได้ยินเสียงพูด พูดใกล้ไมค์อีกครั้ง หรือพิมพ์คำตอบแทน";
const TRANSCRIBE_FAILED = "ถอดเสียงไม่สำเร็จ พูดอีกครั้งหรือพิมพ์คำตอบแทน";
/** The kiosk shows the main points so they fit one screen. The PDF has them all. */
const SCREEN_LIST_LIMIT = 3;
/** Quiet this long after speaking ends the answer, as a person would hear it. */
const END_OF_ANSWER_SILENCE_MS = 2500;
const MIC_OPEN_TIMEOUT_MS = 6000;
const SPEAKING_LEVEL = 0.15;
const QUIET_LEVEL = 0.06;
/** The answer is kept and the interview moves on after this, unless the visitor touches. */
const REVIEW_SECONDS = 6;
const ACKS = ["ack0", "ack1", "ack2"] as const;
const silent = () => 0;
const POSITION_IMAGES: Record<string, string> = {
  sales: "business-person.jpg",
  "customer-service": "business-person.jpg",
  admin: "data-analyst.jpg",
  technician: "robot-operator.jpg",
  warehouse: "engineer.jpg",
  restaurant: "business-person.jpg",
  "online-marketing": "designer.jpg",
  accounting: "data-analyst.jpg",
  programmer: "ai-programmer.jpg",
};
const positionImage = (id: string) => POSITION_IMAGES[id] ?? "business-person.jpg";

/** A frame around the interviewer that grows with their voice while they speak. */
function InterviewerPortrait({ interviewer, level }: { interviewer: Interviewer; level: () => number }) {
  const frameRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let frame = 0;
    const draw = () => {
      if (frameRef.current) frameRef.current.style.setProperty("--voice", String(level()));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level]);
  return (
    <div className="interviewer__portrait">
      {/* Shipped with the app; a fictional person. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={withBase(interviewer.imagePath)} alt={`${interviewer.name} ผู้สัมภาษณ์ บุคคลสมมติ`} />
      <span ref={frameRef} className="interviewer__voice" aria-hidden="true">
        <svg className="coach-bot" viewBox="0 0 100 88">
          <rect x="4" y="10" width="92" height="73" rx="30" fill="#081735" stroke="#53edff" strokeWidth="3"/>
          <path d="M50 10V2M1 36v20M99 36v20" stroke="#c5fbff" strokeWidth="5"/>
          <g className="coach-eyes" fill="#73efff"><ellipse cx="32" cy="37" rx="5" ry="10"/><ellipse cx="68" cy="37" rx="5" ry="10"/></g>
          <ellipse className="coach-mouth" cx="50" cy="61" rx="13" ry="2" fill="#82ffdd"/>
        </svg>
      </span>
    </div>
  );
}

/** Answers live only in this component's state, and are gone when it unmounts. */
export function InterviewFlow({
  activity,
  sessionId,
  retentionHours,
  onFinish,
  onHold,
  onSessionGone,
  onTicket,
}: {
  activity: ActivityDefinition;
  sessionId: string;
  retentionHours: number;
  onFinish: (reason: "COMPLETED" | "CANCELLED") => void;
  onHold: (holding: boolean) => void;
  onSessionGone: () => void;
  onTicket: (ticket: TicketState) => void;
}) {
  const [style,setStyle]=useState("hr"),[language,setLanguage]=useState("th"),[previous,setPrevious]=useState("");
  const [step, setStep] = useState<Step>("position");
  const [position, setPosition] = useState<Choice | null>(null);
  const [level, setLevel] = useState<Choice | null>(null);
  const [mode, setMode] = useState<(typeof MODES)[number] | null>(MODES[0]);
  const [micState, setMicState] = useState<"checking" | "ready" | "heard" | "failed">("checking");
  const [questions, setQuestions] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const [practice,setPractice]=useState<Record<number,string>>({});
  const [original,setOriginal]=useState<Record<number,string>>({});
  const [answeredCount, setAnsweredCount] = useState(0);
  const [draft, setDraft] = useState("");
  const [mic, setMic] = useState<Microphone | null>(null);
  const [recordingStartedAt, setRecordingStartedAt] = useState(0);
  const [evaluation, setEvaluation] = useState<(Evaluation & { total: number }) | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [interviewer, setInterviewer] = useState<Interviewer | null>(null);
  const [caption, setCaption] = useState<string | null>(null);
  const [reviewLeft, setReviewLeft] = useState(REVIEW_SECONDS);
  const [typedAnswer, setTypedAnswer] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const abandoned = useRef(false);
  /** Changes whenever the visitor takes over, so a line that ends late does not move the interview. */
  const turn = useRef(0);
  const follow = useJobFollower(onSessionGone);
  const voice = useInterviewerVoice(sessionId);

  useEffect(() => {
    // Set on mount too: React may run this effect twice, and a recording must not be lost.
    abandoned.current = false;
    return () => {
      abandoned.current = true;
    };
  }, []);

  const gone = useCallback(
    (caught: unknown) => {
      if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
        onSessionGone();
        return true;
      }
      return false;
    },
    [onSessionGone],
  );

  const handleRecording = useCallback(
    async (recording: Blob, question: number) => {
      setStep("transcribing");
      try {
        const { wav, silent } = await prepareRecording(recording);
        if (abandoned.current) return;
        if (silent) {
          setError(HEARD_NOTHING);
          setStep("question");
          return;
        }
        const { jobId } = await kioskApi.uploadVoice(sessionId, question, wav);
        follow(
          jobId,
          (job) => {
            const text = (job.output as { text?: string }).text ?? "";
            if (!text) {
              setError(HEARD_NOTHING);
              setStep("question");
              return;
            }
            setDraft(text.slice(0, MAX_ANSWER_LENGTH));
            setError(null);
            setStep("review");
          },
          () => {
            setError(TRANSCRIBE_FAILED);
            setStep("question");
          },
        );
      } catch (caught) {
        if (gone(caught)) return;
        setError(caught instanceof KioskApiError ? messageFor(caught.code) : TRANSCRIBE_FAILED);
        setStep("question");
      }
    },
    [sessionId, follow, gone],
  );

  // The microphone is open only on these two steps. Leaving either stops the hardware.
  useEffect(() => {
    if (step !== "prepare" && step !== "recording") return;
    let cancelled = false;
    let opened: Microphone | undefined;
    let watch: ReturnType<typeof setInterval> | undefined;
    let gaveUp = false;

    const failed = () => {
      setMicState("failed");
      if (step === "recording") {
        setError("เปิดไมโครโฟนไม่ได้ พิมพ์คำตอบแทนได้");
        setStep("question");
      }
    };
    // A permission prompt nobody answers would otherwise leave the screen waiting forever.
    const openTimer = setTimeout(() => {
      if (cancelled) return;
      gaveUp = true;
      failed();
    }, MIC_OPEN_TIMEOUT_MS);

    openMicrophone()
      .then((microphone) => {
        clearTimeout(openTimer);
        if (cancelled || gaveUp) {
          microphone.stop();
          return;
        }
        opened = microphone;
        setMic(microphone);
        if (step === "prepare") {
          setMicState("ready");
          return;
        }
        // Like a person listening: once the visitor has spoken, a pause ends the answer.
        let spokenMs = 0;
        let quietSince = 0;
        watch = setInterval(() => {
          const now = Date.now();
          const loudness = microphone.level();
          if (loudness > SPEAKING_LEVEL) {
            spokenMs += 100;
            quietSince = 0;
          } else if (loudness < QUIET_LEVEL) {
            quietSince ||= now;
          }
          if (spokenMs >= 400 && quietSince && now - quietSince >= END_OF_ANSWER_SILENCE_MS) {
            clearInterval(watch);
            const recorder = recorderRef.current;
            recorderRef.current = null;
            if (recorder && recorder.state !== "inactive") recorder.stop();
          }
        }, 100);
        const chunks: Blob[] = [];
        const recorder = new MediaRecorder(microphone.stream);
        recorder.ondataavailable = (event) => chunks.push(event.data);
        const question = current;
        recorder.onstop = () => {
          if (!abandoned.current && !cancelled) {
            void handleRecording(new Blob(chunks, { type: recorder.mimeType }), question);
          }
        };
        recorder.start();
        recorderRef.current = recorder;
        setRecordingStartedAt(Date.now());
      })
      .catch(() => {
        clearTimeout(openTimer);
        if (cancelled || gaveUp) return;
        failed();
      });

    return () => {
      cancelled = true;
      clearTimeout(openTimer);
      clearInterval(watch);
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      opened?.stop();
      setMic(null);
    };
  }, [step, current, handleRecording]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const holding =
    step === "waitQuestions" ||
    step === "asking" ||
    step === "recording" ||
    step === "transcribing" ||
    step === "waitReport";
  useEffect(() => {
    onHold(holding);
    return () => onHold(false);
  }, [holding, onHold]);

  const ticketStep =
    step === "waitReport" || step === "waitQuestions"
      ? 3
      : step === "report"
        ? 4
        : step === "qr"
          ? 5
          : 2;
  const answers = [position?.label, level?.label, mode?.label].filter(
    (answer): answer is string => Boolean(answer),
  );
  const ticket: TicketState = { step: ticketStep, answers };

  useEffect(() => {
    onTicket(ticket);
    // The ticket is rebuilt each render; only its content matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketStep, answers.join("|"), onTicket]);

  /**
   * The interviewer reads a question aloud, then the microphone opens for the answer,
   * as in a real interview. A touch on another button during the question takes over.
   */
  const askQuestion = useCallback(
    async (index: number, list: string[], lead?: (typeof ACKS)[number] | "intro") => {
      const mine = ++turn.current;
      setPrevious("");setCurrent(index);
      setDraft("");
      setError(null);
      setCaption(null);
      setStep("asking");
      if (lead) {
        await voice.say({ kind: "phrase", id: lead }, setCaption);
        if (abandoned.current || turn.current !== mine) return;
      }
      setCaption(null);
      // Ready the next question while this one is answered.
      if (index + 1 < list.length) void voice.load({ kind: "question", index: index + 1 });
      await voice.say({ kind: "question", index });
      if (abandoned.current || turn.current !== mine) return;
      if (micState === "failed") {
        setStep("question");
      } else {
        setRecordingStartedAt(0);
        setStep("recording");
      }
    },
    [voice, micState],
  );

  /** The visitor took over (skip, type, stop): the interviewer stops talking. */
  const takeOver = () => {
    turn.current += 1;
    voice.stop();
  };

  const startInterview = async () => {
    if (!position || !level || !mode) return;
    setError(null);
    setStep("waitQuestions");
    try {
      const started = await kioskApi.startInterview(sessionId, {
        position: position.id,
        level: level.id,
        mode: mode.id,style,language,
      });
      setInterviewer(started.interviewer);
      void voice.load({ kind: "phrase", id: "intro" });
      follow(
        started.jobId,
        (job) => {
          const list = (job.output as { questions: string[] }).questions;
          setQuestions(list);
          void askQuestion(0, list, "intro");
        },
        (message) => {
          setError(message);
          setStep("prepare");
        },
      );
    } catch (caught) {
      if (gone(caught)) return;
      setError(messageFor(caught instanceof KioskApiError ? caught.code : null));
      setStep("prepare");
    }
  };

  const requestReport = async () => {
    setError(null);
    setStep("waitReport");
    try {
      const { jobId } = await kioskApi.finishInterview(sessionId);
      follow(
        jobId,
        (job) => {
          setEvaluation(job.output as Evaluation & { total: number });
          setStep("report");
        },
        (message) => {
          setError(message);
          setStep("noAnswers");
        },
      );
    } catch (caught) {
      if (gone(caught)) return;
      setError(messageFor(caught instanceof KioskApiError ? caught.code : null));
      setStep("noAnswers");
    }
  };

  const moveOn = async (answered: number, skipped: boolean) => {
    setDraft("");
    setError(null);
    if (current + 1 < questions.length) {
      // A short, neutral acknowledgement after an answer; none after a skip.
      void askQuestion(current + 1, questions, skipped ? undefined : ACKS[current % ACKS.length]);
    } else if (answered > 0) {
      const mine = ++turn.current;
      setCaption(null);
      setStep("asking");
      await voice.say({ kind: "phrase", id: "closing" }, setCaption);
      if (abandoned.current || turn.current !== mine) return;
      void requestReport();
    } else {
      setStep("noAnswers");
    }
  };

  const saveAndMoveOn = async (input: { transcript?: string; skipped: boolean }) => {
    takeOver();
    setBusy(true);
    setError(null);
    try {
      await kioskApi.saveAnswer(sessionId, { position: current, ...input });
      const answered = input.skipped ? answeredCount : answeredCount + 1;
      if(input.transcript)setOriginal(old=>({...old,[current]:input.transcript!}));
      setAnsweredCount(answered);
      void moveOn(answered, input.skipped);
    } catch (caught) {
      if (!gone(caught)) setError(FALLBACK_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  // The answer is kept automatically after a few seconds, so the conversation flows.
  // Pressing any button leaves this step and cancels it.
  const saveLatest = useRef(saveAndMoveOn);
  saveLatest.current = saveAndMoveOn;
  const draftLatest = useRef(draft);
  draftLatest.current = draft;
  useEffect(() => {
    if (step !== "review" || typedAnswer) return;
    const started = Date.now();
    setReviewLeft(REVIEW_SECONDS);
    const timer = setInterval(() => {
      const left = REVIEW_SECONDS - Math.floor((Date.now() - started) / 1000);
      setReviewLeft(Math.max(0, left));
      if (left <= 0) {
        clearInterval(timer);
        void saveLatest.current({ transcript: draftLatest.current, skipped: false });
      }
    }, 250);
    return () => clearInterval(timer);
  }, [step, typedAnswer]);

  const showQr = async () => {
    setBusy(true);
    setError(null);
    try {
      const { svg } = await kioskApi.issueQr(sessionId);
      setQrSvg(svg);
      setStep("qr");
    } catch (caught) {
      if (!gone(caught)) setError(FALLBACK_MESSAGE);
    } finally {
      setBusy(false);
    }
  };

  const secondary = (label: string, onPress: () => void, disabled = false) => (
    <button
      type="button"
      className="press press--secondary press--even"
      disabled={disabled}
      onClick={onPress}
    >
      {label}
    </button>
  );
  const minor = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--minor" onClick={onPress}>
      {label}
    </button>
  );

  const pick = (
    title: string,
    choices: readonly Choice[],
    onPick: (choice: Choice) => void,
    backLabel: string,
    onBack: () => void,
  ) => (
    <Frame activity={activity} ticket={ticket} tone="station" flush actions={minor(backLabel, onBack)}>
      <div className="question">
        <h1 className="heading">{title}</h1>
      </div>
      <div className="keypad" data-count={choices.length}>
        {choices.map((choice) => (
          <button
            key={choice.id}
            type="button"
            className="keypad__key"
            onClick={() => onPick(choice)}
          >
            {choices === POSITIONS && (
              <span className="interview-choice__art" aria-hidden="true">
                {/* Role scenes are bundled locally with the kiosk. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={withBase(`/careers/${positionImage(choice.id)}`)} alt="" />
              </span>
            )}
            {choices === LEVELS && (
              <span className="interview-choice__symbol" aria-hidden="true">
                {choice.id === "new-graduate" ? (
                  <svg viewBox="0 0 96 72" fill="none">
                    <path d="m10 25 38-18 38 18-38 18L10 25Z" />
                    <path d="M25 33v17c11 10 35 10 46 0V33M85 27v24" />
                    <circle cx="85" cy="56" r="4" />
                  </svg>
                ) : choice.id === "some-experience" ? (
                  <svg viewBox="0 0 96 72" fill="none">
                    <rect x="12" y="20" width="72" height="45" rx="8" />
                    <path d="M34 20v-7a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v7M12 39h72M40 37v7h16v-7" />
                    <path d="M26 54h10m24 0h10" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 96 72" fill="none">
                    <path d="m48 6 11 8 14-1 4 13 12 8-5 13 3 14-14 5-9 11-13-6-13 6-9-11-14-5 3-14-5-13 12-8 4-13 14 1 11-8Z" />
                    <circle cx="48" cy="36" r="16" />
                    <path d="m40 36 6 6 11-13" />
                  </svg>
                )}
              </span>
            )}
            {choices === MODES && (
              <span className="interview-choice__count" aria-hidden="true">
                {choice.id === "short" ? "03" : choice.id==="full"?"05":"08"}
                <small>คำถาม</small>
              </span>
            )}
            <span
              className={choices === POSITIONS ? "interview-choice__label" : "interview-choice__option-label"}
            >
              {choice.label}
            </span>
          </button>
        ))}
      </div>
    </Frame>
  );

  const waiting = (title: string) => (
    <Frame
      activity={activity}
      ticket={ticket}
      working
      tone="station"
      actions={minor("ยกเลิก", () => onFinish("CANCELLED"))}
    >
      <h1 className="heading">{title}</h1>
      <p className="lede">ไม่ต้องแตะจอระหว่างนี้</p>
    </Frame>
  );

  const questionHead = (
    <div className="question-head">
      <span>
        คำถามที่ {current + 1} จาก {questions.length}
      </span>
      {(step === "question" || step === "asking") && (
        <button
          type="button"
          className="edit-button"
          disabled={busy}
          onClick={() => {
            takeOver();
            if (answeredCount > 0) void requestReport();
            else onFinish("CANCELLED");
          }}
        >
          {answeredCount > 0 ? "หยุดและดูผล" : "หยุดสัมภาษณ์"}
        </button>
      )}
    </div>
  );

  switch (step) {
    case "position":
      return pick(
        "อยากซ้อมสัมภาษณ์ตำแหน่งอะไร",
        POSITIONS,
        (choice) => {
          setPosition(choice);
          setStep("level");
        },
        "ยกเลิก",
        () => onFinish("CANCELLED"),
      );

    case "level":
      return pick(
        "คุณมีประสบการณ์เท่าไหร่",
        LEVELS,
        (choice) => {
          setLevel(choice);
          setStep("mode");
        },
        "ย้อนกลับ",
        () => {
          setPosition(null);
          setStep("position");
        },
      );

    case "mode":
      return pick(
        "อยากตอบกี่คำถาม",
        MODES,
        (choice) => {
          setMode(MODES.find((item) => item.id === choice.id) ?? null);
          setMicState("checking");
          setStep("prepare");
        },
        "ย้อนกลับ",
        () => {
          setLevel(null);
          setStep("level");
        },
      );

    case "prepare":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          actions={
            <>
              {secondary("ย้อนกลับ", () => {
                setMode(null);
                setStep("mode");
              })}
              <button type="button" className="press" onClick={() => void startInterview()}>
                {micState === "failed" ? "เริ่มแบบพิมพ์คำตอบ" : "เริ่มสัมภาษณ์"}
              </button>
            </>
          }
        >
          <h1 className="subheading">ก่อนเริ่ม ลองพูดอะไรสักประโยค</h1>
          <div style={{display:"flex",gap:16,fontSize:"1.25rem",flexWrap:"wrap"}}>
          <select aria-label="ผู้สัมภาษณ์" style={{background:"#103567",padding:12,color:"white"}} value={style} onChange={e=>setStyle(e.target.value)}><option value="friendly">พี่ใจดี</option><option value="hr">HR มืออาชีพ</option><option value="manager">ผู้จัดการ</option></select>
          <select aria-label="ภาษาคำถาม" style={{background:"#103567",padding:12,color:"white"}} value={language} onChange={e=>setLanguage(e.target.value)}><option value="th">ภาษาไทย</option><option value="en">English questions</option></select></div>
          {micState === "failed" ? (
            <p className="lede">ไมโครโฟนใช้ไม่ได้ พิมพ์คำตอบแทนได้ และแจ้งเจ้าหน้าที่ถ้าอยากตอบด้วยเสียง</p>
          ) : (
            <>
              {mic && <LevelMeter level={mic.level} onHeard={() => setMicState("heard")} />}
              <p className="lede" aria-live="polite">
                {micState === "heard"
                  ? "ได้ยินเสียงของคุณแล้ว"
                  : "พูดใกล้ไมค์ แถบด้านบนจะขยับตามเสียง ถ้าไม่ขยับ พิมพ์คำตอบแทนได้"}
              </p>
            </>
          )}
          <ul className="consent-list">
            <li>ตอบข้อละไม่เกิน 90 วินาที ข้ามหรือหยุดเมื่อไหร่ก็ได้</li>
            <li>เล่าจากประสบการณ์จริง เรียงตามสถานการณ์ สิ่งที่ทำ และผลลัพธ์</li>
            <li>ไม่ต้องบอกชื่อจริง เบอร์โทร หรือชื่อบริษัท</li>
          </ul>
          <ActionError message={error} />
        </Frame>
      );

    case "waitQuestions":
      return waiting("AI กำลังเตรียมคำถาม");

    case "asking":
    case "question":
    case "recording": {
      const recording = step === "recording";
      const asking = step === "asking";
      const manual = (
        <>
          {secondary("ข้ามคำถาม", () => void saveAndMoveOn({ skipped: true }), busy)}
          {secondary(
            "พิมพ์คำตอบ",
            () => {
              takeOver();
              setTypedAnswer(true);
              setDraft("");
              setError(null);
              setStep("typing");
            },
            busy,
          )}
        </>
      );
      const actions = recording ? (
        mic && recordingStartedAt ? (
          <VoiceBar startedAt={recordingStartedAt} level={mic.level} onStop={stopRecording} />
        ) : (
          <div className="status-band">กำลังเปิดไมโครโฟน</div>
        )
      ) : asking ? (
        <>
          {manual}
          <div className="status-band">{interviewer?.name ?? "ผู้สัมภาษณ์"} กำลังพูด</div>
        </>
      ) : (
        <>
          {manual}
          {micState !== "failed" && (
            <button
              type="button"
              className="press"
              disabled={busy}
              onClick={() => {
                setError(null);
                setRecordingStartedAt(0);
                setStep("recording");
              }}
            >
              เริ่มพูด
            </button>
          )}
        </>
      );
      const words = questions[current];
      return (
        <Frame activity={activity} ticket={ticket} tone="station" flush actions={actions}>
          <div className="interviewer">
            {interviewer && (
              <InterviewerPortrait interviewer={interviewer} level={asking ? voice.level : silent} />
            )}
            <div className="interviewer__talk">
              {interviewer && (
                <p className="interviewer__who">
                  {interviewer.name} {style==="manager"?"ผู้จัดการ":style==="friendly"?"โค้ชฝึกสัมภาษณ์":interviewer.role}
                </p>
              )}
              {questionHead}
              {asking && caption && <p className="interviewer__said">&ldquo;{caption}&rdquo;</p>}
              <h1 className="question-text">{words}</h1>
              {recording && <p className="interviewer__turn">ถึงตาคุณ พูดได้เลย พูดจบแล้วรอสักครู่ ระบบจะไปต่อเอง</p>}
              <ActionError message={error} />
            </div>
          </div>
        </Frame>
      );
    }

    case "transcribing":
      return waiting("กำลังถอดเสียงคำตอบของคุณ");

    case "review":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          actions={
            <>
              {micState !== "failed" &&
                secondary(
                  "พูดใหม่",
                  () => {
                    setPrevious(draft);setDraft("");
                    setTypedAnswer(false);
                    setRecordingStartedAt(0);
                    setStep("recording");
                  },
                  busy,
                )}
              {secondary("แก้ข้อความ", () => { setPrevious(draft);setTypedAnswer(true); setStep("typing"); }, busy)}
              <button
                type="button"
                className="press"
                disabled={busy}
                onClick={() => void saveAndMoveOn({ transcript: draft, skipped: false })}
              >
                {typedAnswer ? "ใช้คำตอบนี้" : `ใช้คำตอบนี้ (${reviewLeft})`}
              </button>
            </>
          }
        >
          <h1 className="subheading subheading--first">{questions[current]}</h1>{previous && previous!==draft && <p>คำตอบเดิม • {previous}</p>}
          <p className="heard-label">{typedAnswer ? "คำตอบของคุณ" : "ระบบได้ยินว่า"}</p>
          <p className="heard-text">{draft}</p>
          <p className="fine-print">{typedAnswer ? "ตรวจคำตอบแล้วกดใช้คำตอบนี้เพื่อไปต่อ" : "ระบบอาจฟังผิดได้ แก้ข้อความก่อนส่งประเมินได้"}</p>
          <ActionError message={error} />
        </Frame>
      );

    case "typing":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <>
              {secondary("ย้อนกลับ", () => setStep(draft ? "review" : "question"))}
              <button
                type="button"
                className="press"
                disabled={!draft.trim()}
                onClick={() => setStep("review")}
              >
                ใช้ข้อความนี้
              </button>
            </>
          }
        >
          <div className="typing typing--long">
            <h1 className="typing__title">{questions[current]}</h1>
            <output className="typing__value typing__value--long">
              <span>
                {draft}
                <span className="typing__caret" aria-hidden="true" />
              </span>
            </output>
          </div>
          {language==="en"?<textarea aria-label="Answer" lang="en" placeholder="Type your answer" className="english-answer" value={draft} maxLength={MAX_ANSWER_LENGTH} onChange={e=>setDraft(e.target.value)}/>:<ThaiKeyboard value={draft} maxLength={MAX_ANSWER_LENGTH} onChange={setDraft} />}
        </Frame>
      );

    case "waitReport":
      return waiting("AI กำลังประเมินคำตอบของคุณ");

    case "noAnswers":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          actions={
            <>
              {answeredCount > 0 && secondary("ลองประเมินอีกครั้ง", () => void requestReport())}
              <button type="button" className="press" onClick={() => onFinish("COMPLETED")}>
                จบการใช้งาน
              </button>
            </>
          }
        >
          <h1 className="heading">
            {answeredCount > 0 ? "สร้างรายงานไม่สำเร็จ" : "ยังไม่มีคำตอบให้ประเมิน"}
          </h1>
          <p className="lede">
            {answeredCount > 0
              ? "คำตอบของคุณยังอยู่ ลองประเมินอีกครั้งได้"
              : "คุณข้ามทุกคำถาม จึงไม่มีรายงาน มาลองใหม่ได้ทุกเมื่อ"}
          </p>
          <ActionError message={error} />
        </Frame>
      );

    case "report":
      return evaluation ? (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          actions={
            <button type="button" className="press" disabled={busy} onClick={() => void showQr()}>
              รับทางมือถือ
            </button>
          }
        >
          <div className="report">
            <section>
              <h1 className="subheading subheading--first">คะแนนรายด้าน</h1>
              <ul className="score-list">
                {RUBRIC.map((item) => (
                  <li key={item.id}>
                    <span className="score-list__name">
                      <span>{item.label}</span>
                      <span>{evaluation.scores[item.id]}</span>
                    </span>
                    <span className="score-list__track">
                      <span
                        className="score-list__fill"
                        style={{ transform: `scaleX(${evaluation.scores[item.id] / 100})` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
              <p className="score-total">คะแนนรวม {evaluation.total} จาก 100</p>
              <p className="fine-print">{PRACTICE_NOTICE}</p>
              <p className="fine-print">{CONTENT_ONLY_NOTICE}</p>
              <details><summary>ฝึกตอบซ้ำและเทียบคำตอบ</summary>
                <p className="fine-print">ฝึกบนจอนี้เท่านั้น คะแนนและรายงานยังเป็นของรอบแรก</p>
                {questions.map((q,i)=>original[i]&&<details key={i}><summary>{q}</summary>
                  <p>คำตอบเดิม • {original[i]}</p>
                  <textarea className="english-answer" aria-label={q} placeholder="ลองตอบอีกครั้ง" maxLength={MAX_ANSWER_LENGTH} value={practice[i]??""} onChange={e=>setPractice({...practice,[i]:e.target.value})}/>
                </details>)}
              </details>
            </section>
            <section>
              <h2 className="subheading subheading--first">จุดแข็ง</h2>
              <ul className="consent-list report__list">
                {evaluation.strengths.slice(0, SCREEN_LIST_LIMIT).map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
              <details><summary>แนวทางและตัวอย่างคำตอบ</summary>{evaluation.guidance?.map((g,i)=><p key={i}>{g.question} — {g.tip}</p>)}</details><h2 className="subheading">ลองปรับครั้งหน้า</h2>
              <ul className="consent-list report__list">
                {evaluation.improvements.slice(0, SCREEN_LIST_LIMIT).map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
              <ActionError message={error} />
            </section>
          </div>
        </Frame>
      ) : null;

    case "qr":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          actions={
            <button type="button" className="press" onClick={() => onFinish("COMPLETED")}>
              จบการใช้งาน
            </button>
          }
        >
          <div className="qr-layout">
            {qrSvg && (
              // Generated by our own server from our own link.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="qr-layout__code"
                src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`}
                alt="QR Code สำหรับรับรายงาน"
              />
            )}
            <div>
              <h1 className="heading">
                <span className="line">สแกนด้วย</span>
                <span className="line">กล้องมือถือ</span>
              </h1>
              <p className="lede">
                <span className="line">รับรายงานพร้อมแนวทางการตอบ</span>
                <span className="line">ลิงก์ใช้ได้ {retentionHours} ชั่วโมง</span>
              </p>
            </div>
          </div>
        </Frame>
      );
  }
}
