'use client';

type AudioContextCtor = typeof AudioContext;

export type MarketSpeechAsset = 'forex' | 'gold' | 'fuel';

export const MARKET_SPEECH_PHRASES: Record<MarketSpeechAsset, string> = {
  forex: 'exchange rate',
  gold: 'gold price',
  fuel: 'oil price',
};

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
 * Unlocks Web Audio API and warms up Web Speech Synthesis voices on the first
 * user gesture so voice alerts play reliably on mobile and desktop browsers.
 */
export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
    }
  } catch {
    // Ignore autoplay or audio initialization errors
  }
}

/**
 * Immediately stops any active voice alert (e.g., when the user clicks Mute).
 */
export function stopMarketSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore speech synthesis errors
  }
}

/**
 * Speaks the asset phrase using browser Speech-to-Speak (Web Speech API):
 * - forex -> "exchange rate"
 * - gold  -> "gold price"
 * - fuel  -> "oil price"
 */
export function speakMarketAlert(asset: MarketSpeechAsset): boolean {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    const phrase = MARKET_SPEECH_PHRASES[asset] || 'exchange rate';
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(phrase);
    utterance.lang = 'en-US';
    utterance.rate = 0.95;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    const voices = synth.getVoices();
    if (voices && voices.length > 0) {
      const preferredVoice =
        voices.find((v) => v.lang.toLowerCase() === 'en-us' && v.localService) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }
    }

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

interface ToneNote {
  freq: number;
  startOffset: number;
  duration: number;
  gain: number;
  type: OscillatorType;
}

function playFallbackTone(kind: 'up' | 'down' | 'alert' = 'alert'): boolean {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime + 0.02;
    let notes: ToneNote[];

    if (kind === 'up') {
      notes = [
        {freq: 1046.5, startOffset: 0.0, duration: 0.16, gain: 0.18, type: 'sine'},
        {freq: 1318.5, startOffset: 0.13, duration: 0.16, gain: 0.18, type: 'sine'},
        {freq: 1567.98, startOffset: 0.26, duration: 0.22, gain: 0.2, type: 'triangle'},
      ];
    } else if (kind === 'down') {
      notes = [
        {freq: 783.99, startOffset: 0.0, duration: 0.16, gain: 0.18, type: 'triangle'},
        {freq: 659.25, startOffset: 0.15, duration: 0.16, gain: 0.18, type: 'triangle'},
        {freq: 523.25, startOffset: 0.3, duration: 0.36, gain: 0.2, type: 'sine'},
      ];
    } else {
      notes = [
        {freq: 880.0, startOffset: 0.0, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1108.73, startOffset: 0.11, duration: 0.13, gain: 0.2, type: 'sine'},
        {freq: 1318.51, startOffset: 0.22, duration: 0.22, gain: 0.22, type: 'triangle'},
      ];
    }

    notes.forEach((n) => {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      osc.type = n.type;
      osc.frequency.setValueAtTime(n.freq, now + n.startOffset);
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

/**
 * Plays a Speech-to-Speak voice notification for the given market asset
 * ("exchange rate", "gold price", or "oil price"), falling back to a short
 * synthesized tone only if SpeechSynthesis is unavailable in the browser.
 */
export function playMarketRingtone(
  kind: 'up' | 'down' | 'alert' = 'alert',
  asset: MarketSpeechAsset = 'forex'
): boolean {
  const spoke = speakMarketAlert(asset);
  if (spoke) return true;
  return playFallbackTone(kind);
}
