import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import enTranslation from './locales/en/translation.json';
import teTranslation from './locales/te/translation.json';
import hiTranslation from './locales/hi/translation.json';

export const LANGUAGE_STORAGE_KEY = 'zktrust_language';

export const SUPPORTED_LANGUAGES = [
  { code: 'en', label: 'English', speechLang: 'en-IN' },
  { code: 'te', label: 'తెలుగు', speechLang: 'te-IN' },
  { code: 'hi', label: 'हिन्दी', speechLang: 'hi-IN' },
];

export function getSpeechLangCode(langCode) {
  const match = SUPPORTED_LANGUAGES.find((l) => l.code === langCode);
  return match ? match.speechLang : 'en-IN';
}

function getInitialLanguage() {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved && SUPPORTED_LANGUAGES.some((l) => l.code === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage errors (SSR / privacy mode)
  }
  return 'en';
}

const initialLng = typeof window !== 'undefined' ? getInitialLanguage() : 'en';

i18n.use(initReactI18next).init({
  resources: {
    en: { translation: enTranslation },
    te: { translation: teTranslation },
    hi: { translation: hiTranslation },
  },
  lng: initialLng,
  fallbackLng: 'en',
  interpolation: {
    escapeValue: false,
  },
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLng;
}

i18n.on('languageChanged', (lng) => {
  const normalized = SUPPORTED_LANGUAGES.some((l) => l.code === lng) ? lng : 'en';
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, normalized);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = normalized;
    }
  } catch {
    // Ignore storage errors
  }
});

export default i18n;
