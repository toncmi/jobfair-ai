"use client";

import { useCallback, useEffect, useRef } from "react";
import { kioskApi, type SpeechLine } from "./api";

type Loaded = { audio: Blob; caption: string } | null;

/** The longest a line may play before the conversation moves on regardless. */
const MAX_LINE_MS = 30_000;

/**
 * Plays the interviewer's lines. Lines are fetched once and can be loaded ahead, so
 * the next question is ready while the visitor is still answering. If a line cannot
 * be fetched or played, it resolves at once: the words are always on screen as well.
 */
export function useInterviewerVoice(sessionId: string) {
  const cache = useRef(new Map<string, Promise<Loaded>>());
  const current = useRef<{ audio: HTMLAudioElement; context: AudioContext; done: () => void } | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const samples = useRef(new Float32Array(512));

  const load = useCallback(
    (line: SpeechLine) => {
      const key = JSON.stringify(line);
      let pending = cache.current.get(key);
      if (!pending) {
        pending = kioskApi.speech(sessionId, line).catch(() => null);
        cache.current.set(key, pending);
      }
      return pending;
    },
    [sessionId],
  );

  const stop = useCallback(() => {
    const playing = current.current;
    current.current = null;
    analyser.current = null;
    if (!playing) return;
    playing.audio.pause();
    URL.revokeObjectURL(playing.audio.src);
    void playing.context.close();
    playing.done();
  }, []);

  /** Plays a line and resolves when it ends. `onCaption` receives the words as it starts. */
  const say = useCallback(
    async (line: SpeechLine, onCaption?: (caption: string) => void) => {
      stop();
      const loaded = await load(line);
      if (!loaded) return;
      onCaption?.(loaded.caption);

      const audio = new Audio(URL.createObjectURL(loaded.audio));
      const context = new AudioContext();
      const node = context.createAnalyser();
      node.fftSize = 512;
      context.createMediaElementSource(audio).connect(node);
      node.connect(context.destination);

      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => finish(), MAX_LINE_MS);
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        current.current = { audio, context, done: finish };
        analyser.current = node;
        audio.onended = () => stop();
        audio.onerror = () => stop();
        void context
          .resume()
          .then(() => audio.play())
          .catch(() => stop());
      });
    },
    [load, stop],
  );

  /** The interviewer's loudness now, from 0 to 1, for the frame around the portrait. */
  const level = useCallback(() => {
    const node = analyser.current;
    if (!node) return 0;
    node.getFloatTimeDomainData(samples.current);
    let sum = 0;
    for (const sample of samples.current) sum += sample * sample;
    return Math.min(1, Math.sqrt(sum / samples.current.length) * 4);
  }, []);

  useEffect(() => stop, [stop]);

  return { say, load, stop, level };
}
