import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Shield,
  Users,
  Wallet,
  ShieldCheck,
  Bell,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useOnboarding } from './OnboardingProvider';
import OnboardingStep from './OnboardingStep';
import LanguageSwitcher from '../LanguageSwitcher';

const ROLE_TIPS = {
  ISSUER: 'As an Issuer, open /issuer/dashboard to mint, revoke, and rotate Ed25519 signing keys.',
  HOLDER: 'As a Holder, open /holder/wallet to manage your credentials and control sharing consent.',
  VERIFIER: 'As a Verifier, open /verifier/dashboard to create nonce-bound challenges and inspect proofs.',
  ADMIN: 'As an Admin, open /admin/dashboard and /admin/performance to monitor health, users, and security.',
};

const STEPS = [
  {
    key: 'step1',
    icon: Shield,
    color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    title: 'Welcome to ZK-Trust',
    description:
      'A secure digital identity platform that allows users to manage and verify credentials using privacy-preserving technology.',
    bullets: [],
  },
  {
    key: 'step2',
    icon: Users,
    color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30',
    title: 'Create or Access Your Account',
    description: 'Register or log in to access your assigned portal based on your verified backend role.',
    bullets: [
      'Issuer — Mint, manage, and revoke trusted credentials.',
      'Holder — Store credentials locally and approve sharing.',
      'Verifier — Request challenges and verify proofs.',
      'Admin — Monitor users, roles, health, and security logs.',
    ],
  },
  {
    key: 'step3',
    icon: Wallet,
    color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    title: 'Manage Digital Credentials',
    description: 'Keep full control over your digital credentials and sharing permissions.',
    bullets: [
      'Issuers create signed Age, Student, KYC, and Human credentials.',
      'Holders store and manage multiple credentials inside their local wallet.',
      'Users explicitly control what is shared before any proof is generated.',
    ],
  },
  {
    key: 'step4',
    icon: ShieldCheck,
    color: 'text-blue-400 bg-blue-500/10 border-blue-500/30',
    title: 'Verify with Zero-Knowledge Proofs',
    description: 'Prove eligibility mathematically without exposing private personal information.',
    bullets: [
      'Verifiers request required claims with single-use challenge nonces.',
      'Holders review and approve permitted disclosure.',
      'The backend verifies Groth16 proofs while private data stays protected.',
    ],
  },
  {
    key: 'step5',
    icon: Bell,
    color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    title: 'Alerts, Privacy and Getting Started',
    description: 'Customize your accessibility preferences anytime inside Settings.',
    bullets: [
      'Clear visual alerts (Success, Error, Warning, Info, Security) with icons.',
      'Optional audio buzzer and voice alerts (disabled by default until you enable them).',
      'Replay this 5-step guide anytime from Settings or the footer.',
    ],
  },
];

/**
 * OnboardingWizard
 * Strictly 5-step, accessible, reduced-motion-friendly, mobile-responsive onboarding wizard.
 */
export default function OnboardingWizard() {
  const { onboardingOpen, completeOnboarding, skipOnboarding } = useOnboarding();
  const { t, i18n } = useTranslation();
  const auth = (() => {
    try {
      return useAuth();
    } catch {
      return null;
    }
  })();
  const userRole = auth?.user?.role || null;
  const currentLang = (i18n.language || 'en').split('-')[0];

  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (onboardingOpen) setStepIndex(0);
  }, [onboardingOpen]);

  if (!onboardingOpen) return null;

  const totalSteps = STEPS.length;
  const current = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === totalSteps - 1;

  // Use translated title/desc when Telugu or Hindi is active; use exact requested English copy otherwise
  const title = currentLang === 'en' ? current.title : t(`onboarding.steps.${current.key}.title`, current.title);
  const description =
    currentLang === 'en'
      ? current.description
      : t(`onboarding.steps.${current.key}.description`, current.description);
  const bullets = currentLang === 'en' ? current.bullets : [];
  const roleTip = stepIndex === 1 || stepIndex === 4 ? ROLE_TIPS[userRole] || null : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-wizard-title"
    >
      <div className="w-full max-w-lg rounded-2xl bg-[#0c1322] border border-cyan-500/40 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-4 border-b border-slate-800 bg-slate-900/60">
          <div className="min-w-0">
            <h2 id="onboarding-wizard-title" className="text-sm sm:text-base font-bold text-white truncate">
              {t('onboarding.title', 'Getting Started with ZK-Trust')}
            </h2>
            <p className="text-[11px] text-cyan-400 font-medium">
              {t('onboarding.stepCounter', { current: stepIndex + 1, total: totalSteps })}
            </p>
          </div>
          <button
            type="button"
            onClick={skipOnboarding}
            aria-label={t('common.close', 'Close')}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Step Body */}
        <div className="p-4 sm:p-6 space-y-5 overflow-y-auto">
          <div className="flex justify-center">
            <LanguageSwitcher compact />
          </div>

          <OnboardingStep
            icon={current.icon}
            iconColorClass={current.color}
            title={title}
            description={description}
            bullets={bullets}
            roleTip={roleTip}
          />

          {/* Progress Bar + Dots */}
          <div className="space-y-2.5 pt-1">
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all motion-reduce:transition-none"
                style={{ width: `${((stepIndex + 1) / totalSteps) * 100}%` }}
              />
            </div>

            <div className="flex items-center justify-center gap-2" role="tablist" aria-label="Onboarding steps">
              {STEPS.map((s, idx) => (
                <button
                  key={s.key}
                  type="button"
                  role="tab"
                  aria-selected={idx === stepIndex}
                  aria-label={`Step ${idx + 1} of ${totalSteps}`}
                  onClick={() => setStepIndex(idx)}
                  className={`h-2.5 rounded-full transition-all motion-reduce:transition-none focus:outline-none focus:ring-2 focus:ring-cyan-400 ${
                    idx === stepIndex ? 'w-7 bg-cyan-400' : 'w-2.5 bg-slate-600 hover:bg-slate-500'
                  }`}
                />
              ))}
            </div>
          </div>

          <p className="text-[11px] text-center text-slate-400">
            {t('onboarding.dontShowAgain', 'You can replay this tutorial anytime from Settings or the footer.')}
          </p>
        </div>

        {/* Footer Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-t border-slate-800 bg-slate-900/50">
          <button
            type="button"
            onClick={skipOnboarding}
            className="min-h-[40px] px-3 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400"
          >
            {t('common.skip', 'Skip')}
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="cyber-btn-secondary min-h-[40px] px-3 py-2 text-xs"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                <span>{t('common.previous', 'Previous')}</span>
              </button>
            )}

            {isLast ? (
              <button
                type="button"
                onClick={completeOnboarding}
                className="cyber-btn-primary min-h-[40px] px-4 py-2 text-xs"
              >
                <span>{t('common.finish', 'Finish')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(totalSteps - 1, i + 1))}
                className="cyber-btn-primary min-h-[40px] px-4 py-2 text-xs"
              >
                <span>{t('common.next', 'Next')}</span>
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
