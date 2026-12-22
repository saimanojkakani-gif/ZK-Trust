import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  RotateCcw,
  Languages,
  Bell,
} from 'lucide-react';
import { useAccessibility } from '../context/AccessibilityContext';
import LanguageSwitcher from './LanguageSwitcher';

/**
 * NotificationSettings
 * Reusable sound, voice, volume, alert preview, language, and Replay Tutorial panel.
 */
export default function NotificationSettings() {
  const { t } = useTranslation();
  const {
    voiceEnabled,
    soundEnabled,
    volume,
    setVolume,
    toggleVoice,
    toggleSound,
    notify,
    unlockAudio,
    replayOnboarding,
  } = useAccessibility();

  const triggerPreview = (type, message, voiceText, cueType) => {
    unlockAudio?.();
    notify({ type, message, voiceText, cueType, force: true });
  };

  return (
    <div className="bg-slate-900/90 rounded-2xl border border-cyan-500/20 p-4 sm:p-6 space-y-5">
      <div className="space-y-1">
        <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Languages className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>{t('settings.accessibilityTitle', 'Language & Accessibility')}</span>
        </h2>
        <p className="text-[11px] text-slate-400">
          {t(
            'settings.accessibilityDesc',
            'Audio and voice alerts are optional and disabled by default until you enable them.'
          )}
        </p>
      </div>

      {/* Language Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
        <span className="text-xs font-semibold text-slate-200">{t('language.label', 'Language')}</span>
        <LanguageSwitcher />
      </div>

      {/* Sound & Voice Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={soundEnabled}
          className={`min-h-[44px] p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
            soundEnabled
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-100'
              : 'bg-slate-950 border-slate-800 text-slate-300'
          }`}
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <VolumeX className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold">
              {t('settings.soundToggleLabel', 'Audio Buzzer Alerts')} (
              {soundEnabled ? t('accessibility.soundOn', 'Sound On') : t('accessibility.soundOff', 'Muted')})
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings.soundToggleHint', 'Short distinct tones for success, warning, error, and security events.')}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={toggleVoice}
          aria-pressed={voiceEnabled}
          className={`min-h-[44px] p-3.5 rounded-xl border text-left transition-all flex items-start gap-3 ${
            voiceEnabled
              ? 'bg-cyan-500/10 border-cyan-500/40 text-cyan-100'
              : 'bg-slate-950 border-slate-800 text-slate-300'
          }`}
        >
          {voiceEnabled ? (
            <Mic className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" aria-hidden="true" />
          ) : (
            <MicOff className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-bold">
              {t('settings.voiceToggleLabel', 'Voice Announcements')} (
              {voiceEnabled ? t('accessibility.voiceOn', 'Voice On') : t('accessibility.voiceOff', 'Voice Off')})
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              {t('settings.voiceToggleHint', 'Reads important alerts aloud in English, Telugu, or Hindi.')}
            </p>
          </div>
        </button>
      </div>

      {/* Volume Slider */}
      <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <label htmlFor="zk-audio-volume" className="font-semibold text-slate-200 flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>Alert Volume</span>
          </label>
          <span className="font-mono text-cyan-300 font-bold">{Math.round((volume ?? 0.7) * 100)}%</span>
        </div>
        <input
          id="zk-audio-volume"
          type="range"
          min="0"
          max="1"
          step="0.05"
          value={volume ?? 0.7}
          onChange={(e) => setVolume?.(parseFloat(e.target.value))}
          className="w-full accent-cyan-400 cursor-pointer"
        />
      </div>

      {/* Test Alert Previews */}
      <div className="space-y-2.5 pt-2 border-t border-slate-800">
        <div className="text-xs font-semibold text-slate-300">
          {t('settings.testAlertsLabel', 'Preview Accessible Alerts')}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              triggerPreview(
                'success',
                'Credential verified successfully.',
                t('accessibility.voiceMessages.verificationSuccess', 'Your credential has been verified successfully.')
              )
            }
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-xs font-semibold"
          >
            Test Success
          </button>
          <button
            type="button"
            onClick={() =>
              triggerPreview(
                'warning',
                'Credential is about to expire.',
                'Your credential is about to expire.'
              )
            }
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/40 text-xs font-semibold"
          >
            Test Warning
          </button>
          <button
            type="button"
            onClick={() =>
              triggerPreview(
                'error',
                'Credential verification failed.',
                t('accessibility.voiceMessages.verificationFailed', 'Verification failed. Please try again.')
              )
            }
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/40 text-xs font-semibold"
          >
            Test Error
          </button>
          <button
            type="button"
            onClick={() =>
              triggerPreview(
                'info',
                'Verification request received.',
                'Verification request received.'
              )
            }
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/40 text-xs font-semibold"
          >
            Test Info
          </button>
          <button
            type="button"
            onClick={() =>
              triggerPreview(
                'security',
                'Invalid proof detected.',
                'Security alert. Invalid proof detected.',
                'security'
              )
            }
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-red-900/70 hover:bg-red-800/80 text-amber-200 border border-amber-400 text-xs font-bold"
          >
            Test Security Alert
          </button>
          <button
            type="button"
            onClick={replayOnboarding}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/40 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('settings.replayOnboardingBtn', 'Replay 5-Step Tutorial')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
