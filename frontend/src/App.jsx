import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Shield,
  RotateCcw,
  LayoutDashboard,
  FilePlus2,
  ShieldAlert,
  Building2,
  GraduationCap,
  KeyRound,
  Link2,
  History,
  Settings as SettingsIcon,
  Wallet,
  Zap,
  FileCheck2,
  QrCode,
  Lock,
  CheckCircle2,
  Users,
  Server,
  Landmark,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import { WalletProvider } from './context/WalletContext';
import { AuthProvider } from './context/AuthContext';
import { AccessibilityProvider, useAccessibility } from './context/AccessibilityContext';
import { RoleProtectedRoute } from './components/ProtectedRoute';
import PortalLayout from './components/PortalLayout';
import Navbar from './components/Navbar';
import AccessibleAlertBanner from './components/AccessibleAlertBanner';
import OnboardingModal from './components/OnboardingModal';

// Existing pages (all preserved and reused)
import LandingPage from './pages/LandingPage';
import UserDashboard from './pages/UserDashboard';
import WalletPage from './pages/WalletPage';
import StudentVerification from './pages/StudentVerification';
import AgeVerification from './pages/AgeVerification';
import KycVerification from './pages/KycVerification';
import QrVerification from './pages/QrVerification';
import IssuerPortal from './pages/IssuerPortal';
import VerifierPortal from './pages/VerifierPortal';
import CredentialManagement from './pages/CredentialManagement';
import AuditLogPage from './pages/AuditLogPage';
import BlockchainRegistry from './pages/BlockchainRegistry';
import Settings from './pages/Settings';

// Role-Based Auth & Portal Modules
import AuthPage from './pages/AuthPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import IssuerDashboardHome from './pages/portals/IssuerDashboardHome';
import HolderDashboardHome from './pages/portals/HolderDashboardHome';
import VerifierDashboardHome from './pages/portals/VerifierDashboardHome';
import PrivacyCentrePage from './pages/portals/PrivacyCentrePage';
import {
  AdminOverviewPage,
  AdminUsersRolesPage,
  AdminIssuersVerifiersPage,
  AdminSecurityLogsPage,
  AdminSystemHealthPage,
} from './pages/portals/AdminPortalPages';
import PerformanceAnalytics from './pages/PerformanceAnalytics';

const ISSUER_NAV = [
  { to: '/issuer/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/issuer/issue', label: 'Issue Credentials', icon: FilePlus2 },
  { to: '/issuer/credentials', label: 'Credential Registry', icon: ShieldAlert },
  { to: '/issuer/revoke', label: 'Revoke Credentials', icon: ShieldAlert },
  { to: '/issuer/organizations', label: 'Organizations', icon: Building2 },
  { to: '/issuer/universities', label: 'University Onboarding', icon: GraduationCap },
  { to: '/issuer/keys', label: 'Key Management', icon: KeyRound },
  { to: '/issuer/blockchain', label: 'Blockchain Registry', icon: Link2 },
  { to: '/issuer/history', label: 'Activity History', icon: History },
  { to: '/issuer/settings', label: 'Profile & Settings', icon: SettingsIcon },
];

const HOLDER_NAV = [
  { to: '/holder/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/holder/wallet', label: 'My Digital Wallet', icon: Wallet },
  { to: '/holder/age', label: 'Age Verification', icon: Zap },
  { to: '/holder/student', label: 'Student Credentials', icon: GraduationCap },
  { to: '/holder/kyc', label: 'KYC & Human', icon: FileCheck2 },
  { to: '/holder/qr', label: 'QR Sharing & Consent', icon: QrCode },
  { to: '/holder/privacy', label: 'Privacy Centre', icon: Lock },
  { to: '/holder/history', label: 'Verification History', icon: History },
  { to: '/holder/settings', label: 'Profile & Settings', icon: SettingsIcon },
];

const VERIFIER_NAV = [
  { to: '/verifier/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/verifier/verify', label: 'Challenges & ZK Verify', icon: CheckCircle2 },
  { to: '/verifier/qr', label: 'QR Verification', icon: QrCode },
  { to: '/verifier/audit', label: 'Privacy Audit Logs', icon: History },
  { to: '/verifier/settings', label: 'Profile & Settings', icon: SettingsIcon },
];

const ADMIN_NAV = [
  { to: '/admin/dashboard', label: 'Admin Dashboard', icon: ShieldCheck },
  { to: '/admin/performance', label: 'Performance & Security Analytics', icon: Activity },
  { to: '/admin/users', label: 'Users & Roles', icon: Users },
  { to: '/admin/issuers-verifiers', label: 'Issuers & Verifiers', icon: Landmark },
  { to: '/admin/credentials', label: 'Credential Monitoring', icon: ShieldAlert },
  { to: '/admin/verifications', label: 'Verification Logs', icon: CheckCircle2 },
  { to: '/admin/security-logs', label: 'Security Audit Logs', icon: History },
  { to: '/admin/blockchain', label: 'Blockchain Monitor', icon: Link2 },
  { to: '/admin/system-health', label: 'System Health', icon: Server },
  { to: '/admin/settings', label: 'Admin Settings', icon: SettingsIcon },
];

const ADMIN_CROSS_LINKS = [
  { to: '/issuer/dashboard', label: 'Issuer Portal', icon: Landmark },
  { to: '/verifier/dashboard', label: 'Verifier Portal', icon: CheckCircle2 },
  { to: '/holder/dashboard', label: 'Holder Portal (No Secrets)', icon: Wallet },
];

function PublicSiteLayout() {
  const { t } = useTranslation();
  const { replayOnboarding } = useAccessibility();

  return (
    <div className="flex flex-col min-h-screen bg-[#070b14] text-slate-100 font-sans overflow-x-hidden">
      <a
        href="#main-content"
        className="sr-only-focusable fixed top-2 left-2 z-50 px-4 py-2 rounded-lg bg-cyan-500 text-black font-semibold text-xs"
      >
        {t('app.skipToMain')}
      </a>

      <Navbar />

      <main id="main-content" className="flex-1 min-w-0">
        <Outlet />
      </main>

      <footer className="border-t border-slate-800/80 bg-[#070b14]/90 py-6 text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col items-center justify-center text-center gap-3">
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Shield className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span className="font-semibold text-slate-300">{t('app.footerPlatform')}</span>
            <span aria-hidden="true">•</span>
            <span>{t('app.footerSubtitle')}</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 text-slate-400">
            <button
              type="button"
              onClick={replayOnboarding}
              className="inline-flex items-center gap-1.5 text-cyan-400 hover:text-cyan-300 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 rounded px-2 py-1"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('app.replayTutorial')}</span>
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

function AppShell() {
  return (
    <Router>
      <Routes>
        {/* Role-Based Protected Portals */}
        <Route
          path="/issuer"
          element={
            <RoleProtectedRoute allowedRoles={['ISSUER', 'ADMIN']}>
              <PortalLayout
                portalTitle="Issuer Authority Portal"
                portalBadge="ISSUER / ADMIN"
                accentClass="text-indigo-300 bg-indigo-500/15 border-indigo-500/30"
                activeNavClass="bg-indigo-500/15 text-indigo-300 border-indigo-500/30"
                navItems={ISSUER_NAV}
              />
            </RoleProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/issuer/dashboard" replace />} />
          <Route path="dashboard" element={<IssuerDashboardHome mode="dashboard" />} />
          <Route path="issue" element={<IssuerPortal />} />
          <Route path="credentials" element={<CredentialManagement />} />
          <Route path="revoke" element={<CredentialManagement />} />
          <Route path="organizations" element={<IssuerDashboardHome mode="organizations" />} />
          <Route path="universities" element={<StudentVerification />} />
          <Route path="keys" element={<IssuerDashboardHome mode="keys" />} />
          <Route path="blockchain" element={<BlockchainRegistry />} />
          <Route path="history" element={<IssuerDashboardHome mode="history" />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        <Route
          path="/holder"
          element={
            <RoleProtectedRoute allowedRoles={['HOLDER', 'ADMIN']}>
              <PortalLayout
                portalTitle="Holder Identity Portal"
                portalBadge="HOLDER WALLET"
                accentClass="text-cyan-300 bg-cyan-500/15 border-cyan-500/30"
                activeNavClass="bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                navItems={HOLDER_NAV}
              />
            </RoleProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/holder/dashboard" replace />} />
          <Route path="dashboard" element={<HolderDashboardHome />} />
          <Route path="wallet" element={<WalletPage />} />
          <Route path="age" element={<AgeVerification />} />
          <Route path="student" element={<StudentVerification />} />
          <Route path="kyc" element={<KycVerification />} />
          <Route path="qr" element={<QrVerification />} />
          <Route path="privacy" element={<PrivacyCentrePage />} />
          <Route path="history" element={<AuditLogPage />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        <Route
          path="/verifier"
          element={
            <RoleProtectedRoute allowedRoles={['VERIFIER', 'ADMIN']}>
              <PortalLayout
                portalTitle="Verifier Portal"
                portalBadge="RELYING PARTY"
                accentClass="text-emerald-300 bg-emerald-500/15 border-emerald-500/30"
                activeNavClass="bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                navItems={VERIFIER_NAV}
              />
            </RoleProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/verifier/dashboard" replace />} />
          <Route path="dashboard" element={<VerifierDashboardHome />} />
          <Route path="verify" element={<VerifierPortal />} />
          <Route path="qr" element={<QrVerification />} />
          <Route path="audit" element={<AuditLogPage />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        <Route
          path="/admin"
          element={
            <RoleProtectedRoute allowedRoles={['ADMIN']}>
              <PortalLayout
                portalTitle="Super Admin Portal"
                portalBadge="SUPER ADMIN"
                accentClass="text-amber-300 bg-amber-500/15 border-amber-500/30"
                activeNavClass="bg-amber-500/15 text-amber-300 border-amber-500/30"
                navItems={ADMIN_NAV}
                quickLinks={ADMIN_CROSS_LINKS}
              />
            </RoleProtectedRoute>
          }
        >
          <Route index element={<Navigate to="/admin/dashboard" replace />} />
          <Route path="dashboard" element={<AdminOverviewPage />} />
          <Route path="performance" element={<PerformanceAnalytics />} />
          <Route path="users" element={<AdminUsersRolesPage />} />
          <Route path="issuers-verifiers" element={<AdminIssuersVerifiersPage />} />
          <Route path="credentials" element={<CredentialManagement />} />
          <Route path="verifications" element={<AuditLogPage />} />
          <Route path="security-logs" element={<AdminSecurityLogsPage />} />
          <Route path="blockchain" element={<BlockchainRegistry />} />
          <Route path="system-health" element={<AdminSystemHealthPage />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        {/* Public & Backward-Compatible Legacy Routes */}
        <Route element={<PublicSiteLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage defaultMode="login" />} />
          <Route path="/register" element={<AuthPage defaultMode="register" />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/dashboard" element={<UserDashboard />} />
          <Route path="/wallet" element={<WalletPage />} />
          <Route path="/student" element={<StudentVerification />} />
          <Route path="/age-verification" element={<AgeVerification />} />
          <Route path="/kyc" element={<KycVerification />} />
          <Route path="/qr" element={<QrVerification />} />
          <Route path="/credentials" element={<CredentialManagement />} />
          <Route path="/audit" element={<AuditLogPage />} />
          <Route path="/blockchain" element={<BlockchainRegistry />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>

      <AccessibleAlertBanner />
      <OnboardingModal />
    </Router>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <WalletProvider>
        <AccessibilityProvider>
          <AppShell />
        </AccessibilityProvider>
      </WalletProvider>
    </AuthProvider>
  );
}
