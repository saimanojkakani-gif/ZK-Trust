import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import {
  Shield,
  Lock,
  UserPlus,
  LogIn,
  AlertCircle,
  Loader2,
  Landmark,
  Wallet,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { useAuth, getDashboardPathForRole } from '../context/AuthContext';
import { useAccessibility } from '../context/AccessibilityContext';

export default function AuthPage({ defaultMode = 'login' }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user, login, register, authNotice, setAuthNotice } = useAuth();
  const { notify } = useAccessibility();

  const [mode, setMode] = useState(defaultMode);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('HOLDER');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setMode(location.pathname === '/register' ? 'register' : defaultMode);
    setError(null);
  }, [location.pathname, defaultMode]);

  useEffect(() => {
    if (isAuthenticated && user?.role) {
      navigate(getDashboardPathForRole(user.role), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setAuthNotice(null);

    try {
      let res;
      if (mode === 'register') {
        res = await register({
          username: username.trim(),
          email: email.trim(),
          password,
          role,
        });
      } else {
        res = await login({
          email: email.trim(),
          password,
        });
      }

      const targetPath = getDashboardPathForRole(res.user.role);
      notify({
        type: 'success',
        message: `Signed in as ${res.user.username} (${res.user.role}). Redirecting to portal...`,
      });
      navigate(targetPath, { replace: true });
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Authentication failed.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <div className="grid lg:grid-cols-2 gap-8 items-start">
        {/* Left: Role Portal Overview */}
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
            <Shield className="w-3.5 h-3.5" />
            <span>ZK-Trust Unified Role-Based Access</span>
          </div>

          <div className="space-y-3">
            <h1 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              Sign in to Your Role Portal
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Authentication is verified by the Node.js backend using salted <code className="text-cyan-300">scrypt</code>{' '}
              hashes and HMAC-SHA256 JWT tokens. After login, you are automatically redirected to the portal matching
              your verified backend role.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            {[
              { role: 'ISSUER', path: '/issuer/dashboard', desc: 'Mint, manage, revoke & rotate Ed25519 keys', icon: Landmark, color: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10' },
              { role: 'HOLDER', path: '/holder/dashboard', desc: 'Digital wallet, QR sharing & ZK consent', icon: Wallet, color: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10' },
              { role: 'VERIFIER', path: '/verifier/dashboard', desc: 'Challenges, Groth16 proofs & audit logs', icon: CheckCircle2, color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
              { role: 'ADMIN', path: '/admin/dashboard', desc: 'Users, roles, health & security monitoring', icon: ShieldCheck, color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.role}
                  className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-2"
                >
                  <div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${item.color}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                  <div className="text-xs font-bold text-white">{item.role} Portal</div>
                  <div className="text-[11px] font-mono text-cyan-400">{item.path}</div>
                  <p className="text-[11px] text-slate-400">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Auth Form Card */}
        <div className="rounded-2xl bg-[#0c1322]/95 border border-slate-800 p-6 sm:p-8 shadow-2xl space-y-6">
          <div className="flex rounded-xl bg-slate-950 p-1 border border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'login' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-2.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                mode === 'register' ? 'bg-cyan-600 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Register Account</span>
            </button>
          </div>

          {authNotice && (
            <div
              role="status"
              className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authNotice}</span>
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-username" className="block text-xs font-semibold text-slate-300">
                  Username
                </label>
                <input
                  id="auth-username"
                  type="text"
                  required
                  minLength={3}
                  maxLength={32}
                  placeholder="e.g. alice_holder"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="cyber-input text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300">
                {mode === 'login' ? 'Email or Username' : 'Email Address'}
              </label>
              <input
                id="auth-email"
                type={mode === 'login' ? 'text' : 'email'}
                required
                placeholder={mode === 'login' ? 'issuer@zktrust.local' : 'you@example.org'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="cyber-input text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-300">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={mode === 'register' ? 8 : 1}
                placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="cyber-input text-sm"
              />
              {mode === 'login' && (
                <div className="flex justify-end pt-1">
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-cyan-400 hover:text-cyan-300 transition-colors"
                  >
                    Forgot Password?
                  </Link>
                </div>
              )}
            </div>

            {mode === 'register' && (
              <div className="space-y-1.5">
                <label htmlFor="auth-role" className="block text-xs font-semibold text-slate-300">
                  Account Role (ADMIN self-registration is blocked)
                </label>
                <select
                  id="auth-role"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="cyber-input text-sm"
                >
                  <option value="HOLDER">HOLDER — Digital Identity Wallet</option>
                  <option value="ISSUER">ISSUER — Credential Authority</option>
                  <option value="VERIFIER">VERIFIER — Relying Party</option>
                </select>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full cyber-btn-primary py-3 text-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{mode === 'login' ? 'Authenticating...' : 'Creating Account...'}</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4" />
                  <span>{mode === 'login' ? 'Sign In & Open Portal' : 'Create Account'}</span>
                </>
              )}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-800 space-y-2 text-[11px] text-slate-400">
            <p className="font-semibold text-slate-300">Seeded Local Dev Accounts (passwords set via env or dev defaults):</p>
            <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setEmail('issuer@zktrust.local');
                }}
                className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-indigo-500/40 text-left text-indigo-300"
              >
                issuer@zktrust.local
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setEmail('holder@zktrust.local');
                }}
                className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-cyan-500/40 text-left text-cyan-300"
              >
                holder@zktrust.local
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setEmail('verifier@zktrust.local');
                }}
                className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-emerald-500/40 text-left text-emerald-300"
              >
                verifier@zktrust.local
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setEmail('admin@zktrust.local');
                }}
                className="p-2 rounded-lg bg-slate-950 border border-slate-800 hover:border-amber-500/40 text-left text-amber-300"
              >
                admin@zktrust.local
              </button>
            </div>
            <div className="pt-2 text-center">
              <Link to="/" className="text-cyan-400 hover:text-cyan-300 font-semibold">
                &larr; Return to Public Overview
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
