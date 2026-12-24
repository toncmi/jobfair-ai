"use client";

import { LOCAL_PRESENTER } from "@/lib/activities";
import { withBase } from "@/lib/base-path";

import { useEffect, useState } from "react";
import type { ActivityDefinition } from "@/lib/activities";
import { AI_VIDEO_NOTICE, MAX_SCRIPT_LENGTH, type TOPICS } from "@/lib/human/content";
import { KioskApiError, kioskApi, type HumanOptions } from "./api";
import { ActionError, Frame, NoticeScreen, type TicketState } from "./Screens";
import { ThaiKeyboard } from "./ThaiKeyboard";
import { FALLBACK_MESSAGE, messageFor, useJobFollower } from "./useJobFollower";

type Step = "avatar" | "topic" | "how" | "typing" | "waitScript" | "review" | "claim";

function TopicGraphic({ id }: { id: string }) {
  switch (id) {
    case "self-intro":
      return <><circle cx="48" cy="24" r="13" /><path d="M19 68c2-15 13-23 29-23s27 8 29 23" /><path d="M68 15h15m-7.5-7.5v15" /></>;
    case "shop":
      return <><path d="M14 32h68l-7-19H21l-7 19Z" /><path d="M18 32v42h60V32M34 74V49h27v25" /><path d="M14 32c0 8 12 8 12 0 0 8 12 8 12 0 0 8 12 8 12 0 0 8 12 8 12 0 0 8 12 8 12 0" /></>;
    case "event":
      return <><rect x="13" y="18" width="70" height="56" rx="8" /><path d="M29 10v16m38-16v16M13 34h70" /><path d="m48 43 4.5 9 10 1.5-7.2 7 1.7 10L48 66l-9 4.5 1.7-10-7.2-7 10-1.5L48 43Z" /></>;
    case "dream-job":
      return <><path d="m48 8 10 24 26 2-20 17 7 25-23-14-23 14 7-25-20-17 26-2L48 8Z" /><circle cx="48" cy="47" r="8" /></>;
    default:
      return <><circle cx="35" cy="28" r="10" /><circle cx="63" cy="28" r="10" /><path d="M13 67c1-13 9-21 22-21 8 0 14 3 18 9 4-6 10-9 18-9 13 0 21 8 22 21" /><path d="m48 66-7-7a7 7 0 0 1 10-10l2 2 2-2a7 7 0 0 1 10 10l-7 7-5 4-5-4Z" /></>;
  }
}

function ScriptMethodGraphic({ ai }: { ai: boolean }) {
  return ai ? (
    <svg viewBox="0 0 96 72" fill="none" aria-hidden="true">
      <path d="m48 7 7 23 23 7-23 7-7 23-7-23-23-7 23-7 7-23Z" />
      <path d="m78 8 3 9 9 3-9 3-3 9-3-9-9-3 9-3 3-9ZM20 48l3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8Z" />
    </svg>
  ) : (
    <svg viewBox="0 0 96 72" fill="none" aria-hidden="true">
      <rect x="18" y="9" width="56" height="58" rx="7" />
      <path d="M34 9V5h24v4M30 29h32M30 40h25M30 51h17" />
      <path d="m57 57 17-17 8 8-17 17-11 3 3-11Z" />
    </svg>
  );
}

const examples: Record<(typeof TOPICS)[number]["id"], string> = {
  "self-intro": "สวัสดี ฉันชอบถ่ายภาพและเล่าเรื่อง เคยช่วยเพื่อนทำคลิปแนะนำชมรม ตอนนี้อยากฝึกตัดต่อเพื่อทำงานด้านสื่อดิจิทัล",
  shop: "แวะมาชิมขนมปังอบใหม่กันไหม วันนี้มีทั้งขนมปังฟักทองเนื้อนุ่มและขนมปังงาดำหอมกรุ่น เลือกชิ้นโปรดไว้ทานคู่กับกาแฟได้เลย",
  event: "กำลังมองหางานอยู่หรือเปล่า มาเริ่มที่งานจ๊อบแฟร์เชียงใหม่ ลองซ้อมสัมภาษณ์กับเอไอ แล้วนำคำแนะนำไปฝึกก่อนสมัครงานจริง",
  "dream-job": "ฉันอยากเป็นนักออกแบบเกม เพราะชอบคิดปริศนาให้เพื่อนเล่น ก้าวแรกของฉันคือสร้างเกมสั้น ๆ แล้วดูว่าเพื่อนสนุกกับด่านไหนที่สุด",
  community: "หนังสือที่เราอ่านจบแล้วอาจเป็นเล่มโปรดของใครอีกคน ชวนเพื่อนบ้านมาจัดมุมแลกหนังสือ เริ่มจากคนละเล่มแล้วแบ่งกันอ่าน",
};

/** Measured from real HeyGen Thai speech: about 11 characters a second. */
const CHARACTERS_PER_SECOND = 11;

function speakingSeconds(script: string) {
  return Math.max(1, Math.round(Array.from(script.trim()).length / CHARACTERS_PER_SECOND));
}

export function HumanFlow({
  activity,
  sessionId,
  onFinish,
  onHold,
  onSessionGone,
  onTicket,
}: {
  activity: ActivityDefinition;
  sessionId: string;
  onFinish: (reason: "COMPLETED" | "CANCELLED") => void;
  onHold: (holding: boolean) => void;
  onSessionGone: () => void;
  onTicket: (ticket: TicketState) => void;
}) {
  const [options, setOptions] = useState<HumanOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [optionsAttempt, setOptionsAttempt] = useState(0);
  const [step, setStep] = useState<Step>("avatar");
  const [avatar, setAvatar] = useState<HumanOptions["avatars"][number] | null>(null);
  const [topic, setTopic] = useState<HumanOptions["topics"][number] | null>(null);
  const [script, setScript] = useState("");
  const [draft, setDraft] = useState("");
  const example = topic?.example ?? (topic && Object.hasOwn(examples, topic.id) ? examples[topic.id as keyof typeof examples] : undefined);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const follow = useJobFollower(onSessionGone);

  useEffect(() => {
    let live = true;
    setOptionsLoading(true);
    setOptionsFailed(false);
    setError(null);
    kioskApi
      .humanOptions()
      .then((loaded) => {
        if (live) setOptions(loaded);
      })
      .catch(() => {
        if (live) {
          setOptionsFailed(true);
          setError(FALLBACK_MESSAGE);
        }
      })
      .finally(() => live && setOptionsLoading(false));
    return () => {
      live = false;
    };
  }, [optionsAttempt]);

  const holding = step === "waitScript" || busy;
  useEffect(() => {
    onHold(holding);
    return () => onHold(false);
  }, [holding, onHold]);

  const ticketStep = step === "claim" ? 5 : step === "waitScript" ? 3 : 2;
  const ticket: TicketState = {
    step: ticketStep,
    answers: [avatar?.name, topic?.label].filter((item): item is string => Boolean(item)),
    qrSvg: step === "claim" ? (qrSvg ?? undefined) : undefined,
  };

  useEffect(() => {
    onTicket(ticket);
    // The ticket is rebuilt each render; only its content matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketStep, avatar?.name, topic?.label, qrSvg, onTicket]);

  const gone = (caught: unknown) => {
    if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
      onSessionGone();
      return true;
    }
    return false;
  };

  const writeWithAi = async () => {
    if (!avatar || !topic) return;
    setError(null);
    if (LOCAL_PRESENTER) {
      const fallback = examples[topic.id as keyof typeof examples];
      setScript(script === fallback && example ? example : fallback);
      setStep("review");
      return;
    }
    setStep("waitScript");
    try {
      const { jobId } = await kioskApi.startScript(sessionId, { avatarId: avatar.id, topic: topic.id });
      follow(
        jobId,
        (job) => {
          setScript((job.output as { script: string }).script);
          setStep("review");
        },
        (message) => {
          setError(message);
          setStep(script ? "review" : "how");
        },
      );
    } catch (caught) {
      if (gone(caught)) return;
      setError(messageFor(caught instanceof KioskApiError ? caught.code : null));
      setStep(script ? "review" : "how");
    }
  };

  const makeVideo = async () => {
    if (!avatar || !topic) return;
    setBusy(true);
    setError(null);
    try {
      const { svg } = await kioskApi.startVideo(sessionId, {
        avatarId: avatar.id,
        topic: topic.id,
        script: script.trim(),
      });
      setQrSvg(svg);
      setStep("claim");
    } catch (caught) {
      if (gone(caught)) return;
      // A refused script comes with a reason written for the visitor.
      setError(
        caught instanceof KioskApiError && caught.code === "SCRIPT_REJECTED"
          ? caught.userMessage
          : messageFor(caught instanceof KioskApiError ? caught.code : null),
      );
    } finally {
      setBusy(false);
    }
  };

  const minor = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--minor" onClick={onPress}>
      {label}
    </button>
  );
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

  if (options && options.avatars.length === 0) {
    return (
      <NoticeScreen
        activity={activity}
        title="กิจกรรมนี้ปิดอยู่ชั่วคราว"
        detail="ยังไม่มีพิธีกรที่พร้อมใช้งาน สอบถามเจ้าหน้าที่ประจำจุดได้เลย"
      />
    );
  }

  if (!options) {
    return (
      <Frame
        activity={activity}
        ticket={ticket}
        working={optionsLoading}
        tone="station"
        actions={
          <>
            {optionsFailed && (
              <button
                type="button"
                className="press press--secondary press--even"
                onClick={() => setOptionsAttempt((attempt) => attempt + 1)}
              >
                ลองอีกครั้ง
              </button>
            )}
            {minor("ยกเลิก", () => onFinish("CANCELLED"))}
          </>
        }
      >
        <h1 className="heading">{optionsFailed ? "โหลดรายชื่อพิธีกรไม่ได้" : "กำลังเตรียมพิธีกร"}</h1>
        <p className="lede">
          {optionsFailed ? "ตรวจการเชื่อมต่อแล้วแตะลองอีกครั้ง หรือแจ้งเจ้าหน้าที่ประจำจุด" : "กำลังตรวจสอบรายการที่พร้อมใช้งาน"}
        </p>
        <ActionError message={optionsFailed ? error : null} />
      </Frame>
    );
  }

  switch (step) {
    case "avatar":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          flush
          actions={minor("ยกเลิก", () => onFinish("CANCELLED"))}
        >
          <div className="question">
            <h1 className="heading">เลือกพิธีกร</h1>
            <ActionError message={error} />
          </div>
          <div className="presenters">
            {options?.avatars.map((item) => (
              <button
                key={item.id}
                type="button"
                className="presenter"
                onClick={() => {
                  setAvatar(item);
                  setStep("topic");
                }}
              >
                {/* Shipped with the app; small, fixed images. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={withBase(item.imagePath)} alt="" />
                <span className="presenter__name">{item.name}</span>
              </button>
            ))}
          </div>
        </Frame>
      );

    case "topic":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          flush
          actions={minor("ย้อนกลับ", () => {
            setAvatar(null);
            setStep("avatar");
          })}
        >
          <div className="question">
            <h1 className="heading">วิดีโอนี้พูดเรื่องอะไร</h1>
          </div>
          <div className="keypad">
            {options?.topics.map((item) => (
              <button
                key={item.id}
                type="button"
                className="keypad__key human-choice"
                onClick={() => {
                  setTopic(item);
                  setStep("how");
                }}
              >
                <span className="human-choice__art" aria-hidden="true">
                  <svg viewBox="0 0 96 82" fill="none"><TopicGraphic id={item.id} /></svg>
                </span>
                <span className="human-choice__label">{item.label}</span>
                <small className="human-choice__hint">{item.hint}</small>
              </button>
            ))}
          </div>
        </Frame>
      );

    case "how":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          flush
          actions={minor("ย้อนกลับ", () => {
            setTopic(null);
            setError(null);
            setScript("");
            setDraft("");
            setStep("topic");
          })}
        >
          <div className="question">
            <h1 className="heading">อยากเริ่มเขียนบทแบบไหน</h1>
            <ActionError message={error} />
          </div>
          <div className="keypad" data-count={example ? 3 : 2}>
            {example && (
              <button type="button" className="keypad__key human-method" onClick={() => {
                setError(null);
                setScript(example);
                setStep("review");
              }}>
                <span className="human-method__art" aria-hidden="true">
                  <svg viewBox="0 0 96 72" fill="none">
                    <path d="M48 18Q32 6 8 12v46q24-6 40 6 16-12 40-6V12Q64 6 48 18v46M18 26h18M18 36h14M60 26h18M60 36h14" />
                  </svg>
                </span>
                <span className="human-choice__label">ใช้บทตัวอย่าง</span>
                <small className="human-choice__hint">อ่านและปรับบทตามหัวข้อได้ทันที</small>
              </button>
            )}
            <button type="button" className="keypad__key human-method" onClick={() => void writeWithAi()}>
              <span className="human-method__art"><ScriptMethodGraphic ai /></span>
              <span className="human-choice__label">{LOCAL_PRESENTER ? "ลองอีกสำนวน" : "ให้ AI ช่วยเขียน"}</span>
              <small className="human-choice__hint">ได้บทตั้งต้น แล้วแก้ไขก่อนสร้างวิดีโอ</small>
            </button>
            <button
              type="button"
              className="keypad__key human-method"
              onClick={() => {
                setError(null);
                setStep("typing");
              }}
            >
              <span className="human-method__art"><ScriptMethodGraphic ai={false} /></span>
              <span className="human-choice__label">เขียนบทเอง</span>
              <small className="human-choice__hint">พิมพ์ข้อความด้วยตัวเองได้เต็มที่</small>
            </button>
          </div>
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
              {secondary("ย้อนกลับ", () => {
                setDraft(script);
                setStep(script ? "review" : "how");
              })}
              <button
                type="button"
                className="press"
                disabled={!draft.trim()}
                onClick={() => {
                  setError(null);
                  setScript(draft.trim());
                  setStep("review");
                }}
              >
                ใช้บทนี้
              </button>
            </>
          }
        >
          <div className="typing typing--long">
            <h1 className="typing__title">
              บทพูด {draft.length}/{MAX_SCRIPT_LENGTH} ตัวอักษร · ประมาณ {draft.trim() ? speakingSeconds(draft) : 0} วินาที · งดใส่ข้อมูลส่วนตัว
            </h1>
            <output className="typing__value typing__value--long">
              <span>
                {draft}
                <span className="typing__caret" aria-hidden="true" />
              </span>
            </output>
          </div>
          <ThaiKeyboard value={draft} maxLength={MAX_SCRIPT_LENGTH} onChange={setDraft} />
        </Frame>
      );

    case "waitScript":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          working
          tone="station"
          actions={minor("ยกเลิก", () => onFinish("CANCELLED"))}
        >
          <h1 className="heading">กำลังเตรียมบทพูด</h1>
          <p className="lede">ไม่ต้องแตะจอระหว่างนี้ แก้บทได้ก่อนสร้างวิดีโอ</p>
        </Frame>
      );

    case "review":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <>
              {secondary("แก้บท", () => { setDraft(script); setStep("typing"); }, busy)}
              {secondary(LOCAL_PRESENTER ? "เปลี่ยนบทตัวอย่าง" : "ให้ AI เขียนใหม่", () => void writeWithAi(), busy)}
              <button
                type="button"
                className="press"
                disabled={busy || !script.trim()}
                onClick={() => void makeVideo()}
              >
                {busy ? "กำลังตรวจบท" : "สร้างวิดีโอ"}
              </button>
            </>
          }
        >
          <div className="teleprompter-layout">
            {avatar && (
              // Shipped with the app; small, fixed images.
              // eslint-disable-next-line @next/next/no-img-element
              <img className="teleprompter-layout__presenter" src={withBase(avatar.imagePath)} alt={avatar.name} />
            )}
            <div className="teleprompter">
              <button type="button" className="script-back" disabled={busy} onClick={() => {
                setError(null);
                setDraft("");
                setScript("");
                setStep("how");
              }}>← ล้างบทแล้วเลือกวิธีใหม่</button>
              <p className="teleprompter__label">
                {avatar?.name} จะพูดว่า ยาวประมาณ {speakingSeconds(script)} วินาที
              </p>
              <p className="teleprompter__script">{script}</p>
              <ActionError message={error} />
            </div>
          </div>
        </Frame>
      );

    case "claim":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          actions={
            <button type="button" className="press" onClick={() => onFinish("COMPLETED")}>
              จบการใช้งาน
            </button>
          }
        >
          <h1 className="headline headline--compact">
            <span>วิดีโอกำลังสร้าง</span>
            <span>ไม่ต้องรอที่นี่</span>
          </h1>
          <p className="lede">
            {LOCAL_PRESENTER && "ต่อ Wi-Fi เดียวกับบูธ แล้ว"}สแกน QR ด้วยกล้องมือถือก่อนกดจบ เก็บลิงก์ไว้เปิดดูเมื่อวิดีโอพร้อม
          </p>
          <p className="fine-print">{LOCAL_PRESENTER ? "พิธีกรการ์ตูนใช้เสียงสังเคราะห์ภาษาไทย" : AI_VIDEO_NOTICE}</p>
        </Frame>
      );
  }
}
