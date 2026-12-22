/**
 * VoiceAlertService
 * Extensible browser Web Speech API wrapper.
 * - English (en-IN) default, extensible to Telugu (te-IN), Hindi (hi-IN), and additional languages
 * - Respects volume setting (0.0 to 1.0)
 * - Cancels prior utterance to avoid overlapping voice announcements
 */

const LANG_LOCALE_MAP = {
  en: 'en-IN',
  te: 'te-IN',
  hi: 'hi-IN',
};

export function resolveSpeechLocale(langCode = 'en') {
  const base = String(langCode || 'en').split('-')[0].toLowerCase();
  return LANG_LOCALE_MAP[base] || 'en-IN';
}

export function isSpeechSupported() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopSpeaking() {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakAlert(text, { lang = 'en', volume = 0.7, rate = 0.96 } = {}) {
  if (!isSpeechSupported() || !text) return false;
  const safeVol = Math.min(1, Math.max(0, Number.isFinite(Number(volume)) ? Number(volume) : 0.7));
  if (safeVol === 0) return false;

  try {
    // Prevent overlapping speech announcements
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(String(text));
    const locale = resolveSpeechLocale(lang);
    utterance.lang = locale;
    utterance.volume = safeVol;
    utterance.rate = rate;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices?.() || [];
    const baseLang = locale.split('-')[0].toLowerCase();
    const exactMatch = voices.find((v) => v.lang?.toLowerCase() === locale.toLowerCase());
    const prefixMatch = voices.find((v) => v.lang?.toLowerCase().startsWith(baseLang));
    if (exactMatch) utterance.voice = exactMatch;
    else if (prefixMatch) utterance.voice = prefixMatch;

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export const VoiceAlertService = {
  speak: speakAlert,
  stop: stopSpeaking,
  isSupported: isSpeechSupported,
  resolveLocale: resolveSpeechLocale,
};

export default VoiceAlertService;
