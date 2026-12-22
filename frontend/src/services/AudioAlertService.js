/**
 * AudioAlertService
 * Lightweight locally generated Web Audio API buzzer/chime service.
 * - Zero external audio dependencies
 * - Respects browser autoplay restrictions (activated via user interaction)
 * - Prevents overlapping/repeated sounds by cancelling active nodes before starting new cues
 * - Supports volume control (0.0 to 1.0)
 */

let activeCtx = null;
let activeTimer = null;
let audioUnlocked = false;

function getAudioContextClass() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

export function stopActiveAudio() {
  if (activeTimer) {
    clearTimeout(activeTimer);
    activeTimer = null;
  }
  if (activeCtx) {
    try {
      activeCtx.close();
    } catch {
      // Ignore close errors
    }
    activeCtx = null;
  }
}

/**
 * Unlocks Web Audio API playback following a user gesture.
 */
export function unlockAudio() {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return false;
  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    audioUnlocked = true;
    setTimeout(() => {
      try {
        ctx.close();
      } catch {
        // ignore
      }
    }, 100);
    return true;
  } catch {
    return false;
  }
}

export function isAudioUnlocked() {
  return audioUnlocked;
}

/**
 * Plays a short, distinct audio cue for the given alert type.
 * Types: 'success' | 'error' | 'warning' | 'info' | 'security' | 'replay'
 */
export function playAlertCue(type = 'info', volume = 0.7) {
  const AudioCtx = getAudioContextClass();
  if (!AudioCtx) return false;

  const safeVol = Math.min(1, Math.max(0, Number.isFinite(Number(volume)) ? Number(volume) : 0.7));
  if (safeVol === 0) return false;

  // Cancel any currently playing cue to prevent overlapping sounds
  stopActiveAudio();

  try {
    const ctx = new AudioCtx();
    activeCtx = ctx;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    const scheduleTone = (freq, startOffset, duration, wave = 'sine', baseGain = 0.12) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const peak = Math.max(0.0002, baseGain * safeVol);
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peak, now + startOffset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (type === 'success') {
      scheduleTone(523.25, 0, 0.13, 'sine', 0.1);
      scheduleTone(659.25, 0.11, 0.18, 'sine', 0.11);
    } else if (type === 'error') {
      scheduleTone(220, 0, 0.15, 'square', 0.07);
      scheduleTone(180, 0.18, 0.2, 'square', 0.07);
    } else if (type === 'security' || type === 'replay') {
      scheduleTone(360, 0, 0.09, 'sawtooth', 0.08);
      scheduleTone(280, 0.12, 0.09, 'sawtooth', 0.08);
      scheduleTone(200, 0.24, 0.18, 'sawtooth', 0.09);
    } else if (type === 'warning') {
      scheduleTone(440, 0, 0.12, 'triangle', 0.1);
      scheduleTone(440, 0.16, 0.12, 'triangle', 0.09);
    } else {
      scheduleTone(587.33, 0, 0.14, 'sine', 0.08);
    }

    activeTimer = setTimeout(() => {
      stopActiveAudio();
    }, 900);
    return true;
  } catch {
    stopActiveAudio();
    return false;
  }
}

export const AudioAlertService = {
  play: playAlertCue,
  stop: stopActiveAudio,
  unlock: unlockAudio,
  isUnlocked: isAudioUnlocked,
};

export default AudioAlertService;
