import React, { useState, useEffect, useMemo } from 'react';
import {
  Building2,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Mail,
  ShieldCheck,
  RefreshCw,
  Clock,
  X,
  Send,
  KeyRound,
} from 'lucide-react';
import { apiService } from '../services/api';
import { useAccessibility } from '../context/AccessibilityContext';

function normalizeDomainClient(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let domain = raw.trim().toLowerCase();
  domain = domain.replace(/^https?:\/\//, '');
  domain = domain.split('/')[0].split('?')[0].split('#')[0];
  domain = domain.replace(/\.+$/, '');
  domain = domain.replace(/^www\./, '');
  return domain;
}

function validateDomainSyntax(raw) {
  const domain = normalizeDomainClient(raw);
  if (!domain) return { valid: false, domain: '', error: 'Official institutional domain is required.' };
  if (/\s/.test(raw.trim())) return { valid: false, domain, error: 'Domain must not contain spaces.' };
  if (domain.includes('@') || domain.includes(':')) {
    return { valid: false, domain, error: 'Enter only the domain name (e.g. cmu.edu).' };
  }
  if (domain.length > 253 || domain.includes('..') || domain.startsWith('.') || domain.endsWith('.')) {
    return { valid: false, domain, error: 'Domain format is invalid.' };
  }
  const labels = domain.split('.');
  if (labels.length < 2) {
    return { valid: false, domain, error: 'Domain must include a valid top-level domain (e.g. cmu.edu).' };
  }
  const labelRegex = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
  for (const label of labels) {
    if (!labelRegex.test(label)) {
      return { valid: false, domain, error: `Invalid characters in domain label "${label}".` };
    }
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld)) {
    return { valid: false, domain, error: 'Domain must end with a valid alphabetic extension (e.g. .edu).' };
  }
  return { valid: true, domain, error: null };
}

function validateEmailSyntax(raw) {
  if (!raw || !raw.trim()) {
    return { valid: false, normalized: '', domain: '', error: null }; // empty handled separately
  }
  const trimmed = raw.trim();
  if (/[\s\x00-\x1F\x7F]/.test(trimmed)) {
    return {
      valid: false,
      normalized: '',
      domain: '',
      error: 'Email address must not contain spaces or invalid control characters.',
    };
  }
  const normalized = trimmed.toLowerCase();
  if (normalized.length > 254) {
    return { valid: false, normalized, domain: '', error: 'Email exceeds maximum length (254 characters).' };
  }
  const parts = normalized.split('@');
  if (parts.length !== 2) {
    return {
      valid: false,
      normalized,
      domain: '',
      error: 'Invalid email format. Address must contain exactly one "@" (e.g. registrar@cmu.edu).',
    };
  }
  const [localPart, domainPart] = parts;
  if (!localPart || !domainPart) {
    return {
      valid: false,
      normalized,
      domain: domainPart,
      error: 'Incomplete email address. Enter both username and domain (e.g. registrar@cmu.edu).',
    };
  }
  if (localPart.length > 64 || localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return {
      valid: false,
      normalized,
      domain: domainPart,
      error: 'Invalid characters or dot placement before "@".',
    };
  }
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(localPart)) {
    return {
      valid: false,
      normalized,
      domain: domainPart,
      error: 'Email address contains invalid characters before "@".',
    };
  }
  if (/[/:?#]/.test(domainPart)) {
    return {
      valid: false,
      normalized,
      domain: domainPart,
      error: 'Email domain contains invalid characters.',
    };
  }
  const domRes = validateDomainSyntax(domainPart);
  if (!domRes.valid) {
    return {
      valid: false,
      normalized,
      domain: domainPart,
      error: `Invalid email domain: ${domRes.error}`,
    };
  }
  return { valid: true, normalized, domain: domRes.domain, error: null };
}

function formatCountdown(totalSeconds) {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function RegisterUniversityModal({ isOpen, onClose, onRegistered }) {
  const { notify } = useAccessibility();
  const [universityName, setUniversityName] = useState('');
  const [officialDomain, setOfficialDomain] = useState('');
  const [contactEmail, setContactEmail] = useState('');

  // Preliminary check state
  const [checkingEmail, setCheckingEmail] = useState(false);
  const [checkResult, setCheckResult] = useState(null); // { valid, checks, error, code, emailDeliveryConfigured, missingEmailConfigFields, note }

  // OTP state
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [otpExpirySeconds, setOtpExpirySeconds] = useState(0);
  const [resendCooldownSeconds, setResendCooldownSeconds] = useState(0);
  const [otpMessage, setOtpMessage] = useState(null);
  const [otpError, setOtpError] = useState(null);

  // Verified state
  const [emailVerified, setEmailVerified] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState('PENDING'); // 'PENDING' | 'VERIFIED' | 'FAILED' | 'REJECTED'
  const [statusNotification, setStatusNotification] = useState(null);
  const [verifiedAt, setVerifiedAt] = useState(null);
  const [verificationToken, setVerificationToken] = useState('');

  // Submit state
  const [registering, setRegistering] = useState(false);
  const [modalError, setModalError] = useState(null);

  // Reset verification state whenever modal opens/closes
  const resetAllState = () => {
    setUniversityName('');
    setOfficialDomain('');
    setContactEmail('');
    setCheckingEmail(false);
    setCheckResult(null);
    setSendingOtp(false);
    setOtpSent(false);
    setOtpInput('');
    setVerifyingOtp(false);
    setOtpExpirySeconds(0);
    setResendCooldownSeconds(0);
    setOtpMessage(null);
    setOtpError(null);
    setEmailVerified(false);
    setVerificationStatus('PENDING');
    setStatusNotification(null);
    setVerifiedAt(null);
    setVerificationToken('');
    setRegistering(false);
    setModalError(null);
  };

  const resetVerificationOnly = () => {
    setCheckResult(null);
    setOtpSent(false);
    setOtpInput('');
    setOtpExpirySeconds(0);
    setResendCooldownSeconds(0);
    setOtpMessage(null);
    setOtpError(null);
    setEmailVerified(false);
    setVerificationStatus('PENDING');
    setStatusNotification(null);
    setVerifiedAt(null);
    setVerificationToken('');
    setModalError(null);
  };

  // Countdown timers
  useEffect(() => {
    if (!isOpen || (otpExpirySeconds <= 0 && resendCooldownSeconds <= 0)) return undefined;
    const interval = setInterval(() => {
      setOtpExpirySeconds((prev) => (prev > 0 ? prev - 1 : 0));
      setResendCooldownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen, otpExpirySeconds > 0, resendCooldownSeconds > 0]);

  // Real-time client-side validation
  const liveDomainCheck = useMemo(() => {
    if (!officialDomain.trim()) return { valid: false, domain: '', error: null };
    return validateDomainSyntax(officialDomain);
  }, [officialDomain]);

  const liveEmailCheck = useMemo(() => validateEmailSyntax(contactEmail), [contactEmail]);

  const liveDomainMatch = useMemo(() => {
    if (!liveEmailCheck.valid || !liveDomainCheck.valid) return null;
    if (liveEmailCheck.domain === liveDomainCheck.domain) {
      return { matched: true, type: 'EXACT' };
    }
    if (liveEmailCheck.domain.endsWith(`.${liveDomainCheck.domain}`)) {
      return { matched: true, type: 'SUBDOMAIN' };
    }
    return { matched: false, type: 'MISMATCH' };
  }, [liveEmailCheck, liveDomainCheck]);

  if (!isOpen) return null;

  const canCheckEmail =
    liveDomainCheck.valid &&
    liveEmailCheck.valid &&
    liveDomainMatch?.matched === true &&
    !checkingEmail;

  const canSendOtp =
    Boolean(checkResult?.valid) &&
    !emailVerified &&
    !sendingOtp &&
    resendCooldownSeconds === 0;

  const canRegister =
    universityName.trim().length > 0 &&
    liveDomainCheck.valid &&
    liveEmailCheck.valid &&
    liveDomainMatch?.matched === true &&
    Boolean(checkResult?.valid) &&
    emailVerified &&
    Boolean(verificationToken) &&
    !registering;

  const handleDomainChange = (val) => {
    setOfficialDomain(val);
    if (checkResult || otpSent || emailVerified) {
      resetVerificationOnly();
    }
  };

  const handleEmailChange = (val) => {
    setContactEmail(val);
    if (checkResult || otpSent || emailVerified) {
      resetVerificationOnly();
    }
  };

  const handleCheckEmail = async () => {
    setModalError(null);
    setOtpError(null);
    setOtpMessage(null);
    setCheckResult(null);

    if (!liveDomainCheck.valid) {
      setModalError(liveDomainCheck.error || 'Please enter a valid official institutional domain.');
      return;
    }
    if (!contactEmail.trim() || !liveEmailCheck.valid) {
      setModalError(liveEmailCheck.error || 'Please enter a valid registrar email address.');
      return;
    }

    try {
      setCheckingEmail(true);
      const res = await apiService.checkUniversityEmail({
        email: contactEmail.trim(),
        officialDomain: officialDomain.trim(),
      });
      setCheckResult(res);
    } catch (err) {
      const data = err.response?.data;
      if (data?.checks) {
        setCheckResult({
          valid: false,
          code: data.code,
          error: data.error,
          checks: data.checks,
          emailDeliveryConfigured: data.emailDeliveryConfigured,
        });
      } else {
        setModalError(data?.error || err.message || 'Failed to validate email address.');
      }
    } finally {
      setCheckingEmail(false);
    }
  };

  const handleSendOtp = async () => {
    setModalError(null);
    setOtpError(null);
    setOtpMessage(null);

    try {
      setSendingOtp(true);
      const res = await apiService.sendUniversityEmailOtp({
        email: contactEmail.trim(),
        officialDomain: officialDomain.trim(),
        universityName: universityName.trim(),
      });
      setOtpSent(true);
      setOtpInput('');
      setOtpExpirySeconds(res.expiresInSeconds || 300);
      setResendCooldownSeconds(res.resendCooldownSeconds || 60);
      setOtpMessage(res.message || 'Verification OTP sent. Please check your inbox.');
    } catch (err) {
      const data = err.response?.data;
      if (data?.retryAfterSeconds) {
        setResendCooldownSeconds(data.retryAfterSeconds);
      }
      setOtpError(data?.error || err.message || 'Failed to send verification OTP.');
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    setModalError(null);
    setOtpError(null);

    if (!/^\d{6}$/.test(otpInput.trim())) {
      setOtpError('Please enter the 6-digit numeric verification code.');
      return;
    }

    try {
      setVerifyingOtp(true);
      const res = await apiService.verifyUniversityEmailOtp({
        email: contactEmail.trim(),
        otp: otpInput.trim(),
        officialDomain: officialDomain.trim(),
        universityName: universityName.trim(),
      });
      setEmailVerified(true);
      setVerificationStatus('VERIFIED');
      setStatusNotification(res.statusNotification || null);
      setVerifiedAt(res.verifiedAt);
      setVerificationToken(res.verificationToken);
      setOtpExpirySeconds(0);
      setResendCooldownSeconds(0);
      setOtpMessage(res.message || 'Email Verified Successfully.');
      notify({
        type: 'success',
        message: 'Email verification successful!',
      });
    } catch (err) {
      const data = err.response?.data;
      const status = data?.status === 'REJECTED' ? 'REJECTED' : 'FAILED';
      setVerificationStatus(status);
      setStatusNotification(data?.statusNotification || null);
      const errMsg = data?.error || err.message || 'OTP verification failed.';
      setOtpError(errMsg);
      notify({
        type: 'error',
        message: errMsg,
      });
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleRejectVerification = async () => {
    setModalError(null);
    setOtpError(null);
    try {
      setVerifyingOtp(true);
      await apiService.verifyUniversityEmailOtp({
        email: contactEmail.trim(),
        officialDomain: officialDomain.trim(),
        universityName: universityName.trim(),
        rejected: true,
        rejectionReason: 'Verification was explicitly rejected by the user.',
      });
    } catch (err) {
      const data = err.response?.data;
      setVerificationStatus('REJECTED');
      setStatusNotification(data?.statusNotification || null);
      setOtpError(data?.error || 'Email verification was rejected.');
      notify({ type: 'warning', message: 'Email verification rejected.' });
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!canRegister) return;

    try {
      setRegistering(true);
      setModalError(null);
      const res = await apiService.registerUniversity({
        universityName: universityName.trim(),
        officialDomain: officialDomain.trim(),
        contactEmail: contactEmail.trim(),
        verificationToken,
      });
      const registeredName = res.university?.universityName || universityName.trim();
      resetAllState();
      onRegistered(registeredName);
    } catch (err) {
      setModalError(err.response?.data?.error || err.message || 'University registration failed.');
    } finally {
      setRegistering(false);
    }
  };

  const handleClose = () => {
    resetAllState();
    onClose();
  };

  const renderCheckPill = (label, state) => {
    if (state === true) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle className="w-3 h-3" />
          {label}
        </span>
      );
    }
    if (state === false) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
          <AlertCircle className="w-3 h-3" />
          {label}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-800 text-slate-400 border border-slate-700">
        {label}
      </span>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto bg-slate-900 rounded-2xl border border-emerald-500/30 p-6 space-y-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400">
              <Building2 className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-bold text-white text-base">Accredit New University</h3>
              <p className="text-slate-400 text-xs">
                Verify official institutional email ownership before issuing Ed25519 keys.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="text-slate-400 hover:text-slate-200 p-1 rounded-lg hover:bg-slate-800 transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* University Name */}
          <div className="space-y-1">
            <label className="text-slate-300 font-medium">University / College Name</label>
            <input
              type="text"
              required
              placeholder="e.g. Carnegie Mellon University"
              value={universityName}
              onChange={(e) => setUniversityName(e.target.value)}
              className="w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Official Institutional Domain */}
          <div className="space-y-1">
            <label className="text-slate-300 font-medium">Official Institutional Domain</label>
            <input
              type="text"
              required
              placeholder="e.g. cmu.edu"
              value={officialDomain}
              onChange={(e) => handleDomainChange(e.target.value)}
              className={`w-full p-2.5 rounded-xl bg-slate-950 border text-white placeholder-slate-500 focus:outline-none ${
                officialDomain.trim() && !liveDomainCheck.valid
                  ? 'border-rose-500/70 focus:border-rose-500'
                  : 'border-slate-800 focus:border-emerald-500'
              }`}
            />
            {officialDomain.trim() && !liveDomainCheck.valid && (
              <p className="text-[11px] text-rose-400 flex items-center gap-1 pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{liveDomainCheck.error}</span>
              </p>
            )}
          </div>

          {/* Registrar Contact Email */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-slate-300 font-medium">Registrar Contact Email</label>
              {emailVerified && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  VERIFIED
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  inputMode="email"
                  autoComplete="email"
                  required
                  placeholder="e.g. registrar@cmu.edu"
                  value={contactEmail}
                  onChange={(e) => handleEmailChange(e.target.value)}
                  className={`w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border text-white placeholder-slate-500 focus:outline-none ${
                    contactEmail.trim() && !liveEmailCheck.valid
                      ? 'border-rose-500/70 focus:border-rose-500'
                      : liveDomainMatch?.matched === false
                      ? 'border-amber-500/70 focus:border-amber-500'
                      : emailVerified
                      ? 'border-emerald-500/70 focus:border-emerald-500'
                      : 'border-slate-800 focus:border-emerald-500'
                  }`}
                />
              </div>
              <button
                type="button"
                onClick={handleCheckEmail}
                disabled={!canCheckEmail || emailVerified}
                className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-100 font-semibold border border-slate-700 transition-all whitespace-nowrap flex items-center gap-1.5"
              >
                {checkingEmail ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Checking...</span>
                  </>
                ) : (
                  <span>Check Email</span>
                )}
              </button>
            </div>

            {/* Real-time Email Format Validation */}
            {contactEmail.trim() && !liveEmailCheck.valid && (
              <p className="text-[11px] text-rose-400 flex items-start gap-1.5 pt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{liveEmailCheck.error}</span>
              </p>
            )}

            {/* Real-time Domain Match Feedback */}
            {liveDomainMatch && liveDomainMatch.matched && !checkResult && (
              <p className="text-[11px] text-emerald-400 flex items-center gap-1.5 pt-0.5">
                <CheckCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {liveDomainMatch.type === 'EXACT'
                    ? `Matches official domain "${liveDomainCheck.domain}". Click "Check Email" to verify uniqueness and DNS/MX records.`
                    : `Subdomain of official domain "${liveDomainCheck.domain}". Click "Check Email" to verify uniqueness and DNS/MX records.`}
                </span>
              </p>
            )}

            {liveDomainMatch && !liveDomainMatch.matched && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  Warning: Registrar email domain <strong>@{liveEmailCheck.domain}</strong> does not match the official
                  institutional domain <strong>{liveDomainCheck.domain}</strong>. Registration requires an official
                  institutional email address.
                </span>
              </div>
            )}

            {!contactEmail.trim() && (
              <p className="text-[10px] text-slate-500">
                Syntax validation alone does not prove mailbox existence. Domain MX records and OTP ownership are required.
              </p>
            )}
          </div>

          {/* Preliminary Check Results Panel */}
          {checkResult && (
            <div
              className={`p-3.5 rounded-xl border space-y-2.5 ${
                checkResult.valid
                  ? 'bg-emerald-950/25 border-emerald-500/30'
                  : 'bg-rose-950/25 border-rose-500/30'
              }`}
            >
              <div className="flex flex-wrap gap-1.5">
                {renderCheckPill('Format', checkResult.checks?.formatValid)}
                {renderCheckPill('Available', checkResult.checks?.notDuplicate)}
                {renderCheckPill('Domain Match', checkResult.checks?.domainMatch)}
                {renderCheckPill(
                  checkResult.checks?.mxRecordCount
                    ? `DNS/MX (${checkResult.checks.mxRecordCount})`
                    : 'DNS/MX',
                  checkResult.checks?.dnsMxValid
                )}
              </div>

              {checkResult.valid ? (
                <p className="text-[11px] text-slate-300 leading-relaxed">{checkResult.note}</p>
              ) : (
                <p className="text-[11px] text-rose-300 flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{checkResult.error}</span>
                </p>
              )}

              {checkResult.valid && checkResult.emailDeliveryConfigured === false && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[11px] flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                  <span>
                    SMTP email delivery is not configured on the server
                    {checkResult.missingEmailConfigFields?.length > 0
                      ? ` (missing: ${checkResult.missingEmailConfigFields.join(', ')})`
                      : ''}
                    . Configure SMTP credentials in <code className="text-amber-200">backend/.env</code> before sending
                    an OTP.
                  </span>
                </div>
              )}

              {/* Verify Email / Send OTP Action */}
              {checkResult.valid && !emailVerified && !otpSent && (
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={!canSendOtp}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 disabled:opacity-40 disabled:cursor-not-allowed text-emerald-300 border border-emerald-500/40 font-bold text-xs flex items-center justify-center gap-2 transition-all"
                >
                  {sendingOtp ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Sending Verification OTP...</span>
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      <span>Verify Email (Send OTP)</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {/* OTP Verification Interface */}
          {otpSent && !emailVerified && (
            <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-slate-200">
                  <KeyRound className="w-4 h-4 text-emerald-400" />
                  <span>Enter Verification OTP</span>
                </div>
                <div
                  className={`inline-flex items-center gap-1 text-[11px] font-mono font-bold ${
                    otpExpirySeconds > 60
                      ? 'text-emerald-400'
                      : otpExpirySeconds > 0
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  <span>{otpExpirySeconds > 0 ? formatCountdown(otpExpirySeconds) : 'EXPIRED'}</span>
                </div>
              </div>

              <p className="text-[11px] text-slate-400">
                Enter the 6-digit code sent to <strong className="text-slate-200">{contactEmail.trim().toLowerCase()}</strong>.
              </p>

              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="000000"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="flex-1 px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white font-mono text-center text-base tracking-[0.4em] placeholder-slate-600 focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={handleVerifyOtp}
                  disabled={verifyingOtp || otpInput.length !== 6 || otpExpirySeconds === 0}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs transition-all whitespace-nowrap"
                >
                  {verifyingOtp ? 'Verifying...' : 'Verify OTP'}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[10px] text-slate-500">
                  Codes expire in 5 minutes and cannot be reused.
                </span>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleRejectVerification}
                    disabled={verifyingOtp}
                    className="text-[11px] font-semibold text-rose-400 hover:text-rose-300 disabled:text-slate-500 transition-colors"
                  >
                    Reject
                  </button>
                  <button
                    type="button"
                    onClick={handleSendOtp}
                    disabled={sendingOtp || resendCooldownSeconds > 0}
                    className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
                  >
                    {sendingOtp
                      ? 'Sending...'
                      : resendCooldownSeconds > 0
                      ? `Resend OTP in ${resendCooldownSeconds}s`
                      : 'Resend OTP'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* OTP Status / Error Feedback */}
          {otpMessage && !emailVerified && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] flex items-center gap-2">
              <CheckCircle className="w-4 h-4 shrink-0" />
              <span>{otpMessage}</span>
            </div>
          )}

          {otpError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] space-y-1.5">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-500/40 font-bold text-[9px]">
                    {verificationStatus === 'REJECTED' ? 'REJECTED' : 'FAILED'}
                  </span>
                  <span>{otpError}</span>
                </div>
              </div>
              {statusNotification && (
                <div className="pl-6 text-[10px] text-slate-300">
                  {statusNotification.sent
                    ? `Status notification email sent to ${statusNotification.recipient}.`
                    : statusNotification.duplicatePrevented
                    ? 'Duplicate notification prevented for this verification event.'
                    : statusNotification.skipped
                    ? 'Sign in with an authenticated account to receive Gmail status notifications.'
                    : `Status email could not be delivered: ${statusNotification.error || statusNotification.code || 'SMTP unavailable'}`}
                </div>
              )}
            </div>
          )}

          {/* Email Verified Success Indicator */}
          {emailVerified && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-emerald-300 text-xs flex items-start gap-2.5">
              <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold text-emerald-300">Email Verified Successfully (VERIFIED)</div>
                <div className="text-[11px] text-slate-300">
                  Ownership confirmed for <strong>{contactEmail.trim().toLowerCase()}</strong>
                  {verifiedAt ? ` at ${new Date(verifiedAt).toLocaleTimeString()}` : ''}.
                </div>
                {statusNotification && (
                  <div className={`text-[10px] ${statusNotification.sent ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {statusNotification.sent
                      ? `Confirmation email sent to ${statusNotification.recipient}.`
                      : statusNotification.skipped
                      ? 'Sign in with an authenticated account to receive Gmail confirmation notifications.'
                      : `Confirmation email could not be delivered (${statusNotification.code || 'SMTP error'}); email verification remains VERIFIED.`}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Modal Error */}
          {modalError && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 rounded-xl text-slate-400 hover:text-slate-200 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canRegister}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-bold transition-all shadow-md"
            >
              {registering ? 'Accrediting...' : 'Register University'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
