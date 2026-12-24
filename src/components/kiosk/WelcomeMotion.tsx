"use client";

import { LOCAL_PRESENTER } from "@/lib/activities";
import { motion, useReducedMotion } from "framer-motion";
import { ACTIVITIES, type ActivityCode } from "@/lib/activities";
import { withBase } from "@/lib/base-path";

export function WelcomeMotion({
  activityCode,
  busy,
  onStart,
}: {
  activityCode: ActivityCode;
  busy?: boolean;
  onStart?: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const activity = ACTIVITIES[activityCode];
  const sceneImage = activityCode === "human"
    ? (LOCAL_PRESENTER ? "/avatars/local-blue.png" : "/avatars/presenter-a.jpg")
    : activityCode === "interview"
      ? "/interviewers/interviewer-a.jpg"
      : activityCode === "business"
        ? "/careers/business-person.jpg"
        : "/careers/ai-programmer.jpg";

  if (onStart) {
    return (
      <motion.button
        type="button"
        className="press"
        disabled={busy}
        onClick={onStart}
        initial={reduceMotion ? false : { opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.55, delay: 0.32, ease: [0.22, 1, 0.36, 1] }}
        whileTap={reduceMotion || busy ? undefined : { scale: 0.985 }}
      >
        {activity.startLabel}
        <span className="welcome-press__arrow" aria-hidden="true">↗</span>
      </motion.button>
    );
  }

  return (
    <>
      <motion.div className="welcome-visual" aria-hidden="true" initial={reduceMotion ? false : { opacity: 0, scale: 0.9, rotateY: -12 }} animate={{ opacity: 1, scale: 1, rotateY: 0 }} transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}>
        <div className="welcome-scene">
          <motion.div className="welcome-scene__stars" animate={reduceMotion ? undefined : { y: [0, -18, 0] }} transition={{ duration: 12, repeat: Infinity, ease: "easeInOut" }} />
          <div className="welcome-scene__horizon" />
          <motion.div className="welcome-gateway" animate={reduceMotion ? undefined : { y: [0, -7, 0], rotateZ: [0, 1, 0] }} transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}>
            <div className="welcome-gateway__ring welcome-gateway__ring--back" />
            <div className="welcome-gateway__portal">
              {/* Shipped with the app; a fictional career scene. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="welcome-gateway__person" src={withBase(sceneImage)} alt="" />
              <span className="welcome-gateway__portal-glow" />
              <span className="welcome-gateway__symbol">✳</span>
            </div>
            <div className="welcome-gateway__ring welcome-gateway__ring--front" />
            <span className="welcome-gateway__label">{activity.stationName}</span>
          </motion.div>
          <motion.span className="welcome-particle welcome-particle--a" animate={reduceMotion ? undefined : { y: [0, -20, 0], opacity: [0.25, 0.8, 0.25] }} transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }} />
          <motion.span className="welcome-particle welcome-particle--b" animate={reduceMotion ? undefined : { y: [0, 16, 0], opacity: [0.2, 0.65, 0.2] }} transition={{ duration: 5.6, repeat: Infinity, ease: "easeInOut" }} />
          <motion.span className="welcome-particle welcome-particle--c" animate={reduceMotion ? undefined : { y: [0, -12, 0], opacity: [0.2, 0.7, 0.2] }} transition={{ duration: 3.9, repeat: Infinity, ease: "easeInOut" }} />
          <div className="welcome-scene__coordinates">JOB FAIR AI <span>•</span> {activityCode === "business" ? "PREVIEW" : `BOOTH ${({ photo: "01", interview: "02", human: "03" })[activityCode]}`}</div>
        </div>
      </motion.div>
      <motion.div className="welcome-copy" initial={reduceMotion ? false : "hidden"} animate="visible" variants={{ hidden: {}, visible: { transition: { staggerChildren: 0.12, delayChildren: 0.12 } } }}>
        <motion.p className="welcome-eyebrow" variants={{ hidden: { opacity: 0, y: 12 }, visible: { opacity: 1, y: 0 } }}>JOB FAIR AI <span>•</span> EXPLORE WHAT’S NEXT</motion.p>
        <motion.h1 className="headline" variants={{ hidden: { opacity: 0, y: 22 }, visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } } }}>
          {activity.headline.map((line) => <span key={line}>{line}</span>)}
        </motion.h1>
        <motion.p className="lede" variants={{ hidden: { opacity: 0, y: 16 }, visible: { opacity: 1, y: 0, transition: { duration: 0.45 } } }}>{activity.intro}</motion.p>
      </motion.div>
    </>
  );
}
