"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ACTIVITIES, CONSENT_POLICY_VERSION, type ActivityCode } from "@/lib/activities";
import { KioskApiError, kioskApi, type KioskStatus } from "./api";
import { BusinessFlow } from "./BusinessFlow";
import { HumanFlow } from "./HumanFlow";
import { InterviewFlow } from "./InterviewFlow";
import { PhotoFlow } from "./PhotoFlow";
import {
  ActivityClosedScreen,
  ConsentScreen,
  FinishedScreen,
  NoticeScreen,
  OfflineOverlay,
  SignInScreen,
  TimeoutWarning,
  WelcomeScreen,
  type TicketState,
} from "./Screens";

type Phase = "boot" | "unregistered" | "welcome" | "consent" | "activity" | "finished";

const STATUS_POLL_MS = 15_000;
const OFFLINE_AFTER_FAILURES = 2;
const KEEPALIVE_MIN_GAP_MS = 20_000;
const FINISHED_SCREEN_MS = 3000;
const ACTION_FAILED = "ทำรายการไม่สำเร็จ แตะอีกครั้ง";

const STEP_BY_PHASE: Partial<Record<Phase, number>> = { consent: 1, activity: 2 };

export function KioskApp({ code }: { code: ActivityCode }) {
  const activity = ACTIVITIES[code];

  const [phase, setPhase] = useState<Phase>("boot");
  const [status, setStatus] = useState<KioskStatus | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [tornTicket, setTornTicket] = useState<TicketState>({ step: 0 });
  const [authReady, setAuthReady] = useState(false);

  const latest = useRef<{ sessionId: string | null; phase: Phase }>({
    sessionId: null,
    phase: "boot",
  });
  const holding = useRef(false);
  const activityTicket = useRef<TicketState | null>(null);
  const authStarted = useRef(false);
  const statusFailures = useRef(0);
  const lastTouch = useRef(0);
  const lastKeepAlive = useRef(0);
  const finishedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    latest.current = { sessionId, phase };
  });

  /** Clears everything held for the visitor, then shows the ticket tearing off. */
  const finish = useCallback(
    (reason: "COMPLETED" | "CANCELLED" | "TIMEOUT" | null) => {
      const { sessionId: current, phase: currentPhase } = latest.current;
      if (current && reason) {
        // Best effort: the worker closes anything this request fails to reach.
        kioskApi.endSession(current, reason).catch(() => undefined);
      }
      setSessionId(null);
      setCountdown(null);
      setActionError(null);
      setBusy(false);
      setTornTicket(
        currentPhase === "activity" && activityTicket.current
          ? activityTicket.current
          : { step: STEP_BY_PHASE[currentPhase] ?? 0 },
      );
      const photoUrl = currentPhase === "activity" ? activityTicket.current?.photoUrl : undefined;
      activityTicket.current = null;
      holding.current = false;
      setPhase("finished");
      clearTimeout(finishedTimer.current);
      finishedTimer.current = setTimeout(() => {
        // The original photo is gone from this screen too, once the ticket has left.
        setTornTicket({ step: 0 });
        if (photoUrl) URL.revokeObjectURL(photoUrl);
        setPhase("welcome");
      }, FINISHED_SCREEN_MS);
    },
    [],
  );

  const setHold = useCallback((value: boolean) => {
    holding.current = value;
  }, []);
  const setActivityTicket = useCallback((ticket: TicketState) => {
    activityTicket.current = ticket;
  }, []);
  const sessionGone = useCallback(() => finish(null), [finish]);

  const showActionFailure = useCallback((error: unknown) => {
    if (error instanceof KioskApiError) {
      setActionError(ACTION_FAILED);
    } else {
      setOffline(true);
    }
  }, []);

  // Staff sign-in from the page itself. The new login cookies are read by a fresh
  // load, the same path a launch link takes.
  const signIn = useCallback(async (email: string, password: string) => {
    setBusy(true);
    setActionError(null);
    try {
      await kioskApi.signIn(email, password);
      window.location.reload();
    } catch (error) {
      setActionError(
        error instanceof KioskApiError
          ? (error.userMessage ?? "เข้าสู่ระบบไม่สำเร็จ")
          : "เชื่อมต่อไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่",
      );
      setBusy(false);
    }
  }, []);

  // The launch URL carries the key in its fragment, which never reaches server
  // logs. It is exchanged once for a cookie and removed from the address bar.
  // "?key=" is accepted too: links passed through LINE arrive without the fragment.
  // That form does reach the server's access log, so the fragment stays the default.
  useEffect(() => {
    if (authStarted.current) return;
    authStarted.current = true;

    const key =
      new URLSearchParams(window.location.hash.slice(1)).get("key") ??
      new URLSearchParams(window.location.search).get("key");
    if (!key) {
      setAuthReady(true);
      return;
    }
    window.history.replaceState(null, "", window.location.pathname);
    kioskApi
      .authenticate(code, key)
      .catch(() => undefined)
      .finally(() => setAuthReady(true));
  }, [code]);

  useEffect(() => {
    if (!authReady) return;

    const poll = async () => {
      try {
        const next = await kioskApi.status();
        if(next.resetId && sessionStorage.getItem("ops-reset:"+code)!==next.resetId){
          sessionStorage.setItem("ops-reset:"+code,next.resetId);
          if(latest.current.sessionId)finish("CANCELLED");
        }
        statusFailures.current = 0;
        setOffline(false);
        if (next.code !== code) {
          setPhase("unregistered");
          return;
        }
        // Keep the same object while nothing changed. A new one every poll would
        // restart the idle watch, which then never times out or sends a keepalive.
        setStatus((current) =>
          current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
        );
        setPhase((current) =>
          current === "boot" || current === "unregistered" ? "welcome" : current,
        );
      } catch (error) {
        if (error instanceof KioskApiError && error.status === 401) {
          statusFailures.current = 0;
          setOffline(false);
          setSessionId(null);
          setPhase("unregistered");
          return;
        }
        statusFailures.current += 1;
        if (statusFailures.current >= OFFLINE_AFTER_FAILURES) setOffline(true);
      }
    };

    void poll();
    const timer = setInterval(() => void poll(), STATUS_POLL_MS);
    return () => clearInterval(timer);
  }, [authReady, code]);

  // Idle watch runs only while a visitor's session is open.
  useEffect(() => {
    if (!sessionId || !status) return;

    lastTouch.current = Date.now();
    lastKeepAlive.current = Date.now();
    const onTouch = () => {
      lastTouch.current = Date.now();
    };
    window.addEventListener("pointerdown", onTouch);

    const timer = setInterval(() => {
      const now = Date.now();
      // Waiting for AI is not being idle: the visitor was told not to touch.
      if (holding.current) lastTouch.current = now;
      const idle = (now - lastTouch.current) / 1000;

      if (idle >= status.idleSeconds) {
        finish("TIMEOUT");
        return;
      }
      setCountdown(
        idle >= status.idleSeconds - status.warningSeconds
          ? Math.ceil(status.idleSeconds - idle)
          : null,
      );

      if (lastTouch.current > lastKeepAlive.current && now - lastKeepAlive.current >= KEEPALIVE_MIN_GAP_MS) {
        lastKeepAlive.current = now;
        kioskApi.keepAlive(sessionId).catch((error: unknown) => {
          if (error instanceof KioskApiError && (error.status === 404 || error.status === 410)) {
            finish(null);
          }
        });
      }
    }, 1000);

    return () => {
      window.removeEventListener("pointerdown", onTouch);
      clearInterval(timer);
    };
  }, [sessionId, status, finish]);

  useEffect(() => () => clearTimeout(finishedTimer.current), []);

  const start = async () => {
    setBusy(true);
    setActionError(null);
    try {
      const session = await kioskApi.startSession();
      setSessionId(session.id);
      setPhase("consent");
    } catch (error) {
      showActionFailure(error);
    } finally {
      setBusy(false);
    }
  };

  const answerConsent = async (accepted: boolean) => {
    if (!sessionId) return;
    setBusy(true);
    setActionError(null);
    try {
      await kioskApi.consent(sessionId, accepted, CONSENT_POLICY_VERSION);
      if (accepted) {
        setPhase("activity");
      } else {
        // The server already ended this session when it recorded the refusal.
        finish(null);
      }
    } catch (error) {
      if (error instanceof KioskApiError && (error.status === 404 || error.status === 410)) {
        finish(null);
      } else {
        showActionFailure(error);
      }
    } finally {
      setBusy(false);
    }
  };

  const keepUsing = () => {
    lastTouch.current = Date.now();
    setCountdown(null);
  };

  let screen = null;
  if (phase === "unregistered") {
    screen = <SignInScreen activity={activity} busy={busy} error={actionError} onSignIn={signIn} />;
  } else if (phase === "finished") {
    screen = <FinishedScreen activity={activity} tornTicket={tornTicket} />;
  } else if (phase === "welcome" && status && !status.enabled) {
    screen = (
      <NoticeScreen
        activity={activity}
        title="กิจกรรมนี้ปิดอยู่ชั่วคราว"
        detail="สอบถามเจ้าหน้าที่ประจำจุดได้เลย"
      />
    );
  } else if (phase === "welcome") {
    screen = (
      <WelcomeScreen
        activity={activity}
        busy={busy}
        error={actionError}
        onStart={() => void start()}
      />
    );
  } else if (phase === "consent" && status) {
    screen = (
      <ConsentScreen
        activity={activity}
        retentionHours={status.retentionHours}
        privacy={status.privacy}
        busy={busy}
        error={actionError}
        onAnswer={(accepted) => void answerConsent(accepted)}
      />
    );
  } else if (phase === "activity" && code === "business" && sessionId && status) {
    screen = (
      <BusinessFlow
        key={sessionId}
        activity={activity}
        sessionId={sessionId}
        retentionHours={status.retentionHours}
        onFinish={finish}
        onHold={setHold}
        onSessionGone={sessionGone}
        onTicket={setActivityTicket}
      />
    );
  } else if (phase === "activity" && code === "photo" && sessionId && status) {
    screen = (
      <PhotoFlow
        key={sessionId}
        activity={activity}
        sessionId={sessionId}
        retentionHours={status.retentionHours}
        onFinish={finish}
        onHold={setHold}
        onSessionGone={sessionGone}
        onTicket={setActivityTicket}
      />
    );
  } else if (phase === "activity" && code === "interview" && sessionId && status) {
    screen = (
      <InterviewFlow
        key={sessionId}
        activity={activity}
        sessionId={sessionId}
        retentionHours={status.retentionHours}
        onFinish={finish}
        onHold={setHold}
        onSessionGone={sessionGone}
        onTicket={setActivityTicket}
      />
    );
  } else if (phase === "activity" && code === "human" && sessionId && status) {
    screen = (
      <HumanFlow
        key={sessionId}
        activity={activity}
        sessionId={sessionId}
        onFinish={finish}
        onHold={setHold}
        onSessionGone={sessionGone}
        onTicket={setActivityTicket}
      />
    );
  } else if (phase === "activity") {
    screen = <ActivityClosedScreen activity={activity} onFinish={() => finish("COMPLETED")} />;
  }

  return (
    <div
      data-station={code}
      style={{ height: "100dvh", background: "var(--station)" }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {screen}
      {countdown !== null && !offline && (
        <TimeoutWarning
          seconds={countdown}
          onContinue={keepUsing}
          onFinish={() => finish("CANCELLED")}
        />
      )}
      {offline && <OfflineOverlay />}
    </div>
  );
}
