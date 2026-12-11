'use client';

type AudioContextCtor = typeof AudioContext;

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  const Ctor = win.AudioContext || win.webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio API on the first user gesture so automatic
 * market-update ringtones can play reliably on mobile and desktop browsers.
 */
export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  } catch {
    // Ignore autoplay or audio initialization errors
  }
}

interface ToneNote {
  freq: number;
  startOffset: number;
  duration: number;
  gain: number;
  type: OscillatorType;
}

/**
 * Synthesizes a clear, pleasant multi-tone ringtone chime via Web Audio API.
 * Works offline (PWA) with zero external audio files.
 */
export function playMarketRingtone(
  kind: 'up' | 'down' | 'alert' = 'alert'
): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.02;
    let notes: ToneNote[];

    if (kind === 'up') {
      // Rising bright chime (C6 -> E6 -> G6 -> C7)
      notes = [
        {freq: 1046.5, startOffset: 0.0, duration: 0.16, gain: 0.18, type: 'sine'},
        {freq: 1318.5, startOffset: 0.13, duration: 0.16, gain: 0.18, type: 'sine'},
        {freq: 1567.98, startOffset: 0.26, duration: 0.22, gain: 0.2, type: 'triangle'},
        {freq: 2093.0, startOffset: 0.42, duration: 0.35, gain: 0.16, type: 'sine'},
      ];
    } else if (kind === 'down') {
      // Descending alert chime (G5 -> E5 -> C5)
      notes = [
        {freq: 783.99, startOffset: 0.0, duration: 0.16, gain: 0.18, type: 'triangle'},
        {freq: 659.25, startOffset: 0.15, duration: 0.16, gain: 0.18, type: 'triangle'},
        {freq: 523.25, startOffset: 0.3, duration: 0.36, gain: 0.2, type: 'sine'},
      ];
    } else {
      // Classic double-ring phone chime (A5 -> C#6 -> E6 x2)
      notes = [
        {freq: 880.0, startOffset: 0.0, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1108.73, startOffset: 0.11, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1318.51, startOffset: 0.22, duration: 0.22, gain: 0.22, type: 'triangle'},
        {freq: 880.0, startOffset: 0.52, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1108.73, startOffset: 0.63, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1318.51, startOffset: 0.74, duration: 0.32, gain: 0.22, type: 'triangle'},
      ];
    }

    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.startOffset);

      // Smooth attack & exponential decay envelope to prevent speaker clicks
      gainNode.gain.setValueAtTime(0.0001, now + n.startOffset);
      gainNode.gain.linearRampToValueAtTime(n.gain, now + n.startOffset + 0.02);
      gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        now + n.startOffset + n.duration
      );

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);
      osc.start(now + n.startOffset);
      osc.stop(now + n.startOffset + n.duration + 0.03);
    });

    return true;
  } catch {
    return false;
  }
}
