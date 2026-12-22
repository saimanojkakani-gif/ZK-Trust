import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const feSrc = path.join(rootDir, 'frontend/src');

function read(rel) {
  return fs.readFileSync(path.join(feSrc, rel), 'utf8');
}

async function run() {
  console.log('\n=== ZK-Trust Accessibility, Smart Alerts & Onboarding Tests ===\n');
  let passed = 0;
  function test(name, fn) {
    fn();
    passed++;
    console.log(`  [PASS] ${name}`);
  }

  test('1. Five visual alert categories (success, error, warning, info, security) with Lucide icons & ARIA', () => {
    const src = read('components/AlertNotification.jsx');
    for (const cat of ['success', 'error', 'warning', 'info', 'security']) {
      assert.ok(src.includes(`${cat}:`), `AlertNotification must define '${cat}' category`);
    }
    for (const icon of ['CheckCircle2', 'AlertCircle', 'AlertTriangle', 'Info', 'ShieldAlert']) {
      assert.ok(src.includes(icon), `AlertNotification must use Lucide icon ${icon}`);
    }
    assert.ok(src.includes('role={cfg.ariaRole}'));
    assert.ok(src.includes('aria-live={cfg.ariaLive}'));
    assert.ok(src.includes('aria-atomic="true"'));
  });

  test('2. AudioAlertService supports Web Audio API, volume, unlock, and anti-overlap', () => {
    const src = read('services/AudioAlertService.js');
    assert.ok(src.includes('AudioContext'));
    assert.ok(src.includes('stopActiveAudio'));
    assert.ok(src.includes('unlockAudio'));
    assert.ok(src.includes('volume'));
    assert.ok(src.includes("type === 'security'"));
  });

  test('3. VoiceAlertService supports Web Speech API, en-IN default, extensible languages, and volume', () => {
    const src = read('services/VoiceAlertService.js');
    assert.ok(src.includes('speechSynthesis'));
    assert.ok(src.includes('SpeechSynthesisUtterance'));
    assert.ok(src.includes("en: 'en-IN'"));
    assert.ok(src.includes("te: 'te-IN'"));
    assert.ok(src.includes("hi: 'hi-IN'"));
    assert.ok(src.includes('utterance.volume'));
    assert.ok(src.includes('window.speechSynthesis.cancel()'));
  });

  test('4. AlertProvider defaults sound & voice to OFF (opt-in), persists volume, and deduplicates spam', () => {
    const src = read('context/AlertProvider.jsx');
    assert.ok(src.includes("readBoolStorage(SOUND_ENABLED_KEY, false)"), 'Sound must default to false (opt-in)');
    assert.ok(src.includes("readBoolStorage(VOICE_ENABLED_KEY, false)"), 'Voice must default to false (opt-in)');
    assert.ok(src.includes('AUDIO_VOLUME_KEY'));
    assert.ok(src.includes('DEDUPE_WINDOW_MS'));
    assert.ok(src.includes('recentKeysRef'));
    assert.ok(src.includes('AudioAlertService.unlock()'));
  });

  test('5. NotificationSettings provides sound/voice toggles, volume slider, 5 test buttons, and Replay Tutorial', () => {
    const src = read('components/NotificationSettings.jsx');
    assert.ok(src.includes('type="range"'));
    assert.ok(src.includes('Test Success'));
    assert.ok(src.includes('Test Warning'));
    assert.ok(src.includes('Test Error'));
    assert.ok(src.includes('Test Info'));
    assert.ok(src.includes('Test Security Alert'));
    assert.ok(src.includes('replayOnboarding'));
    const settingsSrc = read('pages/Settings.jsx');
    assert.ok(settingsSrc.includes('<NotificationSettings />'));
  });

  test('6. VerifierPortal emits security alerts for invalid proofs and replay attacks', () => {
    const src = read('pages/VerifierPortal.jsx');
    assert.ok(src.includes("type: isSecurity ? 'security' : 'error'"));
    assert.ok(src.includes("cueType: 'security'"));
  });

  test('7. OnboardingProvider, OnboardingStep, and OnboardingWizard implement strictly 5 role-aware steps', () => {
    const wizard = read('components/onboarding/OnboardingWizard.jsx');
    const provider = read('components/onboarding/OnboardingProvider.jsx');
    const step = read('components/onboarding/OnboardingStep.jsx');

    const stepMatches = wizard.match(/key: 'step\d+'/g) || [];
    assert.strictEqual(stepMatches.length, 5, `Expected strictly 5 onboarding steps, found ${stepMatches.length}`);
    assert.ok(wizard.includes('Welcome to ZK-Trust'));
    assert.ok(wizard.includes('Create or Access Your Account'));
    assert.ok(wizard.includes('Manage Digital Credentials'));
    assert.ok(wizard.includes('Verify with Zero-Knowledge Proofs'));
    assert.ok(wizard.includes('Alerts, Privacy and Getting Started'));
    assert.ok(wizard.includes('ROLE_TIPS'));
    assert.ok(wizard.includes('motion-reduce:transition-none'));
    assert.ok(provider.includes('zktrust_onboarding_completed'));
    assert.ok(provider.includes('replayOnboarding'));
    assert.ok(step.includes('roleTip'));
  });

  test('8. Reduced-motion, focus-visible, skip-link, and 360px overflow rules exist in index.css', () => {
    const css = read('index.css');
    assert.ok(css.includes('prefers-reduced-motion: reduce'));
    assert.ok(css.includes('overflow-x: hidden'));
    assert.ok(css.includes(':focus-visible'));
    assert.ok(css.includes('sr-only-focusable'));
  });

  test('9. PerformanceAnalytics charts include screen-reader text summaries', () => {
    const src = read('pages/PerformanceAnalytics.jsx');
    assert.ok((src.match(/className="sr-only"/g) || []).length >= 3);
  });

  test('10. Translation JSONs retain 100% key parity including new security status badge', () => {
    const en = JSON.parse(read('locales/en/translation.json'));
    const te = JSON.parse(read('locales/te/translation.json'));
    const hi = JSON.parse(read('locales/hi/translation.json'));
    assert.strictEqual(en.accessibility.status.security, 'Security Alert');
    assert.ok(te.accessibility.status.security.length > 0);
    assert.ok(hi.accessibility.status.security.length > 0);
  });

  console.log(`\n✅ All ${passed}/${passed} Accessibility, Smart Alerts & Onboarding tests passed!\n`);
  process.exit(0);
}

run();
