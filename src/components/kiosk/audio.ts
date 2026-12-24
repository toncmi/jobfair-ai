/** Microphone capture for the kiosk. Everything here stays in this browser. */

const TARGET_RATE = 16_000;
/** A 20 ms window louder than this counts as sound, well above room noise. */
const SPEECH_WINDOW_RMS = 0.02;
/** Five such windows, a tenth of a second in all, means someone spoke. */
const MIN_SPEECH_WINDOWS = 5;

export interface Microphone {
  stream: MediaStream;
  /** Current loudness, from 0 to 1. */
  level: () => number;
  stop: () => void;
}

export async function openMicrophone(): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    video: false,
  });
  const context = new AudioContext();
  await context.resume();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);

  return {
    stream,
    level: () => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      // Speech is quiet on this scale, so it is lifted to fill the meter.
      return Math.min(1, Math.sqrt(sum / samples.length) * 5);
    },
    stop: () => {
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    },
  };
}

function encodeWav(samples: Float32Array, rate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i += 1) view.setUint8(offset + i, value.charCodeAt(i));
  };
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(44 + index * 2, clamped * 0x7fff, true);
  });
  return new Blob([buffer], { type: "audio/wav" });
}

/** Converts a recording to 16 kHz mono WAV, and reports whether anyone spoke. */
export async function prepareRecording(recording: Blob) {
  const decoder = new AudioContext();
  const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
  void decoder.close();

  const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const offline = new OfflineAudioContext(1, length, TARGET_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);

  return { wav: encodeWav(samples, TARGET_RATE), silent: !hasSpeech(samples) };
}

/**
 * Looks for speech in 20 ms windows rather than averaging the whole clip: a one-word
 * answer in an eight-second recording is mostly silence, yet clearly spoken.
 */
function hasSpeech(samples: Float32Array) {
  const window = Math.round(TARGET_RATE * 0.02);
  let loudWindows = 0;
  for (let start = 0; start + window <= samples.length; start += window) {
    let sum = 0;
    for (let i = start; i < start + window; i += 1) sum += samples[i]! * samples[i]!;
    if (Math.sqrt(sum / window) > SPEECH_WINDOW_RMS) loudWindows += 1;
    if (loudWindows >= MIN_SPEECH_WINDOWS) return true;
  }
  return false;
}
