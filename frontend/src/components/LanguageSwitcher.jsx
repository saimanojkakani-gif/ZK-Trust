import React from 'react';
import { useTranslation } from 'react-i18next';
import { Languages } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../i18n';
import { useAccessibility } from '../context/AccessibilityContext';

export default function LanguageSwitcher({ compact = false, className = '' }) {
  const { i18n, t } = useTranslation();
  const { notify } = useAccessibility();

  const currentLang = (i18n.language || 'en').split('-')[0];

  const handleSelect = async (langCode) => {
    if (langCode === currentLang) return;
    await i18n.changeLanguage(langCode);
    const localizedMsg = i18n.getFixedT(langCode)('accessibility.voiceMessages.languageChanged');
    notify({
      type: 'info',
      message: localizedMsg,
      voiceText: localizedMsg,
      durationMs: 3200,
    });
  };

  return (
    <div
      role="group"
      aria-label={t('language.label')}
      className={`inline-flex items-center gap-0.5 rounded-lg bg-[#141e34]/90 border border-slate-700/80 p-0.5 shrink-0 ${className}`}
    >
      {!compact && (
        <Languages
          className="w-3.5 h-3.5 text-cyan-400 mx-1 shrink-0 hidden xl:inline-block"
          aria-hidden="true"
        />
      )}
      {SUPPORTED_LANGUAGES.map((lang, index) => {
        const isSelected = currentLang === lang.code;
        return (
          <React.Fragment key={lang.code}>
            {index > 0 && (
              <span className="text-slate-600 text-[10px] select-none" aria-hidden="true">
                |
              </span>
            )}
            <button
              type="button"
              lang={lang.code}
              onClick={() => handleSelect(lang.code)}
              aria-pressed={isSelected}
              aria-label={t('language.switchAria', { lang: lang.label })}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                isSelected
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80 border border-transparent'
              }`}
            >
              {lang.label}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}
