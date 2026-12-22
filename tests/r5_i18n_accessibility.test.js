import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const feSrc = path.join(rootDir, 'frontend', 'src');

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

function getByPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, part) => (acc ? acc[part] : undefined), obj);
}

async function runTests() {
  console.log('\n=== ZK-Trust R5: Multilingual (EN/TE/HI) & Accessibility Tests ===\n');

  let passed = 0;
  function test(name, fn) {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  const enPath = path.join(feSrc, 'locales/en/translation.json');
  const tePath = path.join(feSrc, 'locales/te/translation.json');
  const hiPath = path.join(feSrc, 'locales/hi/translation.json');

  const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
  const te = JSON.parse(fs.readFileSync(tePath, 'utf8'));
  const hi = JSON.parse(fs.readFileSync(hiPath, 'utf8'));

  const enKeys = flattenKeys(en);
  const teKeys = flattenKeys(te);
  const hiKeys = flattenKeys(hi);

  // 1. Key parity across EN, TE, HI
  test('1. EN, TE, and HI translation JSON files have 100% identical key parity', () => {
    assert.ok(enKeys.length >= 150, `Expected comprehensive translation keys, got ${enKeys.length}`);
    const missingInTe = enKeys.filter((k) => !teKeys.includes(k));
    const missingInHi = enKeys.filter((k) => !hiKeys.includes(k));
    const extraInTe = teKeys.filter((k) => !enKeys.includes(k));
    const extraInHi = hiKeys.filter((k) => !enKeys.includes(k));

    assert.deepStrictEqual(missingInTe, [], `Missing keys in te: ${missingInTe.join(', ')}`);
    assert.deepStrictEqual(missingInHi, [], `Missing keys in hi: ${missingInHi.join(', ')}`);
    assert.deepStrictEqual(extraInTe, [], `Extra keys in te: ${extraInTe.join(', ')}`);
    assert.deepStrictEqual(extraInHi, [], `Extra keys in hi: ${extraInHi.join(', ')}`);
  });

  // 2. No empty or placeholder strings
  test('2. No empty strings or placeholder text in EN, TE, HI translations', () => {
    const badPatterns = [/telugu translation/i, /hindi translation/i, /\bTODO\b/i, /\bFIXME\b/i, /lorem ipsum/i];
    for (const [lang, obj, keys] of [['en', en, enKeys], ['te', te, teKeys], ['hi', hi, hiKeys]]) {
      for (const key of keys) {
        const val = getByPath(obj, key);
        assert.strictEqual(typeof val, 'string', `${lang}:${key} must be a string`);
        assert.ok(val.trim().length > 0, `${lang}:${key} must not be empty`);
        for (const pat of badPatterns) {
          assert.strictEqual(pat.test(val), false, `${lang}:${key} contains placeholder pattern: ${pat}`);
        }
      }
    }
  });

  // 3. Authentic Telugu & Hindi Unicode scripts
  test('3. Telugu and Hindi files contain authentic native Unicode scripts', () => {
    const teluguRegex = /[\u0C00-\u0C7F]/;
    const hindiRegex = /[\u0900-\u097F]/;

    const teValues = teKeys.map((k) => getByPath(te, k));
    const hiValues = hiKeys.map((k) => getByPath(hi, k));

    const teNativeCount = teValues.filter((v) => teluguRegex.test(v)).length;
    const hiNativeCount = hiValues.filter((v) => hindiRegex.test(v)).length;

    assert.ok(teNativeCount / teKeys.length > 0.85, `Expected >85% Telugu script strings, got ${teNativeCount}/${teKeys.length}`);
    assert.ok(hiNativeCount / hiKeys.length > 0.85, `Expected >85% Hindi script strings, got ${hiNativeCount}/${hiKeys.length}`);
  });

  // 4. Required voice confirmation strings
  test('4. Required voice output prompts exist verbatim in EN (en-IN), TE (te-IN), and HI (hi-IN)', () => {
    assert.strictEqual(en.accessibility.voiceMessages.verificationSuccess, 'Credential verification successful.');
    assert.strictEqual(te.accessibility.voiceMessages.verificationSuccess, 'ధృవీకరణ విజయవంతమైంది.');
    assert.strictEqual(hi.accessibility.voiceMessages.verificationSuccess, 'सत्यापन सफल हुआ।');
  });

  // 5. i18n configuration & persistence
  test('5. i18n.js configures en, te, hi with localStorage persistence and speech locale codes', () => {
    const i18nSrc = fs.readFileSync(path.join(feSrc, 'i18n.js'), 'utf8');
    assert.ok(i18nSrc.includes("zktrust_language"), 'Must persist selected language in localStorage');
    assert.ok(i18nSrc.includes("'en-IN'"), 'Must include en-IN speech locale');
    assert.ok(i18nSrc.includes("'te-IN'"), 'Must include te-IN speech locale');
    assert.ok(i18nSrc.includes("'hi-IN'"), 'Must include hi-IN speech locale');
    assert.ok(i18nSrc.includes('document.documentElement.lang'), 'Must update <html lang> dynamically');
  });

  // 6. Language switcher ARIA & labels
  test('6. LanguageSwitcher displays English | తెలుగు | हिन्दी with ARIA attributes', () => {
    const switcher = fs.readFileSync(path.join(feSrc, 'components/LanguageSwitcher.jsx'), 'utf8');
    assert.ok(switcher.includes('aria-pressed'), 'Must expose aria-pressed state');
    assert.ok(switcher.includes('aria-label'), 'Must expose accessible aria-label');
    assert.ok(switcher.includes('changeLanguage'), 'Must switch language without reloading');
    assert.strictEqual(en.language.en, 'English');
    assert.strictEqual(en.language.te, 'తెలుగు');
    assert.strictEqual(en.language.hi, 'हिन्दी');
  });

  // 7. Voice output + short audio cues + mute controls
  test('7. AccessibilityContext/AlertProvider/Services implement Web Speech API, Web Audio cues, and mute/voice toggles', () => {
    const ctxSrc = [
      fs.readFileSync(path.join(feSrc, 'context/AccessibilityContext.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'context/AlertProvider.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'services/AudioAlertService.js'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'services/VoiceAlertService.js'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'components/onboarding/OnboardingProvider.jsx'), 'utf8'),
    ].join('\n');
    assert.ok(ctxSrc.includes('speechSynthesis'), 'Must integrate speechSynthesis');
    assert.ok(ctxSrc.includes('SpeechSynthesisUtterance'), 'Must use SpeechSynthesisUtterance');
    assert.ok(ctxSrc.includes('AudioContext'), 'Must synthesize short audio cues via Web Audio API');
    assert.ok(ctxSrc.includes('toggleVoice'), 'Must provide voice on/off toggle');
    assert.ok(ctxSrc.includes('toggleSound'), 'Must provide audio mute/unmute toggle');
    assert.ok(ctxSrc.includes('zktrust_onboarding_completed'), 'Must persist onboarding completion status');
    assert.ok(ctxSrc.includes("'replay'"), 'Must include dedicated replay attack audio cue');
  });

  // 8. Accessible visual alert banner
  test('8. AccessibleAlertBanner & AlertNotification use icons, colors, non-color labels, and ARIA live regions', () => {
    const bannerSrc = [
      fs.readFileSync(path.join(feSrc, 'components/AccessibleAlertBanner.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'components/AlertNotification.jsx'), 'utf8'),
    ].join('\n');
    assert.ok(bannerSrc.includes('CheckCircle2'), 'Must include success icon');
    assert.ok(bannerSrc.includes('AlertCircle'), 'Must include error icon');
    assert.ok(bannerSrc.includes('AlertTriangle'), 'Must include warning icon');
    assert.ok(bannerSrc.includes('Info'), 'Must include info icon');
    assert.ok(bannerSrc.includes('ShieldAlert'), 'Must include security alert icon');
    assert.ok(bannerSrc.includes('aria-live'), 'Must announce alerts via aria-live');
    assert.ok(bannerSrc.includes('role={cfg.ariaRole}'), 'Must expose alert/status roles');
    assert.ok(bannerSrc.includes('accessibility.status.'), 'Must display text status badge (not color only)');
  });

  // 9. Onboarding <= 5 steps with full controls
  test('9. OnboardingWizard has exactly 5 steps (<=5), Next/Previous/Skip/Finish, and dialog ARIA', () => {
    const stepKeys = Object.keys(en.onboarding.steps);
    assert.strictEqual(stepKeys.length, 5, `Onboarding must have <=5 steps (expected 5, got ${stepKeys.length})`);

    const modalSrc = [
      fs.readFileSync(path.join(feSrc, 'components/OnboardingModal.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'components/onboarding/OnboardingProvider.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'components/onboarding/OnboardingWizard.jsx'), 'utf8'),
    ].join('\n');
    assert.ok(modalSrc.includes('role="dialog"'), 'Must use role="dialog"');
    assert.ok(modalSrc.includes('aria-modal="true"'), 'Must set aria-modal="true"');
    assert.ok(modalSrc.includes('common.previous'), 'Must include Previous button');
    assert.ok(modalSrc.includes('common.next'), 'Must include Next button');
    assert.ok(modalSrc.includes('common.skip'), 'Must include Skip button');
    assert.ok(modalSrc.includes('common.finish'), 'Must include Finish button');
    assert.ok(modalSrc.includes('role="tablist"'), 'Must include step progress indicators');
    assert.ok(modalSrc.includes('Escape'), 'Must close on Escape key');
  });

  // 10. Fonts & 360px mobile CSS rules
  test('10. index.html and index.css configure Telugu/Hindi fonts, focus-visible, and 360px overflow protection', () => {
    const html = fs.readFileSync(path.join(rootDir, 'frontend/index.html'), 'utf8');
    const css = fs.readFileSync(path.join(feSrc, 'index.css'), 'utf8');
    assert.ok(html.includes('Noto+Sans+Telugu'), 'index.html must load Noto Sans Telugu font');
    assert.ok(html.includes('Noto+Sans+Devanagari'), 'index.html must load Noto Sans Devanagari font');
    assert.ok(css.includes('overflow-x: hidden'), 'index.css must prevent horizontal overflow at 360px');
    assert.ok(css.includes('Noto Sans Telugu'), 'index.css must list Telugu font fallback');
    assert.ok(css.includes('Noto Sans Devanagari'), 'index.css must list Devanagari font fallback');
    assert.ok(css.includes(':focus-visible'), 'index.css must provide visible keyboard focus outlines');
  });

  // 11. Replay tutorial & useTranslation wired across all pages
  test('11. All 13 main pages, Navbar, App, and ConsentModal integrate useTranslation', () => {
    const filesToCheck = [
      'App.jsx',
      'components/Navbar.jsx',
      'components/ConsentModal.jsx',
      'pages/LandingPage.jsx',
      'pages/UserDashboard.jsx',
      'pages/WalletPage.jsx',
      'pages/StudentVerification.jsx',
      'pages/AgeVerification.jsx',
      'pages/KycVerification.jsx',
      'pages/QrVerification.jsx',
      'pages/IssuerPortal.jsx',
      'pages/VerifierPortal.jsx',
      'pages/CredentialManagement.jsx',
      'pages/AuditLogPage.jsx',
      'pages/BlockchainRegistry.jsx',
      'pages/Settings.jsx',
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(feSrc, rel), 'utf8');
      assert.ok(content.includes('useTranslation'), `${rel} must integrate useTranslation`);
    }

    const settingsSrc = [
      fs.readFileSync(path.join(feSrc, 'pages/Settings.jsx'), 'utf8'),
      fs.readFileSync(path.join(feSrc, 'components/NotificationSettings.jsx'), 'utf8'),
    ].join('\n');
    assert.ok(settingsSrc.includes('replayOnboarding'), 'Settings must provide Replay Tutorial action');
    assert.ok(settingsSrc.includes('toggleVoice'), 'Settings must provide Voice toggle');
    assert.ok(settingsSrc.includes('toggleSound'), 'Settings must provide Sound toggle');
    assert.ok(settingsSrc.includes('Test Success'), 'Settings must allow previewing alerts');
  });

  console.log(`\n✅ All ${passed}/${passed} R5 Multilingual & Accessibility tests passed!\n`);
  console.log(`   Total translation keys per language: ${enKeys.length} (EN/TE/HI 100% parity)\n`);
  process.exit(0);
}

runTests();
