"use client";


import { useEffect, useState } from "react";
import type { ActivityDefinition } from "@/lib/activities";
import {
  INCOME_DISCLAIMER,
  LOGO_DISCLAIMER,
  MAX_SHOP_NAME_LENGTH,
  MAX_SLOGAN_LENGTH,
  type BusinessPlan,
} from "@/lib/business/content";
import { KioskApiError, kioskApi, kioskFileUrl, type BusinessOptions, type JobStatus } from "./api";
import { ActionError, Frame, type TicketState } from "./Screens";
import { ThaiKeyboard } from "./ThaiKeyboard";
import { FALLBACK_MESSAGE, messageFor, useJobFollower } from "./useJobFollower";

type Step =
  | { name: "category" | "shopName" | "audience" | "style" }
  | { name: "typeShopName" }
  | { name: "waitPlan" | "waitAssets" }
  | { name: "review" }
  | { name: "editField"; field: "brandName" | "slogan" }
  | { name: "result" }
  | { name: "qr" };

interface Choice {
  id: string;
  label: string;
}

/** Everything a visitor sees here lives in this component's state, and is gone when it unmounts. */
export function BusinessFlow({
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
  /** Keeps the session alive while the visitor waits without touching the screen. */
  onHold: (holding: boolean) => void;
  onSessionGone: () => void;
  onTicket: (ticket: TicketState) => void;
}) {
  const [options, setOptions] = useState<BusinessOptions | null>(null);
  const [step, setStep] = useState<Step>({ name: "category" });
  const [category, setCategory] = useState<{ id: string; nameTh: string } | null>(null);
  const [shopName, setShopName] = useState("");
  const [audience, setAudience] = useState<Choice | null>(null);
  const [style, setStyle] = useState<Choice | null>(null);
  const [plan, setPlan] = useState<BusinessPlan | null>(null);
  const [draft, setDraft] = useState("");
  const [artifacts, setArtifacts] = useState<JobStatus["artifacts"]>([]);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const follow = useJobFollower(onSessionGone);

  useEffect(() => {
    let live = true;
    kioskApi
      .businessOptions()
      .then((loaded) => live && setOptions(loaded))
      .catch(() => live && setError(FALLBACK_MESSAGE));
    return () => {
      live = false;
    };
  }, []);

  const waiting = step.name === "waitPlan" || step.name === "waitAssets";
  useEffect(() => {
    onHold(waiting);
    return () => onHold(false);
  }, [waiting, onHold]);

  const answers = [
    category?.nameTh,
    shopName || (audience ? "ให้ AI ตั้งชื่อ" : undefined),
    audience?.label,
    style?.label,
  ].filter((answer): answer is string => Boolean(answer));

  const ticketStep =
    step.name === "waitPlan" || step.name === "waitAssets"
      ? 3
      : step.name === "result"
        ? 4
        : step.name === "qr"
          ? 5
          : 2;
  const ticket: TicketState = { step: ticketStep, answers };

  useEffect(() => {
    onTicket(ticket);
    // The ticket is rebuilt each render; only its content matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketStep, answers.join("|"), onTicket]);

  const handleStartError = (caught: unknown, back: Step) => {
    if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
      onSessionGone();
      return;
    }
    setError(messageFor(caught instanceof KioskApiError ? caught.code : null));
    setStep(back);
  };

  const generatePlan = async (chosenStyle: Choice, back: Step) => {
    if (!category || !audience) return;
    setError(null);
    setStep({ name: "waitPlan" });
    try {
      const { jobId } = await kioskApi.startPlan(sessionId, {
        categoryId: category.id,
        shopName: shopName || undefined,
        audience: audience.id,
        style: chosenStyle.id,
      });
      follow(
        jobId,
        (job) => {
          setPlan(job.output as BusinessPlan);
          setStep({ name: "review" });
        },
        (message) => {
          setError(message);
          setStep(back);
        },
      );
    } catch (caught) {
      handleStartError(caught, back);
    }
  };

  const generateAssets = async () => {
    if (!plan) return;
    setError(null);
    setStep({ name: "waitAssets" });
    try {
      const { jobId } = await kioskApi.startAssets(sessionId, {
        brandName: plan.brandName,
        slogan: plan.slogan,
      });
      follow(
        jobId,
        (job) => {
          setArtifacts(job.artifacts);
          setStep({ name: "result" });
        },
        (message) => {
          setError(message);
          setStep({ name: "review" });
        },
      );
    } catch (caught) {
      handleStartError(caught, { name: "review" });
    }
  };

  const showQr = async () => {
    setBusy(true);
    setError(null);
    try {
      const { svg } = await kioskApi.issueQr(sessionId);
      setQrSvg(svg);
      setStep({ name: "qr" });
    } catch (caught) {
      if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
        onSessionGone();
      } else {
        setError(FALLBACK_MESSAGE);
      }
    } finally {
      setBusy(false);
    }
  };

  const previewUrl = (label: string) => {
    const artifact = artifacts.find((item) => item.label === label);
    return artifact ? kioskFileUrl(`/api/sessions/${sessionId}/artifacts/${artifact.id}`, "business") : undefined;
  };

  const backBar = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--even" onClick={onPress}>
      {label}
    </button>
  );

  /** A lone cancel or back: smaller, so it never outweighs the choices above it. */
  const minorBar = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--minor" onClick={onPress}>
      {label}
    </button>
  );

  const question = (
    title: string,
    choices: readonly Choice[] | undefined,
    onPick: (choice: Choice) => void,
    actionLabel: string,
    onAction: () => void,
  ) => (
    <Frame activity={activity} ticket={ticket} tone="station" flush actions={minorBar(actionLabel, onAction)}>
      <div className="question">
        <h1 className="heading">{title}</h1>
        <ActionError message={error} />
      </div>
      <div className="keypad" data-count={choices?.length ?? 0}>
        {choices?.map((choice) => (
          <button
            key={choice.id}
            type="button"
            className="keypad__key"
            onClick={() => {
              setError(null);
              onPick(choice);
            }}
          >
            {choice.label}
          </button>
        ))}
      </div>
    </Frame>
  );

  const keyboard = (
    title: string,
    value: string,
    maxLength: number,
    onChange: (update: (current: string) => string) => void,
    confirmLabel: string,
    onConfirm: () => void,
    onBack: () => void,
  ) => (
    <Frame
      activity={activity}
      ticket={ticket}
      tone="paper"
      flush
      actions={
        <>
          {backBar("ย้อนกลับ", onBack)}
          <button type="button" className="press" disabled={!value.trim()} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <div className="typing">
        <h1 className="typing__title">{title}</h1>
        <output className="typing__value" aria-live="polite">
          {value}
          <span className="typing__caret" aria-hidden="true" />
        </output>
      </div>
      <ThaiKeyboard value={value} maxLength={maxLength} onChange={onChange} />
    </Frame>
  );

  switch (step.name) {
    case "category":
      return question(
        "อยากทำธุรกิจอะไร",
        options?.categories.map((item) => ({ id: item.id, label: item.nameTh })),
        (choice) => {
          setCategory({ id: choice.id, nameTh: choice.label });
          setStep({ name: "shopName" });
        },
        "ยกเลิก",
        () => onFinish("CANCELLED"),
      );

    case "shopName":
      return question(
        "ตั้งชื่อร้านเอง หรือให้ AI คิดให้",
        [
          { id: "ai", label: "ให้ AI คิดชื่อให้" },
          { id: "self", label: "พิมพ์ชื่อเอง" },
        ],
        (choice) => {
          if (choice.id === "self") {
            setStep({ name: "typeShopName" });
          } else {
            setShopName("");
            setStep({ name: "audience" });
          }
        },
        "ย้อนกลับ",
        () => {
          setCategory(null);
          setStep({ name: "category" });
        },
      );

    case "typeShopName":
      return keyboard(
        "พิมพ์ชื่อร้าน",
        shopName,
        MAX_SHOP_NAME_LENGTH,
        setShopName,
        "ใช้ชื่อนี้",
        () => setStep({ name: "audience" }),
        () => {
          setShopName("");
          setStep({ name: "shopName" });
        },
      );

    case "audience":
      return question(
        "ลูกค้าของคุณคือใคร",
        options?.audiences,
        (choice) => {
          setAudience(choice);
          setStep({ name: "style" });
        },
        "ย้อนกลับ",
        () => {
          setShopName("");
          setStep({ name: "shopName" });
        },
      );

    case "style":
      return question(
        "อยากให้แบรนด์ดูเป็นแบบไหน",
        options?.styles,
        (choice) => {
          setStyle(choice);
          void generatePlan(choice, { name: "style" });
        },
        "ย้อนกลับ",
        () => {
          setAudience(null);
          setStep({ name: "audience" });
        },
      );

    case "waitPlan":
    case "waitAssets":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          working
          tone="station"
          actions={minorBar("ยกเลิก", () => onFinish("CANCELLED"))}
        >
          <h1 className="heading">
            {step.name === "waitPlan" ? "AI กำลังคิดแผนธุรกิจ" : "AI กำลังสร้างโลโก้และภาพโฆษณา"}
          </h1>
          <p className="lede">ระบบกำลังจัดทำผลงาน กรุณารอสักครู่และไม่ต้องแตะจอระหว่างนี้</p>
        </Frame>
      );

    case "review":
      return plan ? (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          actions={
            <>
              <button
                type="button"
                className="press press--secondary press--even"
                onClick={() => style && void generatePlan(style, { name: "review" })}
              >
                ให้ AI คิดใหม่
              </button>
              <button type="button" className="press" onClick={() => void generateAssets()}>
                ใช้ชื่อนี้ สร้างโลโก้
              </button>
            </>
          }
        >
          <div className="brand-line">
            <h1 className="brand-line__name">{plan.brandName}</h1>
            <button
              type="button"
              className="edit-button"
              onClick={() => {
                setDraft(plan.brandName);
                setStep({ name: "editField", field: "brandName" });
              }}
            >
              แก้ชื่อ
            </button>
          </div>
          <div className="brand-line">
            <p className="brand-line__slogan">{plan.slogan}</p>
            <button
              type="button"
              className="edit-button"
              onClick={() => {
                setDraft(plan.slogan);
                setStep({ name: "editField", field: "slogan" });
              }}
            >
              แก้สโลแกน
            </button>
          </div>
          <p className="review-text">{plan.concept}</p>
          <p className="review-text review-text--channels">
            <strong>ช่องทางขาย </strong>
            {plan.salesChannels.map((channel) => channel.name).join(", ")}
          </p>
          <p className="fine-print">{INCOME_DISCLAIMER}</p>
          <ActionError message={error} />
        </Frame>
      ) : null;

    case "editField":
      return keyboard(
        step.field === "brandName" ? "แก้ชื่อร้าน" : "แก้สโลแกน",
        draft,
        step.field === "brandName" ? MAX_SHOP_NAME_LENGTH : MAX_SLOGAN_LENGTH,
        setDraft,
        "บันทึก",
        () => {
          setPlan((current) => current && { ...current, [step.field]: draft.trim() });
          setStep({ name: "review" });
        },
        () => setStep({ name: "review" }),
      );

    case "result":
      return plan ? (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <button type="button" className="press" disabled={busy} onClick={() => void showQr()}>
              รับทางมือถือ
            </button>
          }
        >
          <div className="result-image">
            {/* Served privately for this session, so the image optimizer does not apply. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewUrl("ad")} alt={`ภาพโฆษณาของ ${plan.brandName}`} />
          </div>
          <div className="result-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="result-brand__logo" src={previewUrl("logo")} alt={`โลโก้ ${plan.brandName}`} />
            <div>
              <h1 className="result-brand__name">{plan.brandName}</h1>
              <p className="result-brand__slogan">{plan.slogan}</p>
              <p className="fine-print">{LOGO_DISCLAIMER}</p>
              <ActionError message={error} />
            </div>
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
                alt="QR Code สำหรับรับผลงาน"
              />
            )}
            <div>
              <h1 className="heading">
                <span className="line">สแกนด้วย</span>
                <span className="line">กล้องมือถือ</span>
              </h1>
              <p className="lede">
                <span className="line">รับชุดแบรนด์ โลโก้ และภาพโฆษณา</span>
                <span className="line">ลิงก์ใช้ได้ {retentionHours} ชั่วโมง</span>
              </p>
            </div>
          </div>
        </Frame>
      );
  }
}
