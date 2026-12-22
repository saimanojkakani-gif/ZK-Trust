import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Shield,
  LayoutDashboard,
  Wallet,
  Landmark,
  CheckCircle2,
  History,
  GraduationCap,
  FileCheck2,
  QrCode,
  ShieldAlert,
  Link2,
  Settings as SettingsIcon,
  ChevronDown,
  Menu,
  X,
  Zap,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  RotateCcw,
  LogIn,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useAuth } from '../context/AuthContext';
import { useAccessibility } from '../context/AccessibilityContext';
import { apiService } from '../services/api';
import LanguageSwitcher from './LanguageSwitcher';

export default function Navbar() {
  const { credentials } = useWallet();
  const { isAuthenticated, user, getDashboardPath } = useAuth();
  const { voiceEnabled, soundEnabled, toggleVoice, toggleSound, replayOnboarding } = useAccessibility();
  const { t } = useTranslation();
  const location = useLocation();
  const [backendOnline, setBackendOnline] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [proofsDropdownOpen, setProofsDropdownOpen] = useState(false);
  const [authorityDropdownOpen, setAuthorityDropdownOpen] = useState(false);

  useEffect(() => {
    const checkApi = async () => {
      try {
        await apiService.checkHealth();
        setBackendOnline(true);
      } catch {
        setBackendOnline(false);
      }
    };
    checkApi();
    const interval = setInterval(checkApi, 10000);
    return () => clearInterval(interval);
  }, []);

  const closeDropdowns = () => {
    setProofsDropdownOpen(false);
    setAuthorityDropdownOpen(false);
    setMobileMenuOpen(false);
  };

  const isActive = (path) => location.pathname === path;

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-800/80 bg-[#070b14]/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 h-16">
          {/* Logo & Brand */}
          <Link to="/" onClick={closeDropdowns} className="flex items-center gap-2 sm:gap-3 group shrink-0 min-w-0">
            <div className="relative p-1.5 sm:p-2 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/30 group-hover:border-cyan-400 transition-colors shrink-0">
              <Shield className="w-5 h-5 sm:w-6 sm:h-6 text-cyan-400" aria-hidden="true" />
              <div className="absolute inset-0 bg-cyan-400/20 blur-md rounded-xl opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sm sm:text-lg tracking-tight bg-gradient-to-r from-white via-slate-100 to-cyan-300 bg-clip-text text-transparent whitespace-nowrap">
                  {t('app.name')}
                </span>
                <span className="hidden xl:inline-block px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider bg-cyan-500/10 text-cyan-400 border border-cyan-500/30 rounded-full whitespace-nowrap">
                  {t('app.badge')}
                </span>
              </div>
              <p className="text-[10px] text-slate-400 hidden xl:block truncate max-w-[180px]">
                {t('app.tagline')}
              </p>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav aria-label="Main navigation" className="hidden lg:flex items-center gap-1 min-w-0">
            <Link
              to="/dashboard"
              onClick={closeDropdowns}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                isActive('/dashboard')
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <span>{t('nav.dashboard')}</span>
            </Link>

            <Link
              to="/wallet"
              onClick={closeDropdowns}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                isActive('/wallet')
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Wallet className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
              <span>{t('nav.wallet')}</span>
              {credentials.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-cyan-500/20 text-cyan-300">
                  {credentials.length}
                </span>
              )}
            </Link>

            {/* Proofs Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={proofsDropdownOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setProofsDropdownOpen(!proofsDropdownOpen);
                  setAuthorityDropdownOpen(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 whitespace-nowrap ${
                  ['/student', '/age-verification', '/kyc', '/qr'].includes(location.pathname)
                    ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Zap className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                <span>{t('nav.zkProofs')}</span>
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              {proofsDropdownOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-60 bg-slate-900 rounded-xl border border-slate-800 p-2 shadow-2xl space-y-1 z-50"
                >
                  <Link
                    role="menuitem"
                    to="/student"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.studentVerification')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.studentSub')}</div>
                    </div>
                  </Link>
                  <Link
                    role="menuitem"
                    to="/age-verification"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <Zap className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.ageProof')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.ageSub')}</div>
                    </div>
                  </Link>
                  <Link
                    role="menuitem"
                    to="/kyc"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <FileCheck2 className="w-4 h-4 text-purple-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.privacyKyc')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.kycSub')}</div>
                    </div>
                  </Link>
                  <Link
                    role="menuitem"
                    to="/qr"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <QrCode className="w-4 h-4 text-blue-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.qrVerification')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.qrSub')}</div>
                    </div>
                  </Link>
                </div>
              )}
            </div>

            {/* Authority Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-expanded={authorityDropdownOpen}
                aria-haspopup="menu"
                onClick={() => {
                  setAuthorityDropdownOpen(!authorityDropdownOpen);
                  setProofsDropdownOpen(false);
                }}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1 whitespace-nowrap ${
                  ['/issuer', '/verifier', '/credentials'].includes(location.pathname)
                    ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <Landmark className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
                <span>{t('nav.authorities')}</span>
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
              </button>

              {authorityDropdownOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-60 bg-slate-900 rounded-xl border border-slate-800 p-2 shadow-2xl space-y-1 z-50"
                >
                  <Link
                    role="menuitem"
                    to="/issuer"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <Landmark className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.issuerPortal')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.issuerSub')}</div>
                    </div>
                  </Link>
                  <Link
                    role="menuitem"
                    to="/verifier"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.verifierPortal')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.verifierSub')}</div>
                    </div>
                  </Link>
                  <Link
                    role="menuitem"
                    to="/credentials"
                    onClick={closeDropdowns}
                    className="flex items-center gap-2.5 p-2 rounded-lg text-xs text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
                  >
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="font-semibold break-words">{t('nav.revocationHub')}</div>
                      <div className="text-[10px] text-slate-400">{t('nav.revocationSub')}</div>
                    </div>
                  </Link>
                </div>
              )}
            </div>

            <Link
              to="/blockchain"
              onClick={closeDropdowns}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                isActive('/blockchain')
                  ? 'bg-indigo-500/15 text-indigo-300 border border-indigo-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <Link2 className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
              <span>{t('nav.blockchain')}</span>
            </Link>

            <Link
              to="/audit"
              onClick={closeDropdowns}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                isActive('/audit')
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <History className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <span>{t('nav.auditTrail')}</span>
            </Link>

            <Link
              to="/settings"
              onClick={closeDropdowns}
              aria-label={t('nav.settings')}
              title={t('nav.settings')}
              className={`p-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                isActive('/settings')
                  ? 'bg-slate-800 text-cyan-300 border border-slate-700'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
              }`}
            >
              <SettingsIcon className="w-4 h-4" aria-hidden="true" />
            </Link>
          </nav>

          {/* Right Controls: Language Switcher, Voice/Sound Toggles, Status & Mobile Menu */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:block">
              <LanguageSwitcher compact />
            </div>

            <button
              type="button"
              onClick={toggleVoice}
              aria-pressed={voiceEnabled}
              aria-label={t('accessibility.toggleVoice')}
              title={voiceEnabled ? t('accessibility.voiceOn') : t('accessibility.voiceOff')}
              className={`p-1.5 rounded-lg border transition-colors ${
                voiceEnabled
                  ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
              }`}
            >
              {voiceEnabled ? <Mic className="w-3.5 h-3.5" aria-hidden="true" /> : <MicOff className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={toggleSound}
              aria-pressed={soundEnabled}
              aria-label={t('accessibility.toggleSound')}
              title={soundEnabled ? t('accessibility.soundOn') : t('accessibility.soundOff')}
              className={`p-1.5 rounded-lg border transition-colors ${
                soundEnabled
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-white'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" aria-hidden="true" /> : <VolumeX className="w-3.5 h-3.5" aria-hidden="true" />}
            </button>

            <Link
              to={isAuthenticated ? getDashboardPath() : '/login'}
              onClick={closeDropdowns}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-300 border border-cyan-500/30 whitespace-nowrap transition-colors"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{isAuthenticated ? `${user?.role} Portal` : 'Sign In'}</span>
            </Link>

            <div
              role="status"
              aria-live="polite"
              className={`hidden 2xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors whitespace-nowrap ${
                backendOnline
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${backendOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}
                aria-hidden="true"
              />
              <span>{backendOnline ? t('app.apiOnline') : t('app.apiOffline')}</span>
            </div>

            {/* Mobile Menu Button */}
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              aria-label={mobileMenuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="lg:hidden p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-white focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer Menu (360px friendly) */}
      {mobileMenuOpen && (
        <div
          id="mobile-nav-drawer"
          className="lg:hidden border-t border-slate-800 bg-[#070b14] px-3 sm:px-4 py-4 space-y-2 text-xs font-semibold max-h-[82vh] overflow-y-auto"
        >
          <div className="pb-3 mb-2 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <LanguageSwitcher />
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                backendOnline
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-rose-400'}`}
                aria-hidden="true"
              />
              <span>{backendOnline ? t('app.apiOnline') : t('app.apiOffline')}</span>
            </div>
          </div>

          <Link to="/dashboard" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800">
            {t('nav.mobileDashboard')}
          </Link>
          <Link to="/wallet" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800">
            {t('nav.mobileWallet')} ({credentials.length})
          </Link>
          <Link to="/student" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-emerald-400">
            {t('nav.studentVerification')}
          </Link>
          <Link to="/age-verification" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-cyan-400">
            {t('nav.ageProof')}
          </Link>
          <Link to="/kyc" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-purple-400">
            {t('nav.privacyKyc')}
          </Link>
          <Link to="/qr" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-blue-400">
            {t('nav.qrVerification')}
          </Link>
          <Link to="/issuer" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-indigo-400">
            {t('nav.issuerPortal')}
          </Link>
          <Link to="/verifier" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800">
            {t('nav.verifierPortal')}
          </Link>
          <Link to="/credentials" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-rose-400">
            {t('nav.revocationHub')}
          </Link>
          <Link to="/blockchain" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800 text-indigo-300">
            {t('nav.mobileBlockchain')}
          </Link>
          <Link to="/audit" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800">
            {t('nav.mobileAudit')}
          </Link>
          <Link to="/settings" onClick={closeDropdowns} className="block p-2.5 rounded-lg hover:bg-slate-800">
            {t('nav.settings')}
          </Link>
          <Link
            to={isAuthenticated ? getDashboardPath() : '/login'}
            onClick={closeDropdowns}
            className="block p-2.5 rounded-lg bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-center"
          >
            {isAuthenticated ? `Open ${user?.role} Portal` : 'Sign In / Role Portals'}
          </Link>
          <button
            type="button"
            onClick={() => {
              closeDropdowns();
              replayOnboarding();
            }}
            className="w-full flex items-center gap-2 p-2.5 rounded-lg text-cyan-400 hover:bg-slate-800 text-left"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('app.replayTutorial')}</span>
          </button>
        </div>
      )}
    </header>
  );
}
