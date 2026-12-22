import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Shield,
  Lock,
  EyeOff,
  CheckCircle,
  FileCheck2,
  RefreshCcw,
  ArrowRight,
  Cpu,
  Fingerprint,
} from 'lucide-react';

export default function LandingPage() {
  const { t } = useTranslation();

  return (
    <div className="space-y-16 sm:space-y-20 pb-20">
      {/* Hero Section */}
      <section className="relative pt-10 sm:pt-12 pb-12 sm:pb-16 text-center max-w-4xl mx-auto px-4">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 mb-6 shadow-sm shadow-cyan-500/20">
          <Fingerprint className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('app.tagline')}</span>
        </div>

        <h1 className="text-3xl sm:text-5xl md:text-6xl font-extrabold tracking-tight text-white mb-6 leading-tight break-words">
          {t('landing.heroTitleStart')}{' '}
          <span className="bg-gradient-to-r from-cyan-400 via-teal-300 to-emerald-400 bg-clip-text text-transparent">
            {t('landing.heroTitleHighlight')}
          </span>
        </h1>

        <p className="text-sm sm:text-xl text-slate-400 max-w-2xl mx-auto mb-10 leading-relaxed break-words">
          {t('landing.heroDesc')}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4">
          <Link to="/wallet" className="cyber-btn-primary px-5 sm:px-6 py-3 text-sm sm:text-base w-full sm:w-auto">
            <span>{t('landing.ctaWallet')}</span>
            <ArrowRight className="w-5 h-5 shrink-0" aria-hidden="true" />
          </Link>
          <Link to="/issuer" className="cyber-btn-secondary px-5 sm:px-6 py-3 text-sm sm:text-base w-full sm:w-auto">
            <span>{t('landing.ctaIssuer')}</span>
          </Link>
          <Link to="/verifier" className="cyber-btn-secondary px-5 sm:px-6 py-3 text-sm sm:text-base border-cyan-500/30 text-cyan-300 w-full sm:w-auto">
            <span>{t('landing.ctaVerifier')}</span>
          </Link>
        </div>
      </section>

      {/* The Problem vs Our Solution */}
      <section className="max-w-6xl mx-auto px-4">
        <div className="text-center mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3 break-words">
            {t('landing.problemTitle')}
          </h2>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            {t('landing.problemSubtitle')}
          </p>
        </div>

        <div className="grid md:grid-cols-2 gap-6 sm:gap-8">
          {/* Legacy Broken Approach */}
          <div className="cyber-card p-5 sm:p-6 border-rose-500/30 bg-rose-950/10">
            <div className="flex items-center gap-3 mb-4 text-rose-400 font-bold text-base sm:text-lg">
              <div className="p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 shrink-0">
                <EyeOff className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="break-words">{t('landing.legacyTitle')}</span>
            </div>
            <ul className="space-y-3 text-sm text-slate-300">
              <li className="flex items-start gap-2">
                <span className="text-rose-400 font-bold" aria-hidden="true">✕</span>
                <span>{t('landing.legacyPoint1')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-rose-400 font-bold" aria-hidden="true">✕</span>
                <span>{t('landing.legacyPoint2')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-rose-400 font-bold" aria-hidden="true">✕</span>
                <span>{t('landing.legacyPoint3')}</span>
              </li>
            </ul>
          </div>

          {/* ZK-Trust Solution */}
          <div className="cyber-card p-5 sm:p-6 border-emerald-500/30 bg-emerald-950/10">
            <div className="flex items-center gap-3 mb-4 text-emerald-400 font-bold text-base sm:text-lg">
              <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 shrink-0">
                <Shield className="w-5 h-5" aria-hidden="true" />
              </div>
              <span className="break-words">{t('landing.solutionTitle')}</span>
            </div>
            <ul className="space-y-3 text-sm text-slate-300">
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold" aria-hidden="true">✓</span>
                <span>{t('landing.solutionPoint1')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold" aria-hidden="true">✓</span>
                <span>{t('landing.solutionPoint2')}</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-400 font-bold" aria-hidden="true">✓</span>
                <span>{t('landing.solutionPoint3')}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* Protocol Architecture Workflow */}
      <section className="max-w-6xl mx-auto px-4">
        <div className="text-center mb-12">
          <h2 className="text-2xl sm:text-3xl font-bold text-white mb-3 break-words">
            {t('landing.howTitle')}
          </h2>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            {t('landing.howSubtitle')}
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 sm:gap-6">
          <div className="cyber-card p-5 relative overflow-hidden">
            <div className="text-3xl font-black text-slate-700/50 absolute top-3 right-4" aria-hidden="true">01</div>
            <div className="p-2.5 w-fit rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 mb-4">
              <Cpu className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white mb-2 break-words">{t('landing.step1Title')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed break-words">{t('landing.step1Desc')}</p>
          </div>

          <div className="cyber-card p-5 relative overflow-hidden">
            <div className="text-3xl font-black text-slate-700/50 absolute top-3 right-4" aria-hidden="true">02</div>
            <div className="p-2.5 w-fit rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-400 mb-4">
              <RefreshCcw className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white mb-2 break-words">{t('landing.step2Title')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed break-words">{t('landing.step2Desc')}</p>
          </div>

          <div className="cyber-card p-5 relative overflow-hidden">
            <div className="text-3xl font-black text-slate-700/50 absolute top-3 right-4" aria-hidden="true">03</div>
            <div className="p-2.5 w-fit rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 mb-4">
              <Lock className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white mb-2 break-words">{t('landing.step3Title')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed break-words">{t('landing.step3Desc')}</p>
          </div>

          <div className="cyber-card p-5 relative overflow-hidden">
            <div className="text-3xl font-black text-slate-700/50 absolute top-3 right-4" aria-hidden="true">04</div>
            <div className="p-2.5 w-fit rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-400 mb-4">
              <FileCheck2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-base font-bold text-white mb-2 break-words">{t('landing.step4Title')}</h3>
            <p className="text-xs text-slate-400 leading-relaxed break-words">{t('landing.step4Desc')}</p>
          </div>
        </div>
      </section>

      {/* Core Technical Highlights */}
      <section className="max-w-6xl mx-auto px-4">
        <div className="cyber-card p-5 sm:p-8 bg-gradient-to-br from-[#0c1322] to-[#141e34] border-cyan-500/40">
          <div className="grid lg:grid-cols-3 gap-6 sm:gap-8 items-center">
            <div className="lg:col-span-2 space-y-4">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-cyan-400 uppercase tracking-wider">
                <CheckCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('landing.uspTitle')}</span>
              </div>
              <h3 className="text-xl sm:text-2xl font-bold text-white break-words">
                {t('landing.uspSubtitle')}
              </h3>
              <div className="grid sm:grid-cols-2 gap-4 pt-2">
                <div className="flex items-start gap-2 text-xs text-slate-200">
                  <div className="w-2 h-2 rounded-full bg-cyan-400 mt-1 shrink-0" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-white">{t('landing.usp1Title')}: </span>
                    <span className="text-slate-300">{t('landing.usp1Desc')}</span>
                  </div>
                </div>
                <div className="flex items-start gap-2 text-xs text-slate-200">
                  <div className="w-2 h-2 rounded-full bg-emerald-400 mt-1 shrink-0" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-white">{t('landing.usp2Title')}: </span>
                    <span className="text-slate-300">{t('landing.usp2Desc')}</span>
                  </div>
                </div>
                <div className="flex items-start gap-2 text-xs text-slate-200">
                  <div className="w-2 h-2 rounded-full bg-blue-400 mt-1 shrink-0" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-white">{t('landing.usp3Title')}: </span>
                    <span className="text-slate-300">{t('landing.usp3Desc')}</span>
                  </div>
                </div>
                <div className="flex items-start gap-2 text-xs text-slate-200">
                  <div className="w-2 h-2 rounded-full bg-amber-400 mt-1 shrink-0" aria-hidden="true" />
                  <div>
                    <span className="font-semibold text-white">{t('landing.usp4Title')}: </span>
                    <span className="text-slate-300">{t('landing.usp4Desc')}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 justify-center">
              <Link to="/wallet" className="cyber-btn-primary w-full text-center">
                {t('landing.ctaWallet')}
              </Link>
              <Link to="/audit" className="cyber-btn-secondary w-full text-center">
                {t('dashboard.viewAllLogs')}
              </Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
