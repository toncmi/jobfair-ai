"use client";

import { useEffect, useRef, useState } from "react";
import { ANSWER_SECONDS } from "@/lib/interview/content";

const WARNING_SECONDS = 15;

function formatTime(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * The stop button during an answer. It draws the visitor's voice as it arrives,
 * and fills across as the time runs out, so they can see the machine is hearing them.
 */
export function VoiceBar({
  startedAt,
  level,
  onStop,
  seconds = ANSWER_SECONDS,
}: {
  startedAt: number;
  level: () => number;
  onStop: () => void;
  /** How long the visitor may speak. */
  seconds?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [remaining, setRemaining] = useState(seconds);

  useEffect(() => {
    const timer = setInterval(() => {
      const left = seconds - Math.floor((Date.now() - startedAt) / 1000);
      setRemaining(Math.max(0, left));
      if (left <= 0) onStop();
    }, 250);
    return () => clearInterval(timer);
  }, [startedAt, onStop, seconds]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    canvas.width = canvas.clientWidth;
    canvas.height = canvas.clientHeight;
    const color = getComputedStyle(canvas).color;
    let lastX = 0;
    let frame = 0;

    const draw = () => {
      const progress = Math.min(1, (Date.now() - startedAt) / (seconds * 1000));
      const x = Math.floor(progress * canvas.width);
      const height = Math.max(3, level() * canvas.height);
      context.fillStyle = color;
      context.fillRect(lastX, (canvas.height - height) / 2, Math.max(2, x - lastX), height);
      lastX = x;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [startedAt, level, seconds]);

  return (
    <button type="button" className="press voice-bar" onClick={onStop}>
      <canvas ref={canvasRef} className="voice-bar__trace" aria-hidden="true" />
      <span className="voice-bar__label">พูดจบแล้ว</span>
      <span className="voice-bar__time" data-warning={remaining <= Math.min(WARNING_SECONDS, seconds / 2) || undefined}>
        {remaining <= Math.min(WARNING_SECONDS, seconds / 2) ? `เหลือ ${remaining} วินาที` : formatTime(remaining)}
      </span>
    </button>
  );
}

/** A live meter for testing the microphone before the interview starts. */
export function LevelMeter({ level, onHeard }: { level: () => number; onHeard: () => void }) {
  const fillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let frame = 0;
    const draw = () => {
      const value = level();
      if (fillRef.current) fillRef.current.style.transform = `scaleX(${value})`;
      if (value > 0.15) onHeard();
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level, onHeard]);

  return (
    <div className="level-meter" aria-hidden="true">
      <div ref={fillRef} className="level-meter__fill" />
    </div>
  );
}
