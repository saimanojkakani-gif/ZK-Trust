import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Settings as SettingsIcon,
  User,
  Trash2,
  CheckCircle,
  Globe,
  Cpu,
  Lock,
  LogOut,
  AlertCircle,
  RefreshCw,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  RotateCcw,
  Languages,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useAccessibility } from '../context/AccessibilityContext';
import { apiService } from '../services/api';
import NotificationSettings from '../components/NotificationSettings';

const AUTH_TOKEN_KEY = 'zktrust_auth_token';

export default function Settings() {
  const { t } = useTranslation();
  const { currentRole, setCurrentRole, credentials, clearWallet } = useWallet();
  const {
    voiceEnabled,
    soundEnabled,
    toggleVoice,
    toggleSound,
    notify,
    replayOnboarding,
  } = useAccessibility();

  const [network, setNetwork] = useState('sepolia');
  const [savedMessage, setSavedMessage] = useState(null);

  // R4 Authentication & Admin Audit State
  const [authUser, setAuthUser] = useState(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [adminLogs, setAdminLogs] = useState([]);
  const [adminLogsLoading, setAdminLogsLoading] = useState(false);
  const [adminLogsError, setAdminLogsError] = useState(null);

  useEffect(() => {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) return;
    apiService
      .getCurrentUser()
      .then((res) => {
        if (res?.user) setAuthUser(res.user);
      })
      .catch(() => {
        localStorage.removeItem(AUTH_TOKEN_KEY);
        setAuthUser(null);
      });
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAdminLogsError(null);
    try {
      const res = await apiService.loginUser({
        email: loginEmail.trim(),
        password: loginPassword,
      });
      localStorage.setItem(AUTH_TOKEN_KEY, res.token);
      setAuthUser(res.user);
      setLoginPassword('');
      const roleMap = { ISSUER: 'issuer', HOLDER: 'user', VERIFIER: 'verifier', ADMIN: 'admin' };
      if (roleMap[res.user.role]) setCurrentRole(roleMap[res.user.role]);
      const msg = `${t('settings.signedInAs')}: ${res.user.username} (${res.user.role})`;
      setSavedMessage(msg);
      notify({
        type: 'success',
        message: msg,
        voiceText: t('accessibility.voiceMessages.loginSuccess'),
      });
      setTimeout(() => setSavedMessage(null), 3000);
    } catch (err) {
      const errMsg = err.response?.data?.error || err.message || t('accessibility.voiceMessages.loginFailed');
      setAuthError(errMsg);
      notify({
        type: 'error',
        message: errMsg,
        voiceText: t('accessibility.voiceMessages.loginFailed'),
      });
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiService.logoutUser();
    } catch {
      // ignore if token already expired
    }
    localStorage.removeItem(AUTH_TOKEN_KEY);
    setAuthUser(null);
    setAdminLogs([]);
    setAdminLogsError(null);
    const msg = t('accessibility.voiceMessages.logoutSuccess');
    setSavedMessage(msg);
    notify({ type: 'info', message: msg, voiceText: msg });
    setTimeout(() => setSavedMessage(null), 2500);
  };

  const handleFetchAdminLogs = async () => {
    setAdminLogsLoading(true);
    setAdminLogsError(null);
    try {
      const res = await apiService.getAdminAuditLogs({ limit: 25 });
      setAdminLogs(res.logs || []);
    } catch (err) {
      setAdminLogs([]);
      const msg =
        err.response?.data?.error || `HTTP ${err.response?.status || 403}: ${t('settings.unauthorizedMsg')}`;
      setAdminLogsError(msg);
      notify({
        type: 'error',
        message: msg,
        voiceText: t('accessibility.voiceMessages.accessDenied'),
      });
    } finally {
      setAdminLogsLoading(false);
    }
  };

  const handleRoleChange = (role) => {
    setCurrentRole(role);
    setSavedMessage(`${t('settings.personaTitle')}: ${role.toUpperCase()}`);
    setTimeout(() => setSavedMessage(null), 2500);
  };

  const handleClear = () => {
    if (window.confirm(t('settings.clearBtn') + '?')) {
      clearWallet();
      setSavedMessage(t('accessibility.voiceMessages.credentialRemoved'));
      notify({
        type: 'warning',
        message: t('accessibility.voiceMessages.credentialRemoved'),
      });
      setTimeout(() => setSavedMessage(null), 2500);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 border border-slate-700/60 p-5 sm:p-8 shadow-2xl">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 rounded-xl bg-slate-800 border border-slate-700 text-cyan-400 shrink-0">
            <SettingsIcon className="w-5 h-5" aria-hidden="true" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white break-words">
            {t('settings.title')}
          </h1>
        </div>
        <p className="text-slate-400 text-xs max-w-xl break-words">
          {t('settings.subtitle')}
        </p>
      </div>

      {savedMessage && (
        <div
          role="status"
          aria-live="polite"
          className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center gap-3 text-cyan-300 text-xs"
        >
          <CheckCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="break-words">{savedMessage}</span>
        </div>
      )}

      {/* R5 Language, Voice, Audio & Tutorial Controls */}
      <NotificationSettings />

      {/* R4 Authenticated Role Sign-In & Admin Audit Logs */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
            <Lock className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>{t('settings.rbacTitle')}</span>
          </h2>
          {authUser && (
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              {authUser.role}
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-400">{t('settings.rbacDesc')}</p>

        {authUser ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs">
            <div className="min-w-0">
              <div className="font-bold text-slate-200 break-words">{authUser.username}</div>
              <div className="text-[11px] text-slate-400 font-mono break-all">{authUser.email}</div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700 self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('settings.signOut')}</span>
            </button>
          </div>
        ) : (
          <form onSubmit={handleLogin} className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="sr-only" htmlFor="r4-login-email">{t('settings.emailLabel')}</label>
            <input
              id="r4-login-email"
              type="email"
              required
              placeholder={t('settings.emailLabel')}
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500 min-w-0"
            />
            <label className="sr-only" htmlFor="r4-login-password">{t('settings.passwordLabel')}</label>
            <input
              id="r4-login-password"
              type="password"
              required
              placeholder={t('settings.passwordLabel')}
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500 min-w-0"
            />
            <button
              type="submit"
              disabled={authLoading}
              className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold text-xs transition-all"
            >
              {authLoading ? t('settings.signingIn') : t('settings.signIn')}
            </button>
          </form>
        )}

        {authError && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="break-words">{authError}</span>
          </div>
        )}

        {/* Admin-Only Security Audit Logs Section */}
        <div className="pt-3 border-t border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-slate-300 block">{t('settings.adminAuditTitle')}</span>
              <span className="text-[11px] text-slate-400">{t('settings.adminAuditDesc')}</span>
            </div>
            <button
              type="button"
              onClick={handleFetchAdminLogs}
              disabled={adminLogsLoading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold border border-slate-700 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3 h-3 ${adminLogsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{adminLogsLoading ? t('common.loading') : t('settings.loadAdminLogs')}</span>
            </button>
          </div>

          {adminLogsError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="break-words">{adminLogsError}</span>
            </div>
          )}

          {adminLogs.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
              <table className="w-full text-left text-[11px] font-mono min-w-[460px]">
                <thead className="text-slate-400 border-b border-slate-800 font-sans">
                  <tr>
                    <th className="py-2 px-3">{t('verifier.timestamp')}</th>
                    <th className="py-2 px-3">User</th>
                    <th className="py-2 px-3">Role</th>
                    <th className="py-2 px-3">{t('common.actions')}</th>
                    <th className="py-2 px-3">{t('common.status')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-slate-300">
                  {adminLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 whitespace-nowrap text-slate-400">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </td>
                      <td className="py-2 px-3">{log.user_id || 'anon'}</td>
                      <td className="py-2 px-3 text-cyan-400">{log.user_role}</td>
                      <td className="py-2 px-3">{log.action}</td>
                      <td className={`py-2 px-3 font-bold ${log.status === 'SUCCESS' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {log.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Role Switcher */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <User className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>{t('settings.personaTitle')}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { id: 'user', label: 'Citizen / Student', desc: 'Hold & prove credentials' },
            { id: 'issuer', label: 'Issuer Authority', desc: 'Mint university & ID credentials' },
            { id: 'verifier', label: 'Relying Verifier', desc: 'Request & check ZK proofs' },
            { id: 'admin', label: 'System Admin', desc: 'Revocation & blockchain logs' },
          ].map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => handleRoleChange(r.id)}
              aria-pressed={currentRole === r.id}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                currentRole === r.id
                  ? 'bg-cyan-500/15 border-cyan-500/60 text-white shadow-md shadow-cyan-950'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="font-bold text-xs text-slate-200">{r.label}</div>
              <div className="text-[11px] text-slate-400 mt-1">{r.desc}</div>
            </button>
          ))}
        </div>
      </div>

      {/* EVM Testnet Selector */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Globe className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>{t('settings.networkTitle')}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'sepolia', name: 'Ethereum Sepolia', chainId: 11155111, status: 'Active (Simulated/RPC)' },
            { id: 'amoy', name: 'Polygon Amoy', chainId: 80002, status: 'Supported' },
            { id: 'local', name: 'Local In-Memory EVM', chainId: 31337, status: 'Offline Mode' },
          ].map((net) => (
            <button
              key={net.id}
              type="button"
              onClick={() => setNetwork(net.id)}
              aria-pressed={network === net.id}
              className={`p-3.5 rounded-xl border text-left transition-all ${
                network === net.id
                  ? 'bg-indigo-500/15 border-indigo-500/60 text-white shadow-md shadow-indigo-950'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
              }`}
            >
              <div className="font-bold text-xs text-slate-200">{net.name}</div>
              <div className="text-[11px] text-slate-400 mt-1">Chain: {net.chainId}</div>
              <div className="text-[11px] text-emerald-400 mt-0.5">{net.status}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Cryptographic Stack Info */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Cpu className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>{t('settings.cryptoTitle')}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono">
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[10px] uppercase font-sans">ZK Scheme</span>
            <span className="text-cyan-400 font-bold">Groth16 SNARK</span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[10px] uppercase font-sans">Elliptic Curve</span>
            <span className="text-emerald-400 font-bold">BN254 (alt_bn128)</span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[10px] uppercase font-sans">Commitment</span>
            <span className="text-indigo-400 font-bold">Poseidon Hash</span>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
            <span className="text-slate-400 block text-[10px] uppercase font-sans">Signatures</span>
            <span className="text-purple-400 font-bold">Ed25519 SPKI</span>
          </div>
        </div>
      </div>

      {/* Wallet Storage Purge */}
      <div className="bg-slate-900/90 rounded-2xl border border-rose-500/20 p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-rose-300 flex items-center gap-2">
          <Trash2 className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{t('settings.dangerTitle')}</span>
        </h2>
        <p className="text-slate-400 text-xs">
          ({credentials.length}) {t('wallet.privacyWarning')}
        </p>
        <button
          type="button"
          onClick={handleClear}
          className="px-4 py-2.5 rounded-xl bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-xs font-bold transition-all flex items-center gap-2"
        >
          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t('settings.clearBtn')}</span>
        </button>
      </div>
    </div>
  );
}
