"use client";

import { openCamera } from "./camera";
import { CameraGuide } from "./CameraGuide";
import { withBase } from "@/lib/base-path";

import { useCallback, useEffect, useRef, useState } from "react";
import { AI_IMAGE_NOTICE, type ActivityDefinition } from "@/lib/activities";
import { KioskApiError, kioskApi, kioskFileUrl, type CareerOption, type CustomCareer, type JobStatus } from "./api";
import { openMicrophone, prepareRecording, type Microphone } from "./audio";
import { ActionError, Frame, type TicketState } from "./Screens";
import { ThaiKeyboard } from "./ThaiKeyboard";
import { FALLBACK_MESSAGE, messageFor, useJobFollower } from "./useJobFollower";
import { VoiceBar } from "./VoiceBar";

type Step =
  | "career"
  | "voice"
  | "typeCareer"
  | "checking"
  | "confirmCareer"
  | "camera"
  | "cameraError"
  | "check"
  | "wait"
  | "result"
  | "qr";

/** A career from the list, or one the visitor named and the server approved. */
type Career = { id: string; nameTh: string; custom: boolean };

const VOICE_SECONDS = 8;
const MIC_OPEN_TIMEOUT_MS = 6000;
const MAX_TYPED_CAREER = 60;
interface PortraitOutput {
  careerName: string;
  description: string;
  skills: string[];
}

const COUNTDOWN_SECONDS = 3;
const FLASH_MS = 140;
const PHOTO_WIDTH = 768;
const PHOTO_HEIGHT = 1024;
const PHOTO_QUALITY = 0.9;

/** Crops the video to 3:4 from its centre, mirrored to match what the visitor saw. */
function capturePhoto(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = PHOTO_WIDTH;
  canvas.height = PHOTO_HEIGHT;
  const context = canvas.getContext("2d");
  if (!context) return Promise.reject(new Error("Canvas is not available"));

  const scale = Math.max(PHOTO_WIDTH / video.videoWidth, PHOTO_HEIGHT / video.videoHeight);
  const width = video.videoWidth * scale;
  const height = video.videoHeight * scale;
  context.translate(PHOTO_WIDTH, 0);
  context.scale(-1, 1);
  context.drawImage(video, (PHOTO_WIDTH - width) / 2, (PHOTO_HEIGHT - height) / 2, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Could not encode the photo"))),
      "image/jpeg",
      PHOTO_QUALITY,
    );
  });
}

export function PhotoFlow({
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
  const [group,setGroup]=useState("ทั้งหมด");
  const [careers, setCareers] = useState<CareerOption[] | null>(null);
  const [career, setCareer] = useState<Career | null>(null);
  const [mic, setMic] = useState<Microphone | null>(null);
  const [recordingStartedAt, setRecordingStartedAt] = useState<number | null>(null);
  const [heard, setHeard] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [custom, setCustom] = useState<CustomCareer | null>(null);
  const [rejection, setRejection] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const [step, setStep] = useState<Step>("career");
  const [count, setCount] = useState<number | null>(null);
  const [flash, setFlash] = useState(false);
  const [split,setSplit]=useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [output, setOutput] = useState<PortraitOutput | null>(null);
  const [portraitId, setPortraitId] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const shutterTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const follow = useJobFollower(onSessionGone);

  useEffect(() => {
    let live = true;
    kioskApi
      .careers()
      .then((loaded) => live && setCareers(loaded.careers))
      .catch(() => live && setError(FALLBACK_MESSAGE));
    return () => {
      live = false;
    };
  }, []);

  // The camera runs only on this step. Leaving it stops the hardware, not just the picture.
  useEffect(() => {
    if (step !== "camera") return;
    let stream: MediaStream | undefined;
    let previewTimeout: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    openCamera()
      .then((opened) => {
        if (cancelled) {
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const video = videoRef.current;
        if (!video) {
          setStep("cameraError");
          return;
        }
        video.srcObject = opened;
        previewTimeout = setTimeout(() => {
          if (!cancelled) setStep("cameraError");
        }, 10000);
        // autoPlay can be blocked or fail after getUserMedia succeeds. Surface the
        // existing Thai camera fallback instead of leaving a blank preview.
        void video.play().then(() => {
          if (cancelled || !video.videoWidth || !video.videoHeight) return;
          clearTimeout(previewTimeout);
          setCameraReady(true);
        }).catch(() => {
          if (!cancelled) setStep("cameraError");
        });
        const track = opened.getVideoTracks()[0];
        if (track) {
          track.addEventListener("ended", () => {
            if (!cancelled) setStep("cameraError");
          }, { once: true });
        }
      })
      .catch(() => {
        if (!cancelled) setStep("cameraError");
      });

    return () => {
      cancelled = true;
      clearTimeout(previewTimeout);
      setCameraReady(false);
      setFlash(false);
      clearTimeout(shutterTimer.current);
      setCount(null);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [step]);

  /** Checks what the visitor said or typed, then asks them to confirm it. */
  const checkCareer = useCallback(
    async (text: string) => {
      setHeard(text);
      setCustom(null);
      setRejection(null);
      setStep("checking");
      try {
        setCustom(await kioskApi.checkCareer(sessionId, text));
      } catch (caught) {
        if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
          onSessionGone();
          return;
        }
        setRejection(
          caught instanceof KioskApiError && caught.userMessage ? caught.userMessage : FALLBACK_MESSAGE,
        );
      }
      setStep("confirmCareer");
    },
    [sessionId, onSessionGone],
  );

  const handleRecording = useCallback(
    async (recording: Blob) => {
      try {
        const { wav, silent } = await prepareRecording(recording);
        if (silent) {
          setHeard(null);
          setCustom(null);
          setRejection("ไม่ได้ยินเสียง ลองพูดใหม่ใกล้ไมโครโฟน หรือพิมพ์แทน");
          setStep("confirmCareer");
          return;
        }
        const { text } = await kioskApi.transcribeCareer(sessionId, wav);
        if (!text.trim()) {
          setHeard(null);
          setCustom(null);
          setRejection("ฟังไม่ชัด ลองพูดใหม่ใกล้ไมโครโฟน หรือพิมพ์แทน");
          setStep("confirmCareer");
          return;
        }
        await checkCareer(text);
      } catch (caught) {
        if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
          onSessionGone();
          return;
        }
        setHeard(null);
        setCustom(null);
        setRejection(
          caught instanceof KioskApiError && caught.userMessage
            ? caught.userMessage
            : "แปลงเสียงไม่สำเร็จ ลองพูดใหม่ หรือพิมพ์แทน",
        );
        setStep("confirmCareer");
      }
    },
    [sessionId, checkCareer, onSessionGone],
  );

  // The microphone is on only while the visitor is saying a career.
  useEffect(() => {
    if (step !== "voice") return;
    let cancelled = false;
    let opened: Microphone | undefined;
    // A microphone that never answers (no permission, or a broken device) must not
    // leave the visitor looking at a screen that is silently waiting.
    const giveUp = setTimeout(() => {
      if (opened || cancelled) return;
      cancelled = true;
      setError("เปิดไมโครโฟนไม่ได้ พิมพ์ชื่ออาชีพแทนได้");
      setStep("typeCareer");
    }, MIC_OPEN_TIMEOUT_MS);

    openMicrophone()
      .then((microphone) => {
        clearTimeout(giveUp);
        if (cancelled) {
          microphone.stop();
          return;
        }
        opened = microphone;
        setMic(microphone);
        const chunks: Blob[] = [];
        const recorder = new MediaRecorder(microphone.stream);
        recorder.ondataavailable = (event) => chunks.push(event.data);
        recorder.onstop = () => void handleRecording(new Blob(chunks, { type: recorder.mimeType }));
        recorder.start();
        recorderRef.current = recorder;
        setRecordingStartedAt(Date.now());
      })
      .catch(() => {
        clearTimeout(giveUp);
        if (cancelled) return;
        setError("เปิดไมโครโฟนไม่ได้ พิมพ์ชื่ออาชีพแทนได้");
        setStep("typeCareer");
      });

    return () => {
      clearTimeout(giveUp);
      cancelled = true;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      // Leaving without pressing stop throws the recording away.
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }
      opened?.stop();
      setMic(null);
      setRecordingStartedAt(null);
    };
  }, [step, handleRecording]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") recorder.stop();
    setStep("checking");
  }, []);

  const waiting = step === "wait" || step === "checking";
  useEffect(() => {
    onHold(waiting);
    return () => onHold(false);
  }, [waiting, onHold]);

  const ticketStep = step === "wait" ? 3 : step === "result" ? 4 : step === "qr" ? 5 : 2;
  const photoOnTicket = step === "wait" || step === "result" || step === "qr" ? photo?.url : undefined;
  const ticket: TicketState = {
    step: ticketStep,
    answers: career ? [career.nameTh] : [],
    photoUrl: photoOnTicket,
  };

  useEffect(() => {
    onTicket(ticket);
    // The ticket is rebuilt each render; only its content matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticketStep, career?.nameTh, photoOnTicket, onTicket]);

  /** Drops the previous local copy. The latest one is released when the ticket tears off. */
  const replacePhoto = (next: { blob: Blob; url: string } | null) => {
    if (photo) URL.revokeObjectURL(photo.url);
    setPhoto(next);
  };

  const takePhoto = () => {
    setError(null);
    let remaining = COUNTDOWN_SECONDS;
    setCount(remaining);

    const tick = () => {
      remaining -= 1;
      if (remaining > 0) {
        setCount(remaining);
        shutterTimer.current = setTimeout(tick, 1000);
        return;
      }
      setCount(null);
      setFlash(true);
      shutterTimer.current = setTimeout(async () => {
        setFlash(false);
        const video = videoRef.current;
        if (!video || !video.videoWidth) {
          setStep("cameraError");
          return;
        }
        try {
          const blob = await capturePhoto(video);
          replacePhoto({ blob, url: URL.createObjectURL(blob) });
          setStep("check");
        } catch {
          setStep("cameraError");
        }
      }, FLASH_MS);
    };
    shutterTimer.current = setTimeout(tick, 1000);
  };

  const onPortraitDone = (job: JobStatus) => {
    setOutput(job.output as PortraitOutput);
    setSplit(0);setPortraitId(job.artifacts.find((artifact) => artifact.label === "portrait")?.id ?? null);
    setStep("result");
  };

  /** The photo leaves this kiosk only now: a rejected shot is never uploaded. */
  const usePhoto = async () => {
    if (!photo || !career) return;
    setError(null);
    setStep("wait");
    try {
      await kioskApi.uploadPhoto(sessionId, photo.blob);
      const { jobId } = career.custom
        ? await kioskApi.startCustomPortrait(sessionId, career.id)
        : await kioskApi.startPortrait(sessionId, career.id);
      follow(jobId, onPortraitDone, (message) => {
        setError(message);
        setStep("check");
      });
    } catch (caught) {
      if (caught instanceof KioskApiError && (caught.status === 404 || caught.status === 410)) {
        onSessionGone();
        return;
      }
      setError(messageFor(caught instanceof KioskApiError ? caught.code : null));
      setStep("check");
    }
  };

  const showQr = async () => {
    setBusy(true);
    setError(null);
    try {
      const { svg } = await kioskApi.issueQr(sessionId);
      setQrSvg(svg);
      setStep("qr");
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

  const retake = () => {
    setError(null);
    setOutput(null);
    setPortraitId(null);
    replacePhoto(null);
    setStep("camera");
  };

  const secondary = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--even" onClick={onPress}>
      {label}
    </button>
  );
  const minor = (label: string, onPress: () => void) => (
    <button type="button" className="press press--secondary press--minor" onClick={onPress}>
      {label}
    </button>
  );

  switch (step) {
    case "career":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          flush
          actions={
            <>
              {secondary("ยกเลิก", () => onFinish("CANCELLED"))}
              <button
                type="button"
                className="press"
                onClick={() => {
                  setError(null);
                  setStep("voice");
                }}
              >
                อาชีพอื่น พูดบอกได้
              </button>
            </>
          }
        >
          <div className="question">
            <label style={{fontSize:"clamp(20px,2vw,30px)"}}>อยากลองเป็นอาชีพอะไร　<select aria-label="หมวดอาชีพ" style={{background:"#12396b",color:"white",padding:10}} value={group} onChange={e=>setGroup(e.target.value)}>{["ทั้งหมด","เทคโนโลยี","บริการ","ท้องถิ่น","อนาคต","ทั่วไป"].map(g=><option key={g}>{g}</option>)}</select></label>
            <ActionError message={error} />
          </div>
          <div className="career-grid">
            {careers?.filter(c=>group==="ทั้งหมด"||group===(
 /เกม|โปรแกรม|เว็บไซต์|เครือข่าย|ข้อมูล|ไซเบอร์|แอนิเม|UX/.test(c.nameTh)?"เทคโนโลยี":
 /เชฟ|มัคคุ|โรงแรม|ต้อนรับ|กิจกรรม/.test(c.nameTh)?"บริการ":
 /กาแฟ|บาริส|หัตถกรรม|พื้นเมือง|เซรามิก|เกษตร/.test(c.nameTh)?"ท้องถิ่น":c.emerging?"อนาคต":"ทั่วไป")).map((item) => (
              <button
                key={item.id}
                type="button"
                className={`career-card${item.emerging ? " career-card--emerging" : ""}`}
                onClick={() => {
                  setCareer({ id: item.id, nameTh: item.nameTh, custom: false });
                  setStep("camera");
                }}
              >
                {item.imagePath ? (
                  // Shipped with the app under /careers; small fixed images.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="career-card__scene" src={withBase(item.imagePath)} alt="" />
                ) : (
                  <span className="career-card__scene" aria-hidden="true" />
                )}
                <span className="career-card__band">
                  <span className="career-card__name">{item.nameTh}</span>
                  {item.tagline && <span className="career-card__line">{item.tagline}</span>}
                  {item.emerging && <span className="career-card__new">อาชีพเกิดใหม่</span>}
                </span>
              </button>
            ))}
          </div>
        </Frame>
      );

    case "voice":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          actions={
            mic && recordingStartedAt ? (
              <>
                {secondary("พิมพ์แทน", () => setStep("typeCareer"))}
                <VoiceBar
                  startedAt={recordingStartedAt}
                  level={mic.level}
                  onStop={stopRecording}
                  seconds={VOICE_SECONDS}
                />
              </>
            ) : (
              secondary("พิมพ์แทน", () => setStep("typeCareer"))
            )
          }
        >
          <h1 className="heading">
            {mic && recordingStartedAt ? "พูดชื่ออาชีพที่อยากเป็น" : "กำลังเปิดไมโครโฟน"}
          </h1>
          <p className="career-voice__example">เช่น &quot;นักบินอวกาศ&quot; หรือ &quot;เชฟขนมไทย&quot;</p>
          <p className="lede">
            {mic && recordingStartedAt
              ? "พูดจบแล้วกดปุ่มด้านล่าง เสียงจะถูกแปลงเป็นข้อความแล้วลบทันที"
              : "รอสักครู่ ถ้าเปิดไม่ได้ ระบบจะให้พิมพ์แทน"}
          </p>
        </Frame>
      );

    case "typeCareer":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <>
              {secondary("ย้อนกลับ", () => {
                setError(null);
                setStep("career");
              })}
              <button
                type="button"
                className="press"
                disabled={typed.trim().length < 2}
                onClick={() => void checkCareer(typed.trim())}
              >
                ใช้อาชีพนี้
              </button>
            </>
          }
        >
          <div className="typing">
            <h1 className="typing__title">พิมพ์ชื่ออาชีพที่อยากเป็น</h1>
            <output className="typing__value">
              <span>
                {typed}
                <span className="typing__caret" aria-hidden="true" />
              </span>
            </output>
            <ActionError message={error} />
          </div>
          <ThaiKeyboard value={typed} maxLength={MAX_TYPED_CAREER} onChange={setTyped} />
        </Frame>
      );

    case "checking":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          working
          tone="station"
          actions={minor("ยกเลิก", () => onFinish("CANCELLED"))}
        >
          <h1 className="heading">กำลังตรวจอาชีพที่คุณบอก</h1>
          {heard && <p className="career-heard">ได้ยินว่า &quot;{heard}&quot;</p>}
        </Frame>
      );

    case "confirmCareer":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          actions={
            <>
              {secondary("พูดใหม่", () => setStep("voice"))}
              {secondary("พิมพ์เอง", () => {
                setTyped(heard ?? "");
                setStep("typeCareer");
              })}
              {custom ? (
                <button
                  type="button"
                  className="press"
                  onClick={() => {
                    setCareer({ id: custom.customCareerId, nameTh: custom.nameTh, custom: true });
                    setStep("camera");
                  }}
                >
                  ใช่ ไปถ่ายรูป
                </button>
              ) : (
                <button
                  type="button"
                  className="press"
                  onClick={() => {
                    setRejection(null);
                    setStep("career");
                  }}
                >
                  เลือกจากรายการ
                </button>
              )}
            </>
          }
        >
          {custom ? (
            <>
              <h2 className="subheading">ใช่อาชีพนี้ไหม</h2>
              <h1 className="headline headline--compact">{custom.nameTh}</h1>
              {custom.description && <p className="lede">{custom.description}</p>}
              {heard && <p className="career-heard">คุณบอกว่า &quot;{heard}&quot;</p>}
            </>
          ) : (
            <>
              <h1 className="heading">{rejection ?? FALLBACK_MESSAGE}</h1>
              {heard && <p className="career-heard">คุณบอกว่า &quot;{heard}&quot;</p>}
            </>
          )}
        </Frame>
      );

    case "camera":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          flush
          actions={
            <>
              {secondary("ย้อนกลับ", () => {
                setCareer(null);
                setStep("career");
              })}
              <button type="button" className="press" disabled={!cameraReady || flash || count !== null} onClick={takePhoto}>
                {cameraReady ? "ถ่ายรูป" : "กำลังเปิดกล้อง"}
              </button>
            </>
          }
        >
          <div className="camera">
            <div className="camera__side">
              {count !== null ? (
                <div className="camera__count" aria-live="assertive">
                  {count}
                </div>
              ) : (
                <p className="camera__hint">
                  <span className="line">มองกล้อง</span>
                  <span className="line">ให้เห็นหน้าเต็ม</span>
                </p>
              )}
            </div>
            <div className="camera__frame">
              <video ref={videoRef} autoPlay muted playsInline />{cameraReady && count===null && <CameraGuide video={videoRef}/>}
              {flash && <div className="camera__flash" aria-hidden="true" />}
            </div>
            <div className="camera__side" aria-hidden="true" />
          </div>
        </Frame>
      );

    case "cameraError":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="station"
          actions={
            <>
              {secondary("จบการใช้งาน", () => onFinish("CANCELLED"))}
              <button type="button" className="press" onClick={() => setStep("camera")}>
                ลองเปิดกล้องอีกครั้ง
              </button>
            </>
          }
        >
          <h1 className="heading">เปิดกล้องไม่ได้</h1>
          <p className="lede">แจ้งเจ้าหน้าที่ประจำจุดให้ตรวจกล้องของเครื่องนี้</p>
        </Frame>
      );

    case "check":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <>
              {secondary("ถ่ายใหม่", retake)}
              <button type="button" className="press" onClick={() => void usePhoto()}>
                ใช้รูปนี้
              </button>
            </>
          }
        >
          <div className="portrait-layout">
            {/* A local copy held only in this browser. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="portrait-layout__image" src={photo?.url} alt="รูปที่คุณเพิ่งถ่าย" />
            <div className="portrait-layout__text">
              <h1 className="heading">รูปนี้ใช้ได้ไหม</h1>
              <p className="lede">เมื่อกดใช้รูปนี้ ระบบจะส่งรูปไปสร้างภาพอาชีพ{career?.nameTh}</p>
              <ActionError message={error} />
            </div>
          </div>
        </Frame>
      );

    case "wait":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          working
          tone="station"
          actions={minor("ยกเลิก", () => onFinish("CANCELLED"))}
        >
          <div className="photo-scan" style={{position:"relative",overflow:"hidden",padding:16,background:"radial-gradient(#43dbff55 1px,transparent 2px) 0 0/18px 18px"}}>✧　{careers?.find(c=>c.nameTh===career?.nameTh)?.tagline || "การฝึกทำโปรเจกต์เล็ก ๆ ช่วยสร้างผลงานสมัครงานได้"}</div>
          <h1 className="heading">AI กำลังสร้างภาพคุณในอาชีพ{career?.nameTh}</h1>
          <p className="lede">รอสักครู่ระหว่างสร้างภาพและจัดทำไฟล์สำหรับแชร์</p>
        </Frame>
      );

    case "result":
      return (
        <Frame
          activity={activity}
          ticket={ticket}
          tone="paper"
          flush
          actions={
            <>
              {secondary("ถ่ายใหม่", retake)}
              <button type="button" className="press" disabled={busy} onClick={() => void showQr()}>
                รับทางมือถือ
              </button>
            </>
          }
        >
          <div className="portrait-layout">
            <div className="compare-photo">
            {/* Served privately for this session, so the image optimizer does not apply. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="portrait-layout__image portrait-layout__result"
              src={portraitId ? kioskFileUrl(`/api/sessions/${sessionId}/artifacts/${portraitId}`, "photo") : undefined}
              alt={`ภาพคุณในอาชีพ${output?.careerName ?? ""} สร้างด้วย AI ในงาน Job Fair 2027 โดย สำนักงานจัดหางานจังหวัดเชียงใหม่`}
            />
            {photo&&<img src={photo.url} alt="ก่อนสร้างภาพ" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"contain",clipPath:"inset(0 "+(100-split)+"% 0 0)"}}/>}
            </div>
            <div className="portrait-layout__text">
              <label>เลื่อนเทียบภาพหลังและก่อนสร้าง <input type="range" value={split} onChange={e=>setSplit(Number(e.target.value))}/></label>
              <h1 className="headline headline--compact">{output?.careerName}</h1>
              {output?.description && <p className="lede">{output.description}</p>}
              {output && output.skills.length > 0 && (
                <>
                  <h2 className="subheading">ทักษะที่ควรมี</h2>
                  <ul className="consent-list">
                    {output.skills.map((skill) => (
                      <li key={skill}>{skill}</li>
                    ))}
                  </ul>
                </>
              )}
              <details><summary>เริ่มต้นสู่อาชีพนี้</summary>ลองฝึก{output?.skills[0] || "ทักษะพื้นฐาน"} ทำผลงานตัวอย่างหนึ่งชิ้น แล้วนำไปขอคำแนะนำที่สำนักงานจัดหางานจังหวัดเชียงใหม่ สอบถามหลักสูตรที่สถาบันพัฒนาฝีมือแรงงาน หรือค้นตำแหน่ง “{output?.careerName}” ในระบบไทยมีงานทำของกรมการจัดหางาน</details>
              <p className="fine-print">{AI_IMAGE_NOTICE}</p>
              <ActionError message={error} />
            </div>
          </div>
        </Frame>
      );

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
                <span className="line">รับภาพคุณในอาชีพ{output?.careerName}</span>
                <span className="line">ลิงก์ใช้ได้ {retentionHours} ชั่วโมง</span>
              </p>
            </div>
          </div>
        </Frame>
      );
  }
}
