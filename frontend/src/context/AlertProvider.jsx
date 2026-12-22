import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import AudioAlertService from '../services/AudioAlertService';
import VoiceAlertService from '../services/VoiceAlertService';

export const SOUND_ENABLED_KEY = 'zktrust_sound_enabled';
export const VOICE_ENABLED_KEY = 'zktrust_voice_enabled';
export const AUDIO_VOLUME_KEY = 'zktrust_audio_volume';
const DEDUPE_WINDOW_MS = 2000;

const AlertContext = createContext(null);

function readBoolStorage(key, fallback = false) {
  try {
    const val = window.localStorage.getItem(key);
    if (val === null) return fallback;
    return val === 'true';
  } catch {
    return fallback;
  }
}

function readVolumeStorage() {
  try {
    const raw = window.localStorage.getItem(AUDIO_VOLUME_KEY);
    if (raw === null) return 0.7;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0.7;
  } catch {
    return 0.7;
  }
}

export function AlertProvider({ children }) {
  const { i18n } = useTranslation();

  // IMPORTANT: Audio and Voice are OPTIONAL and DISABLED by default until user enables them
  const [soundEnabled, setSoundEnabled] = useState(() => readBoolStorage(SOUND_ENABLED_KEY, false));
  const [voiceEnabled, setVoiceEnabled] = useState(() => readBoolStorage(VOICE_ENABLED_KEY, false));
  const [volume, setVolumeState] = useState(() => readVolumeStorage());
  const [alerts, setAlerts] = useState([]);

  const alertIdRef = useRef(0);
  const recentKeysRef = useRef(new Map());

  useEffect(() => {
    try {
      window.localStorage.setItem(SOUND_ENABLED_KEY, String(soundEnabled));
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(VOICE_ENABLED_KEY, String(voiceEnabled));
    } catch {
      // ignore
    }
  }, [voiceEnabled]);

  useEffect(() => {
    try {
      window.localStorage.setItem(AUDIO_VOLUME_KEY, String(volume));
    } catch {
      // ignore
    }
  }, [volume]);

  const dismissAlert = useCallback((id) => {
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }, []);

  const setVolume = useCallback((nextVal) => {
    const clamped = Math.min(1, Math.max(0, Number(nextVal)));
    if (Number.isFinite(clamped)) setVolumeState(Math.round(clamped * 100) / 100);
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      if (next) {
        AudioAlertService.unlock();
      } else {
        AudioAlertService.stop();
      }
      return next;
    });
  }, []);

  const toggleVoice = useCallback(() => {
    setVoiceEnabled((prev) => {
      const next = !prev;
      if (!next) VoiceAlertService.stop();
      return next;
    });
  }, []);

  /**
   * Emits a deduplicated visual + optional audio + optional voice notification.
   * Supported types: 'success' | 'error' | 'warning' | 'info' | 'security'
   */
  const notify = useCallback(
    ({ type = 'info', message, voiceText, cueType, durationMs = 5500, force = false }) => {
      if (!message) return null;

      // Prevent repeated identical notifications within 2 seconds
      const dedupeKey = `${type}:${String(message).trim()}`;
      const now = Date.now();
      const lastSeen = recentKeysRef.current.get(dedupeKey);
      if (!force && lastSeen && now - lastSeen < DEDUPE_WINDOW_MS) {
        return null;
      }
      recentKeysRef.current.set(dedupeKey, now);

      const id = ++alertIdRef.current;
      const item = { id, type, message, timestamp: now };
      setAlerts((prev) => [item, ...prev].slice(0, 4));

      if (soundEnabled) {
        AudioAlertService.play(cueType || type, volume);
      }
      if (voiceEnabled) {
        VoiceAlertService.speak(voiceText || message, {
          lang: i18n.language || 'en',
          volume,
        });
      }

      if (durationMs > 0) {
        setTimeout(() => {
          setAlerts((prev) => prev.filter((a) => a.id !== id));
        }, durationMs);
      }
      return id;
    },
    [soundEnabled, voiceEnabled, volume, i18n.language]
  );

  return (
    <AlertContext.Provider
      value={{
        soundEnabled,
        voiceEnabled,
        volume,
        setVolume,
        toggleSound,
        toggleVoice,
        alerts,
        notify,
        dismissAlert,
        speak: (text) =>
          voiceEnabled &&
          VoiceAlertService.speak(text, { lang: i18n.language || 'en', volume }),
        playCue: (cueType) => soundEnabled && AudioAlertService.play(cueType, volume),
        unlockAudio: AudioAlertService.unlock,
      }}
    >
      {children}
    </AlertContext.Provider>
  );
}

export function useAlerts() {
  const ctx = useContext(AlertContext);
  if (!ctx) {
    throw new Error('useAlerts must be used within AlertProvider');
  }
  return ctx;
}

export default AlertProvider;
