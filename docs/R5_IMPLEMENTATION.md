# ZK-Trust — R5 Implementation: Telugu & Hindi Support and Accessible Web Application

HackWithAditya 2026 — Phase 2 (Requirement **R5**)

This document describes the minimal, backward-compatible R5 internationalization and accessibility enhancement added to **ZK-Trust** without altering R1 (Credential Issuance & Wallet), R2 (Circom/Groth16 ZK Proofs), R3 (Verifier Integration & Replay Prevention), or R4 (RBAC & Credential Protection), and without redesigning the existing visual theme.

---

## 1. Multilingual Architecture (`i18next` + `react-i18next`)

- **Libraries added to `frontend/`:** `i18next`, `react-i18next`.
- **Configuration:** `frontend/src/i18n.js`
  - Loads three complete JSON bundles:
    - `frontend/src/locales/en/translation.json` — English (`en`)
    - `frontend/src/locales/te/translation.json` — Telugu (`te`)
    - `frontend/src/locales/hi/translation.json` — Hindi (`hi`)
  - **305 translation keys per language** with 100% key parity verified automatically.
  - Persists user choice in `localStorage` under `zktrust_language`.
  - Dynamically updates `<html lang="en|te|hi">` on every language switch without reloading the app.
- **Unicode Fonts:**
  - `frontend/index.html` loads `Noto Sans Telugu` and `Noto Sans Devanagari`.
  - `frontend/src/index.css` sets `'Inter', 'Noto Sans Telugu', 'Noto Sans Devanagari', system-ui, -apple-system, sans-serif` so Telugu and Hindi scripts render cleanly online and gracefully fall back offline.

---

## 2. Language Switcher Implementation

- Component: `frontend/src/components/LanguageSwitcher.jsx`
- Displays: **`English | తెలుగు | हिन्दी`**
- Integrated into:
  - Desktop header (`Navbar.jsx`)
  - Mobile drawer menu (`Navbar.jsx`, 360px friendly)
  - First-time onboarding dialog (`OnboardingModal.jsx`)
  - System Settings (`Settings.jsx`)
- Features: instant switching without reload, preserves current route, persists in `localStorage`, sets `aria-pressed` and `aria-label`, keyboard-accessible focus rings, triggers an accessible localized notification.

---

## 3. Translation Coverage

Natural, domain-accurate English, Telugu, and Hindi translations cover:

- Navigation bar, dropdown menus, mobile drawer, API status badge, footer, and skip-to-content link.
- Home / Landing page (`LandingPage.jsx`)
- User Dashboard (`UserDashboard.jsx`)
- Digital Identity Wallet (`WalletPage.jsx`)
- Issuer Portal (`IssuerPortal.jsx`)
- Verifier Portal (`VerifierPortal.jsx`)
- QR Verification Hub (`QrVerification.jsx`)
- Student Verification (`StudentVerification.jsx`)
- Dynamic Age Verification (`AgeVerification.jsx`)
- Privacy-Preserving KYC & Proof of Human (`KycVerification.jsx`)
- Credential Management & Revocation Hub (`CredentialManagement.jsx`)
- Privacy-Preserving Audit Logs (`AuditLogPage.jsx`)
- Blockchain Issuer Registry (`BlockchainRegistry.jsx`)
- System Settings including R4 RBAC Login/Admin Audit Logs & R5 Accessibility controls (`Settings.jsx`)
- Zero-Knowledge Consent Modal (`ConsentModal.jsx`)
- Accessible Alerts, voice messages, and 5-step Onboarding Tutorial (`OnboardingModal.jsx`).

*Note:* Secondary form labels and dynamic backend error payloads remain in their source text for backward compatibility with existing R1–R4 flows and tests, while primary headings, navigation, controls, status badges, consent actions, onboarding, and accessibility notifications are localized across all three languages.

---

## 4. Accessible Visual Alerts, Voice Output & Audio Cues

- Context: `frontend/src/context/AccessibilityContext.jsx`
- UI Banner: `frontend/src/components/AccessibleAlertBanner.jsx`

### A. Visual Alerts (Non-Color-Only)
| State | Color | Icon | ARIA Role / Live | Text Badge |
| --- | --- | --- | --- | --- |
| `success` | Green | `CheckCircle2` | `status` / `polite` | Success / విజయం / सफल |
| `error` | Red | `XCircle` | `alert` / `assertive` | Error / లోపం / त्रुटि |
| `warning` | Amber/Orange | `AlertTriangle` | `alert` / `assertive` | Warning / హెచ్చరిక / चेतावनी |
| `info` | Blue | `Info` | `status` / `polite` | Information / సమాచారం / सूचना |

Alerts remain visible regardless of whether audio or voice is muted.

### B. Voice Output (Web Speech API)
- Uses `window.speechSynthesis` and `SpeechSynthesisUtterance`.
- Voice locales mapped per language:
  - English → `en-IN` (`"Credential verification successful."`)
  - Telugu → `te-IN` (`"ధృవీకరణ విజయవంతమైంది."`)
  - Hindi → `hi-IN` (`"सत्यापन सफल हुआ।"`)
- Automatically selects an exact or base-language browser voice when installed; fails gracefully if unavailable.
- Toggleable in both `Navbar.jsx` and `Settings.jsx` (persisted in `localStorage` under `zktrust_voice_enabled`).

### C. Short Audio Alert Cues (Web Audio API)
- Synthesizes brief, non-continuous tones with zero external audio asset dependencies:
  - `success`: pleasant rising two-note chime
  - `error`: short double low buzzer
  - `replay`: distinct triple warning pulse
  - `warning`: two short amber beeps
  - `info`: gentle single ping
- Mute/Unmute toggle available in both `Navbar.jsx` and `Settings.jsx` (persisted under `zktrust_sound_enabled`).

---

## 5. Mobile Responsiveness (360px+)

- `html, body` enforce `max-width: 100%; overflow-x: hidden;` and `overflow-wrap: break-word;`.
- Responsive padding (`px-3 sm:px-6 lg:px-8`), fluid typography (`text-2xl sm:text-3xl`), wrapping flex toolbars (`flex-wrap`), `min-w-0` + `break-words` for longer Telugu/Hindi strings, and horizontal-scroll wrappers on data tables (`overflow-x-auto`).
- Mobile navigation collapses cleanly into the accessible drawer menu (`lg:hidden`) containing the full `LanguageSwitcher`, API status indicator, all routes, and **Replay Tutorial**.
- Fixed notification stack switches cleanly to full-width inset (`left-4 right-4 sm:left-auto sm:max-w-sm`) at small widths.
- Existing desktop visual theme, colors, and layouts are preserved unchanged.

---

## 6. First-Time User Onboarding (5 Steps)

- Component: `frontend/src/components/OnboardingModal.jsx`
- Auto-displays for first-time users until completed or skipped (`localStorage` key `zktrust_onboarding_completed`).
- Strictly **5 steps** covering only existing project features:
  1. **Welcome to ZK-Trust** — Privacy-preserving digital identity with Groth16 proofs.
  2. **Credential Wallet** — Multi-credential local browser storage (Age, Student, KYC, Human).
  3. **QR Code Sharing** — Standards-compliant QR sessions without exposing DOB, student ID, or secrets.
  4. **Zero-Knowledge Verification** — Challenge nonce, user consent, local proving, replay resistance.
  5. **Get Started** — Language switching, voice/sound toggles, and navigating portals.
- Controls: `Previous`, `Next`, `Skip`, `Finish`, clickable progress indicators (`role="tablist"`), embedded language switcher, and `Escape` key dismissal.
- **Replay Tutorial** buttons are available in **Settings**, the **Footer**, and the **Mobile Menu**.

---

## 7. Automated Testing & Build Results

```powershell
node tests/r5_i18n_accessibility.test.js
cd frontend && npm run build
```

| Suite / Check | Result |
| --- | --- |
| `tests/r5_i18n_accessibility.test.js` | **11 / 11 passed** (305 keys × 3 languages) |
| `frontend: npm run build` (`vite build`) | **Passed** (`9.54s`, 1623 modules) |
| `tests/r4_rbac_security.test.js` (R4) | **14 / 14 passed** |
| `tests/r3_verifier_integration.test.js` (R3) | **15 / 15 passed** |
| `tests/revocation_integration.test.js` (R1) | **8 / 8 passed** |
| `tests/wallet_multi_credential.test.js` (R1) | **8 / 8 passed** |
| `tests/qr_payload_and_session.test.js` (R1) | **11 / 11 passed** |
| `tests/circuit_age_scenarios.test.js` (R2) | **3 / 3 passed** |

*Limitation / Browser Verification Note:* Automated tests run statically and against `pg-mem` inside Node.js without a live browser/Lighthouse binary attached in this environment. Before the live presentation, run a quick visual Lighthouse check and 360px viewport check in Chrome DevTools (`DevTools -> Toggle Device Toolbar -> 360px`) and confirm OS Telugu/Hindi TTS voices are installed for `te-IN` / `hi-IN` speech synthesis.

---

## 8. Hackathon Judge Demonstration Steps

1. Open ZK-Trust in a fresh incognito tab — the **5-step Onboarding Tutorial** opens automatically. Switch languages directly inside the modal (`English | తెలుగు | हिन्दी`) and click through `Next` → `Finish`.
2. In the **Header**, switch between **English**, **తెలుగు**, and **हिन्दी** — navigation, hero, dashboard, cards, and notifications update immediately with no reload.
3. Refresh the page — confirm the chosen language (e.g., Telugu or Hindi) persists from `localStorage`.
4. Open **Settings** (`/settings`) and click **Test Success Alert**, **Test Warning Alert**, and **Test Error Alert** to demonstrate color + icon + text badge + Web Audio cue + Web Speech voice output in `en-IN`, `te-IN`, or `hi-IN`.
5. Toggle **Mute** and **Voice Off** in the header — confirm visual accessible alerts continue displaying normally.
6. Click **Replay Tutorial** in Settings or the Footer to reopen the 5-step onboarding guide.
7. Open Chrome DevTools responsive mode at **360px width** — confirm zero horizontal scrolling, usable mobile menu with language switcher, and clean Telugu/Hindi text wrapping.
