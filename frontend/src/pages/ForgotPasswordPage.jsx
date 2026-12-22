import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Mail,
  KeyRound,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Clock,
  ArrowLeft,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { apiService } from '../services/api';
import { useAccessibility } from '../context/AccessibilityContext';

const EMAIL_REGEX = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

function formatCountdown(seconds) {
  const safe = Math.max(0, seconds);
  if (safe === 60) return '00:60';
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function ForgotPasswordPage() {
  const { notify } = useAccessibility();

  // Stages: 'request' | 'verify' | 'reset' | 'success'
  const [stage, setStage] = useState('request');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

  const [otpExpirySeconds, setOtpExpirySeconds] = useState(0);
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const [loading, setLoading] = useState(false);
  const [infoMessage, setInfoMessage] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (otpExpirySeconds <= 0 && resendCooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpExpirySeconds((p) => (p > 0 ? p - 1 : 0));
      setResendCooldownSeconds((p) => (p > 0 ? p - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpExpirySeconds > 0, resendCooldownSeconds > 0]);

  const strengthChecks = useMemo(
    () => ({
      length: newPassword.length >= 8,
      upper: /[A-Z]/.test(newPassword),
      lower: /[a-z]/.test(newPassword),
      number: /[0-9]/.test(newPassword),
      special: /[^A-Za-z0-9]/.test(newPassword),
      match: newPassword.length > 0 && newPassword === confirmPassword,
    }),
    [newPassword, confirmPassword]
  );

  const allStrong =
    strengthChecks.length &&
    strengthChecks.upper &&
    strengthChecks.lower &&
    strengthChecks.number &&
    strengthChecks.special &&
    strengthChecks.match;

  const handleRequestOtp = async (e) => {
    e?.preventDefault();
    setError(null);
    setInfoMessage(null);
    const trimmed = email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(trimmed)) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setLoading(true);
      const res = await apiService.forgotPassword({ email: trimmed });
      setEmail(trimmed);
      setOtp('');
      setOtpExpirySeconds(res.expiresInSeconds || 60);
      setResendCooldownSeconds(res.resendCooldownSeconds || 60);
      setInfoMessage(res.message);
      setStage('verify');
      notify({ type: 'info', message: res.message });
    } catch (err) {
      const data = err.response?.data;
      if (data?.retryAfterSeconds) setResendCooldownSeconds(data.retryAfterSeconds);
      const msg = data?.error || err.message || 'Could not send recovery OTP.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(otp.trim())) {
      setError('Please enter the 6-digit numeric OTP code.');
      return;
    }

    try {
      setLoading(true);
      const res = await apiService.verifyResetOtp({ email: email.trim(), otp: otp.trim() });
      setResetToken(res.resetToken);
      setOtpExpirySeconds(0);
      setResendCooldownSeconds(0);
      setInfoMessage(res.message);
      setStage('reset');
      notify({ type: 'success', message: 'OTP verified. Set your new password.' });
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'OTP verification failed.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError(null);
    if (!allStrong) {
      setError('Please meet all password strength requirements and confirm passwords match.');
      return;
    }

    try {
      setLoading(true);
      const res = await apiService.resetPassword({
        email: email.trim(),
        resetToken,
        newPassword,
        confirmPassword,
      });
      setNewPassword('');
      setConfirmPassword('');
      setResetToken('');
      setInfoMessage(res.message);
      setStage('success');
      notify({ type: 'success', message: 'Your password has been reset successfully.' });
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Password reset failed.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  const renderRule = (ok, label) => (
    <div className={`text-[11px] flex items-center gap-1.5 ${ok ? 'text-emerald-400' : 'text-slate-400'}`}>
      <span>{ok ? '✓' : '○'}</span>
      <span>{label}</span>
    </div>
  );

  return (
    <div className="max-w-md mx-auto px-4 py-12 sm:py-16">
      <div className="rounded-2xl bg-[#0c1322]/95 border border-slate-800 p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="space-y-2 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            {stage === 'success' ? (
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            ) : stage === 'verify' ? (
              <KeyRound className="w-6 h-6" />
            ) : stage === 'reset' ? (
              <Lock className="w-6 h-6" />
            ) : (
              <Mail className="w-6 h-6" />
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white">
            {stage === 'success'
              ? 'Password Reset Complete'
              : stage === 'verify'
              ? 'Verify Recovery OTP'
              : stage === 'reset'
              ? 'Set New Password'
              : 'Forgot Password'}
          </h1>
          <p className="text-xs text-slate-400">
            {stage === 'request'
              ? 'Enter your registered email address for ADMIN, ISSUER, HOLDER, or VERIFIER recovery.'
              : stage === 'verify'
              ? 'Enter the 6-digit recovery code sent to your email (expires in 60 seconds).'
              : stage === 'reset'
              ? 'Create a strong new password. Previous active sessions will be signed out.'
              : 'Your account is secured with your new password.'}
          </p>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {infoMessage && stage !== 'success' && (
          <div role="status" className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 text-xs flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-cyan-400" />
            <span>{infoMessage}</span>
          </div>
        )}

        {/* Stage 1: Request OTP */}
        {stage === 'request' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="fp-email" className="block text-xs font-semibold text-slate-300">
                Registered Email Address
              </label>
              <input
                id="fp-email"
                type="email"
                required
                placeholder="you@zktrust.local"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="cyber-input text-sm"
              />
            </div>
            <button type="submit" disabled={loading} className="w-full cyber-btn-primary py-3 text-sm">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              <span>{loading ? 'Sending Recovery Code...' : 'Send Recovery OTP'}</span>
            </button>
          </form>
        )}

        {/* Stage 2: Verify OTP */}
        {stage === 'verify' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-mono truncate">{email}</span>
              <span
                className={`inline-flex items-center gap-1 font-mono font-bold ${
                  otpExpirySeconds > 15 ? 'text-emerald-400' : otpExpirySeconds > 0 ? 'text-amber-400' : 'text-rose-400'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>{formatCountdown(otpExpirySeconds)}</span>
              </span>
            </div>
            {otpExpirySeconds === 0 && (
              <div role="alert" className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                Your OTP has expired. Please request a new OTP.
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="fp-otp" className="block text-xs font-semibold text-slate-300">
                6-Digit OTP Code
              </label>
              <input
                id="fp-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                placeholder="000000"
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="cyber-input text-center font-mono text-lg tracking-[0.4em]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || otp.length !== 6 || otpExpirySeconds === 0}
              className="w-full cyber-btn-primary py-3 text-sm"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              <span>{loading ? 'Verifying...' : 'Verify OTP'}</span>
            </button>
            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={() => {
                  setStage('request');
                  setError(null);
                  setInfoMessage(null);
                }}
                className="text-slate-400 hover:text-white"
              >
                Change email
              </button>
              <button
                type="button"
                onClick={handleRequestOtp}
                disabled={loading || resendCooldownSeconds > 0}
                className="font-semibold text-cyan-400 hover:text-cyan-300 disabled:text-slate-500"
              >
                {resendCooldownSeconds > 0 ? `Resend OTP in ${resendCooldownSeconds}s` : 'Resend OTP'}
              </button>
            </div>
          </form>
        )}

        {/* Stage 3: Reset Password */}
        {stage === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="fp-new-password" className="block text-xs font-semibold text-slate-300">
                New Password
              </label>
              <div className="relative">
                <input
                  id="fp-new-password"
                  type={showNewPwd ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="cyber-input text-sm pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPwd((v) => !v)}
                  aria-label={showNewPwd ? 'Hide new password' : 'Show new password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showNewPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="fp-confirm-password" className="block text-xs font-semibold text-slate-300">
                Confirm New Password
              </label>
              <div className="relative">
                <input
                  id="fp-confirm-password"
                  type={showConfirmPwd ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="cyber-input text-sm pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPwd((v) => !v)}
                  aria-label={showConfirmPwd ? 'Hide confirm password' : 'Show confirm password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  {showConfirmPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 grid grid-cols-2 gap-1.5">
              {renderRule(strengthChecks.length, '8+ characters')}
              {renderRule(strengthChecks.upper, 'Uppercase letter')}
              {renderRule(strengthChecks.lower, 'Lowercase letter')}
              {renderRule(strengthChecks.number, 'Number')}
              {renderRule(strengthChecks.special, 'Special character')}
              {renderRule(strengthChecks.match, 'Passwords match')}
            </div>

            <button type="submit" disabled={loading || !allStrong} className="w-full cyber-btn-primary py-3 text-sm">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
              <span>{loading ? 'Updating Password...' : 'Reset Password'}</span>
            </button>
          </form>
        )}

        {/* Stage 4: Success */}
        {stage === 'success' && (
          <div className="space-y-5 text-center">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-sm font-semibold">
              Your password has been reset successfully.
            </div>
            <Link to="/login" className="w-full cyber-btn-primary py-3 text-sm inline-flex justify-center">
              Return to Login
            </Link>
          </div>
        )}

        {stage !== 'success' && (
          <div className="pt-3 border-t border-slate-800 text-center">
            <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-400 hover:text-cyan-300">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Return to Login</span>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
