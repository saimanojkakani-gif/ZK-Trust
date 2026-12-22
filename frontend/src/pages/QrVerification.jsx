import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import jsQR from 'jsqr';
import {
  QrCode,
  Smartphone,
  ShieldCheck,
  CheckCircle,
  AlertCircle,
  RefreshCw,
  Copy,
  Check,
  Scan,
  Clock,
  Camera,
  CameraOff,
  Upload,
  XCircle,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useAccessibility } from '../context/AccessibilityContext';
import { apiService } from '../services/api';
import { generateAgeProof } from '../services/zkProver';
import QrCodeSvg from '../components/QrCodeSvg';
import { buildSessionQrPayloadString, parseQrPayload } from '../utils/qrPayload';

function formatCountdown(seconds) {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function QrVerification() {
  const { t } = useTranslation();
  const { notify } = useAccessibility();
  const { credentials } = useWallet();
  const [activeTab, setActiveTab] = useState('verifier'); // 'verifier' | 'wallet'

  // Verifier State
  const [credentialType, setCredentialType] = useState('AGE');
  const [minAge, setMinAge] = useState(21);
  const [committedMinAge, setCommittedMinAge] = useState(21);
  const [qrSession, setQrSession] = useState(null);
  const [pollingStatus, setPollingStatus] = useState(null);
  const [creatingSession, setCreatingSession] = useState(false);
  const [verifierError, setVerifierError] = useState(null);
  const [verifierRemainingSec, setVerifierRemainingSec] = useState(0);
  const [copiedKey, setCopiedKey] = useState(null);
  const sessionRequestSeqRef = useRef(0);

  // Wallet Scanner State
  const [scannedPayload, setScannedPayload] = useState('');
  const [loadingSession, setLoadingSession] = useState(false);
  const [parsedSession, setParsedSession] = useState(null);
  const [liveSession, setLiveSession] = useState(null);
  const [walletRemainingSec, setWalletRemainingSec] = useState(0);
  const [submittingProof, setSubmittingProof] = useState(false);
  const [rejectingSession, setRejectingSession] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [walletError, setWalletError] = useState(null);
  const [scannerStatus, setScannerStatus] = useState(null);

  // Camera Scanner State
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const fileInputRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (activeTab !== 'wallet') {
      stopCamera();
    }
    return () => stopCamera();
  }, [activeTab, stopCamera]);

  const copyToClipboard = (text, key) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Create QR Session
  const handleCreateQrSession = useCallback(async (typeOverride = credentialType, ageOverride = committedMinAge) => {
    const seq = ++sessionRequestSeqRef.current;
    try {
      setCreatingSession(true);
      setVerifierError(null);
      setPollingStatus(null);
      setQrSession(null);

      const requiredClaims =
        typeOverride === 'AGE'
          ? { minAge: ageOverride }
          : typeOverride === 'STUDENT'
          ? { enrollmentStatus: 'ENROLLED' }
          : typeOverride === 'KYC'
          ? { kycTier: 2 }
          : { livenessScore: 95.0 };

      const res = await apiService.createQrSession({
        verifierId: 'verifier:terminal-relying-party',
        verifierName: 'Secure Portal Terminal',
        credentialType: typeOverride,
        requiredClaims,
        expirySeconds: 300,
      });

      // Ignore stale responses if user changed options mid-flight
      if (seq !== sessionRequestSeqRef.current) return;

      setQrSession(res);
      setPollingStatus({ status: 'PENDING' });
      const ttl = Math.max(0, Math.round((new Date(res.expiresAt).getTime() - Date.now()) / 1000));
      setVerifierRemainingSec(ttl);
    } catch (err) {
      if (seq !== sessionRequestSeqRef.current) return;
      setVerifierError(err.response?.data?.error || err.message || 'Failed to create QR challenge.');
    } finally {
      if (seq === sessionRequestSeqRef.current) {
        setCreatingSession(false);
      }
    }
  }, [credentialType, committedMinAge]);

  useEffect(() => {
    handleCreateQrSession(credentialType, committedMinAge);
  }, [credentialType, committedMinAge, handleCreateQrSession]);

  // Verifier countdown timer
  useEffect(() => {
    if (!qrSession?.expiresAt) return undefined;
    const status = pollingStatus?.status || 'PENDING';
    if (status === 'VERIFIED' || status === 'REJECTED' || status === 'EXPIRED') return undefined;

    const timer = setInterval(() => {
      const left = Math.max(0, Math.round((new Date(qrSession.expiresAt).getTime() - Date.now()) / 1000));
      setVerifierRemainingSec(left);
      if (left === 0) {
        setPollingStatus((prev) => ({ ...(prev || {}), status: 'EXPIRED' }));
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [qrSession?.expiresAt, pollingStatus?.status]);

  // Real-time polling for Verifier display (stops on terminal status)
  useEffect(() => {
    const status = pollingStatus?.status;
    if (!qrSession?.sessionId || status === 'VERIFIED' || status === 'REJECTED' || status === 'EXPIRED') {
      return undefined;
    }

    const interval = setInterval(async () => {
      try {
        const check = await apiService.getQrSession(qrSession.sessionId);
        setPollingStatus(check);
      } catch (e) {
        if (e.response?.status === 404) {
          setVerifierError('QR session no longer exists on the server. Regenerate a fresh challenge.');
          setPollingStatus({ status: 'EXPIRED' });
        } else {
          console.warn('QR polling error:', e);
        }
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [qrSession?.sessionId, pollingStatus?.status]);

  // Wallet countdown timer for loaded challenge
  useEffect(() => {
    if (!liveSession?.expires_at) return undefined;
    if (liveSession.status !== 'PENDING' && liveSession.status !== 'SCANNED') return undefined;

    const timer = setInterval(() => {
      const left = Math.max(0, Math.round((new Date(liveSession.expires_at).getTime() - Date.now()) / 1000));
      setWalletRemainingSec(left);
      if (left === 0) {
        setLiveSession((prev) => (prev ? { ...prev, status: 'EXPIRED' } : prev));
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [liveSession?.expires_at, liveSession?.status]);

  // Parse & fetch authoritative session from backend
  const loadAndValidateQrPayload = useCallback(async (rawText, sourceLabel = 'payload') => {
    setScannedPayload(rawText);
    setSubmitResult(null);
    setWalletError(null);
    setScannerStatus(null);
    setParsedSession(null);
    setLiveSession(null);

    if (!rawText || !rawText.trim()) return;

    const parsed = parseQrPayload(rawText);
    if (!parsed.valid) {
      setWalletError(parsed.error);
      return;
    }

    const candidate = parsed.session;
    setParsedSession(candidate);

    try {
      setLoadingSession(true);
      const serverSession = await apiService.getQrSession(candidate.sessionId);

      // Verify nonce embedded in QR matches the authoritative backend session nonce
      if (candidate.nonce && serverSession.nonce && candidate.nonce.toString() !== serverSession.nonce.toString()) {
        setWalletError('Invalid QR payload: embedded nonce does not match the server session nonce.');
        setLiveSession(null);
        return;
      }

      // Check expiration / terminal states
      if (serverSession.status === 'EXPIRED' || new Date(serverSession.expires_at) < new Date()) {
        setLiveSession({ ...serverSession, status: 'EXPIRED' });
        setWalletRemainingSec(0);
        setWalletError('This QR verification session has expired. Ask the verifier to generate a new QR code.');
        return;
      }

      if (serverSession.status === 'VERIFIED') {
        setLiveSession(serverSession);
        setWalletError('This QR session has already been verified and cannot be reused (anti-replay protection).');
        return;
      }

      if (serverSession.status === 'REJECTED') {
        setLiveSession(serverSession);
        setWalletError('This QR verification session was previously rejected.');
        return;
      }

      // Mark session as SCANNED if still PENDING
      let effectiveStatus = serverSession.status;
      if (serverSession.status === 'PENDING') {
        try {
          await apiService.scanQrSession(serverSession.session_id);
          effectiveStatus = 'SCANNED';
        } catch (scanErr) {
          console.warn('Scan status update warning:', scanErr.response?.data?.error || scanErr.message);
        }
      }

      const normalized = { ...serverSession, status: effectiveStatus };
      setLiveSession(normalized);
      setWalletRemainingSec(Math.max(0, Math.round((new Date(serverSession.expires_at).getTime() - Date.now()) / 1000)));
      setScannerStatus(`Decoded from ${sourceLabel} and validated against backend session.`);
    } catch (err) {
      if (err.response?.status === 404) {
        setWalletError('Invalid QR session: Session ID not found on the server.');
      } else {
        setWalletError(err.response?.data?.error || err.message || 'Failed to validate QR session with server.');
      }
    } finally {
      setLoadingSession(false);
    }
  }, []);

  // Quick load current verifier QR into Wallet Scanner
  const handleSimulateScan = () => {
    if (!qrSession) return;
    const safePayloadStr = buildSessionQrPayloadString(qrSession);
    if (!safePayloadStr) {
      setVerifierError('Cannot open scanner: invalid QR session payload.');
      return;
    }
    setActiveTab('wallet');
    loadAndValidateQrPayload(safePayloadStr, 'Verifier Terminal');
  };

  // Start real camera QR scanning with jsQR
  const handleStartCamera = async () => {
    setCameraError(null);
    setWalletError(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera access is not supported in this browser or context (requires HTTPS or localhost). Use "Upload QR Image" or paste the payload instead.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);

      setTimeout(() => {
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        videoRef.current.play().catch(() => {});

        const scanFrame = () => {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          if (!video || !canvas || !streamRef.current) return;

          if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const code = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'attemptBoth',
            });

            if (code?.data) {
              stopCamera();
              loadAndValidateQrPayload(code.data, 'live camera QR');
              return;
            }
          }

          rafRef.current = requestAnimationFrame(scanFrame);
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      }, 50);
    } catch (err) {
      stopCamera();
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access or use "Upload QR Image" below.'
          : `Could not start camera: ${err.message}. You can upload a QR image or paste the payload below.`
      );
    }
  };

  // Decode uploaded QR image file using jsQR
  const handleFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError(null);
    setWalletError(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width || 600;
        canvas.height = img.height || 600;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });

        if (decoded?.data) {
          loadAndValidateQrPayload(decoded.data, `image "${file.name}"`);
        } else {
          setWalletError(`No readable QR code detected in "${file.name}". Ensure the full QR code and white quiet margin are visible.`);
        }
      };
      img.onerror = () => {
        setWalletError(`Could not load "${file.name}" as an image.`);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Find matching credential in wallet for the active challenge
  const matchingItem = liveSession
    ? credentials.find(
        (c) =>
          (liveSession.credential_type === 'AGE' &&
            (c.credential.credentialType === 'AGE' || !c.credential.credentialType)) ||
          c.credential.credentialType === liveSession.credential_type
      )
    : null;

  // Wallet submits proof to session
  const handleSubmitProof = async () => {
    if (!liveSession) return;

    if (liveSession.status !== 'PENDING' && liveSession.status !== 'SCANNED') {
      setWalletError(`Cannot submit proof: session status is ${liveSession.status}.`);
      return;
    }

    if (new Date(liveSession.expires_at) < new Date()) {
      setLiveSession((prev) => (prev ? { ...prev, status: 'EXPIRED' } : prev));
      setWalletError('Cannot submit: this QR session has expired.');
      return;
    }

    if (!matchingItem) {
      setWalletError(
        `No ${liveSession.credential_type} credential found in your wallet to fulfill this challenge.`
      );
      return;
    }

    if (matchingItem.credential.status === 'REVOKED') {
      setWalletError('Cannot submit: This credential has been revoked by the issuer.');
      return;
    }

    if (matchingItem.credential.expiresAt && new Date(matchingItem.credential.expiresAt) < new Date()) {
      setWalletError('Cannot submit: This credential has expired.');
      return;
    }

    try {
      setSubmittingProof(true);
      setWalletError(null);

      const requiredClaims =
        typeof liveSession.required_claims === 'string'
          ? JSON.parse(liveSession.required_claims)
          : liveSession.required_claims || {};

      let proof = undefined;
      let publicSignals = undefined;

      if (
        liveSession.credential_type === 'AGE' &&
        matchingItem.privateData?.age !== undefined &&
        matchingItem.privateData?.secret !== undefined &&
        typeof window !== 'undefined' &&
        window.snarkjs
      ) {
        const minAgeRequired = parseInt(requiredClaims.minAge ?? 18, 10);
        const zkResult = await generateAgeProof({
          privateAge: matchingItem.privateData.age,
          privateSecret: matchingItem.privateData.secret,
          publicCommitment: matchingItem.credential.commitment,
          minAge: minAgeRequired,
          nonce: liveSession.nonce,
        });
        proof = zkResult.proof;
        publicSignals = zkResult.publicSignals;
      }

      const payload = {
        proof,
        publicSignals,
        credentialPayload: {
          credentialId: matchingItem.credential.credentialId,
          issuerId: matchingItem.credential.issuerId,
          commitment: matchingItem.credential.commitment,
          issuedAt: matchingItem.credential.issuedAt,
          expiresAt: matchingItem.credential.expiresAt,
        },
        issuerSignature: matchingItem.credential.issuerSignature,
        disclosedClaims: requiredClaims,
      };

      const res = await apiService.submitQrProof(liveSession.session_id, payload);
      setSubmitResult(res);
      setLiveSession((prev) => (prev ? { ...prev, status: 'VERIFIED', result_payload: res.result } : prev));
      notify({
        type: 'success',
        message: t('accessibility.voiceMessages.verificationSuccess'),
        voiceText: t('accessibility.voiceMessages.verificationSuccess'),
      });
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to submit proof to session.';
      setWalletError(msg);
      notify({
        type: 'error',
        message: msg,
        voiceText: t('accessibility.voiceMessages.verificationFailed'),
      });
    } finally {
      setSubmittingProof(false);
    }
  };

  // Wallet declines / rejects session consent
  const handleRejectSession = async () => {
    if (!liveSession) return;
    try {
      setRejectingSession(true);
      setWalletError(null);
      await apiService.rejectQrSession(liveSession.session_id, {
        reason: 'User declined QR verification request',
        credentialId: matchingItem?.credential?.credentialId,
      });
      setLiveSession((prev) => (prev ? { ...prev, status: 'REJECTED' } : prev));
      setScannerStatus('Verification request declined and logged.');
    } catch (err) {
      setWalletError(err.response?.data?.error || err.message || 'Failed to reject QR session.');
    } finally {
      setRejectingSession(false);
    }
  };

  const sessionQrString = buildSessionQrPayloadString(qrSession);
  const verifierStatus = pollingStatus?.status || 'PENDING';
  const sessionIsActive = verifierStatus === 'PENDING' || verifierStatus === 'SCANNED';
  const walletCanAct =
    liveSession &&
    (liveSession.status === 'PENDING' || liveSession.status === 'SCANNED') &&
    walletRemainingSec > 0;
  const ttlPercent = qrSession?.expirySeconds
    ? Math.min(100, Math.max(0, (verifierRemainingSec / qrSession.expirySeconds) * 100))
    : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-950/40 via-cyan-950/30 to-slate-900 border border-blue-500/20 p-8 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-400 border border-blue-500/30">
              <QrCode className="w-3.5 h-3.5" />
              <span>Feature 4 • Standards-Compliant QR Handshake</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight break-words">
              {t('qr.title')}
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-2xl break-words">
              {t('qr.subtitle')}
            </p>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center bg-slate-950 p-1.5 rounded-xl border border-slate-800 shrink-0">
            <button
              onClick={() => setActiveTab('verifier')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === 'verifier'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <QrCode className="w-4 h-4" />
              <span>Verifier Terminal</span>
            </button>
            <button
              onClick={() => setActiveTab('wallet')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === 'wallet'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              <span>Wallet Scanner</span>
            </button>
          </div>
        </div>
      </div>

      {activeTab === 'verifier' ? (
        /* ================= TAB 1: VERIFIER DISPLAY ================= */
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Controls */}
          <div className="lg:col-span-1 space-y-6">
            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-6 space-y-5">
              <h2 className="text-base font-bold text-slate-200 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-blue-400" />
                <span>Configure Challenge</span>
              </h2>

              <div className="space-y-3">
                <label className="text-xs text-slate-400 font-semibold uppercase block">
                  Required Credential Type:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {['AGE', 'STUDENT', 'KYC', 'HUMAN'].map((t) => (
                    <button
                      key={t}
                      onClick={() => setCredentialType(t)}
                      className={`p-2.5 rounded-xl text-xs font-bold border transition-all ${
                        credentialType === t
                          ? 'bg-blue-500/20 border-blue-500/60 text-blue-300'
                          : 'bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                {credentialType === 'AGE' && (
                  <div className="pt-3 border-t border-slate-800 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-400">Minimum Age</span>
                      <span className="font-bold text-blue-300">{minAge}+</span>
                    </div>
                    <input
                      type="range"
                      min="18"
                      max="65"
                      value={minAge}
                      onChange={(e) => setMinAge(parseInt(e.target.value, 10))}
                      onMouseUp={() => setCommittedMinAge(minAge)}
                      onTouchEnd={() => setCommittedMinAge(minAge)}
                      onKeyUp={() => setCommittedMinAge(minAge)}
                      className="w-full accent-blue-400"
                    />
                  </div>
                )}
              </div>

              {verifierError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{verifierError}</span>
                </div>
              )}

              <button
                onClick={() => handleCreateQrSession(credentialType, minAge)}
                disabled={creatingSession}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-bold flex items-center justify-center gap-2 transition-all"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${creatingSession ? 'animate-spin' : ''}`} />
                <span>{creatingSession ? 'Generating...' : 'Regenerate Fresh Nonce'}</span>
              </button>

              {qrSession && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => copyToClipboard(sessionQrString, 'payload')}
                    className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                  >
                    {copiedKey === 'payload' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'payload' ? 'Copied' : 'Copy JSON'}</span>
                  </button>
                  <button
                    onClick={() => copyToClipboard(qrSession.qrDeepLink, 'deeplink')}
                    className="py-2 px-3 rounded-xl bg-slate-950 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-semibold flex items-center justify-center gap-1.5"
                  >
                    {copiedKey === 'deeplink' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'deeplink' ? 'Copied' : 'Copy Link'}</span>
                  </button>
                </div>
              )}

              <button
                onClick={handleSimulateScan}
                disabled={!qrSession || creatingSession || verifierStatus === 'EXPIRED'}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-500 hover:to-cyan-500 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md"
              >
                <Smartphone className="w-4 h-4" />
                <span>Open in Wallet Scanner &rarr;</span>
              </button>
            </div>
          </div>

          {/* QR Display & Real-Time Status */}
          <div className="lg:col-span-2 space-y-6">
            <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-8 flex flex-col items-center text-center space-y-6">
              {creatingSession ? (
                <div className="py-24 flex flex-col items-center gap-3 text-slate-400 text-xs">
                  <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-400 rounded-full animate-spin" />
                  <span>Creating cryptographic verification challenge...</span>
                </div>
              ) : qrSession && sessionQrString ? (
                <>
                  <div className={`${verifierStatus === 'EXPIRED' ? 'opacity-40 grayscale' : ''} transition-all`}>
                    <QrCodeSvg
                      value={sessionQrString}
                      size={256}
                      title={`ZK-Trust Challenge ${qrSession.sessionId}`}
                    />
                  </div>

                  {/* Countdown Progress */}
                  {sessionIsActive && (
                    <div className="w-full max-w-xs space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          <span>Challenge TTL</span>
                        </span>
                        <span
                          className={`font-bold ${
                            verifierRemainingSec > 60
                              ? 'text-emerald-400'
                              : verifierRemainingSec > 0
                              ? 'text-amber-400'
                              : 'text-rose-400'
                          }`}
                        >
                          {formatCountdown(verifierRemainingSec)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-1000 ${
                            verifierRemainingSec > 60 ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${ttlPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border border-slate-700 bg-slate-950">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          verifierStatus === 'VERIFIED'
                            ? 'bg-emerald-400'
                            : verifierStatus === 'SCANNED'
                            ? 'bg-amber-400 animate-ping'
                            : verifierStatus === 'EXPIRED' || verifierStatus === 'REJECTED'
                            ? 'bg-rose-400'
                            : 'bg-blue-400 animate-ping'
                        }`}
                      />
                      <span className="text-slate-300">
                        Live Status:{' '}
                        <span
                          className={`uppercase font-extrabold ${
                            verifierStatus === 'VERIFIED'
                              ? 'text-emerald-400'
                              : verifierStatus === 'SCANNED'
                              ? 'text-amber-400'
                              : verifierStatus === 'EXPIRED' || verifierStatus === 'REJECTED'
                              ? 'text-rose-400'
                              : 'text-blue-400'
                          }`}
                        >
                          {verifierStatus}
                        </span>
                      </span>
                    </div>
                    <p className="text-[11px] font-mono text-slate-500">
                      Session: {qrSession.sessionId}
                    </p>
                    <p className="text-xs text-slate-400 max-w-md">
                      Scan this standards-compliant QR code with your phone or Wallet Scanner. It encodes only the
                      session challenge metadata and single-use nonce—no personal data.
                    </p>
                  </div>

                  {verifierStatus === 'EXPIRED' && (
                    <div className="w-full p-4 rounded-2xl bg-rose-950/30 border border-rose-500/40 text-rose-300 text-xs flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-left">
                        <Clock className="w-4 h-4 shrink-0 text-rose-400" />
                        <span>This QR challenge has expired. Generate a fresh nonce to continue.</span>
                      </div>
                      <button
                        onClick={() => handleCreateQrSession(credentialType, minAge)}
                        className="px-3 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 border border-rose-500/40 font-bold whitespace-nowrap"
                      >
                        New QR
                      </button>
                    </div>
                  )}

                  {verifierStatus === 'REJECTED' && (
                    <div className="w-full p-4 rounded-2xl bg-rose-950/30 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2 text-left">
                      <XCircle className="w-5 h-5 shrink-0 text-rose-400" />
                      <span>
                        Challenge declined: {pollingStatus?.result_payload?.reason || pollingStatus?.result_payload?.error || 'User rejected verification request.'}
                      </span>
                    </div>
                  )}

                  {verifierStatus === 'VERIFIED' && (
                    <div className="w-full p-5 rounded-2xl bg-emerald-950/40 border border-emerald-500/50 space-y-3 text-left animate-in fade-in">
                      <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                        <CheckCircle className="w-5 h-5 text-emerald-400" />
                        <span>Terminal Verified! Entry Permitted.</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                        <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                          <span className="text-slate-500 block text-[10px] uppercase font-sans">Type</span>
                          <span className="text-slate-200">{pollingStatus.result_payload?.credentialType}</span>
                        </div>
                        <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                          <span className="text-slate-500 block text-[10px] uppercase font-sans">Security</span>
                          <span className="text-emerald-400 font-bold">ANTI-REPLAY OK</span>
                        </div>
                        <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                          <span className="text-slate-500 block text-[10px] uppercase font-sans">Revocation</span>
                          <span className="text-emerald-400 font-bold">ACTIVE</span>
                        </div>
                        <div className="p-2.5 bg-slate-900 rounded border border-slate-800">
                          <span className="text-slate-500 block text-[10px] uppercase font-sans">Data Leaked</span>
                          <span className="text-cyan-400 font-bold">0 BYTES</span>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-20 space-y-3 text-center">
                  <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
                  <p className="text-slate-400 text-xs">{verifierError || 'No QR session available.'}</p>
                  <button
                    onClick={() => handleCreateQrSession(credentialType, minAge)}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ================= TAB 2: WALLET SCANNER ================= */
        <div className="max-w-2xl mx-auto space-y-6">
          <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-8 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-bold text-slate-200 flex items-center gap-2">
                <Scan className="w-5 h-5 text-blue-400" />
                <span>Camera, Image & Payload Scanner</span>
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cameraActive ? stopCamera : handleStartCamera}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-all ${
                    cameraActive
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : 'bg-blue-500/20 text-blue-300 border-blue-500/40 hover:bg-blue-500/30'
                  }`}
                >
                  {cameraActive ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>{cameraActive ? 'Stop Camera' : 'Scan Camera'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-700"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload QR Image</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </div>
            </div>

            {/* Live Camera Preview */}
            {cameraActive && (
              <div className="relative rounded-2xl overflow-hidden bg-black border border-blue-500/40">
                <video ref={videoRef} className="w-full max-h-72 object-cover" muted />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-44 h-44 border-2 border-cyan-400/80 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                </div>
                <div className="absolute bottom-3 left-0 right-0 text-center text-[11px] font-semibold text-white bg-black/50 py-1">
                  Point camera at a ZK-Trust QR code (decoding with jsQR)...
                </div>
              </div>
            )}

            {cameraError && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            <div className="space-y-2">
              <label className="text-xs text-slate-400 font-medium block">
                QR Payload JSON or Deep Link (<code className="text-slate-300">zktrust://verify?...</code>):
              </label>
              <textarea
                rows={3}
                value={scannedPayload}
                onChange={(e) => setScannedPayload(e.target.value)}
                placeholder="Paste raw zktrust:// deep link or session JSON payload here..."
                className="w-full p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => loadAndValidateQrPayload(scannedPayload, 'pasted payload')}
                disabled={loadingSession || !scannedPayload.trim()}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 text-xs font-bold border border-slate-700"
              >
                {loadingSession ? 'Validating Session...' : 'Validate & Load Challenge'}
              </button>
            </div>

            {scannerStatus && (
              <div className="p-3 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-300 text-xs flex items-center gap-2">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{scannerStatus}</span>
              </div>
            )}

            {liveSession && (
              <div className="p-5 rounded-2xl bg-slate-950 border border-blue-500/30 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-blue-400 uppercase tracking-wide">
                    Challenge Request Detected
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                      liveSession.status === 'VERIFIED'
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                        : liveSession.status === 'EXPIRED' || liveSession.status === 'REJECTED'
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {liveSession.status}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 font-mono">
                  <div>
                    <span className="text-slate-500 text-[10px] block font-sans">Verifier</span>
                    <span className="text-slate-200">{liveSession.verifier_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block font-sans">Required Type</span>
                    <span className="text-cyan-400 font-bold">{liveSession.credential_type}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block font-sans">Required Claims</span>
                    <span className="text-slate-300 break-all">
                      {JSON.stringify(liveSession.required_claims || {})}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 text-[10px] block font-sans">Expires In</span>
                    <span className={walletRemainingSec > 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>
                      {walletRemainingSec > 0 ? formatCountdown(walletRemainingSec) : 'EXPIRED'}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 text-slate-400 text-[11px] flex flex-wrap justify-between gap-2">
                  <span>
                    Nonce: <span className="font-mono text-slate-300">{String(liveSession.nonce || '').slice(0, 18)}...</span>
                  </span>
                  <span>
                    Wallet Match:{' '}
                    {matchingItem ? (
                      <span className="text-emerald-400 font-semibold">
                        {matchingItem.credential.credentialType || 'AGE'} ({matchingItem.credential.status})
                      </span>
                    ) : (
                      <span className="text-rose-400 font-semibold">None Found</span>
                    )}
                  </span>
                </div>

                {liveSession.credential_type !== 'AGE' && (
                  <p className="text-[10px] text-slate-500 pt-1">
                    Note: Non-AGE credentials verify issuer Ed25519 signature, revocation status, and session nonce binding.
                  </p>
                )}
              </div>
            )}

            {!liveSession && parsedSession && loadingSession && (
              <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-slate-400 text-xs flex items-center gap-2">
                <div className="w-4 h-4 border-2 border-blue-500/30 border-t-blue-400 rounded-full animate-spin" />
                <span>Checking session status and anti-replay nonce with backend...</span>
              </div>
            )}

            {walletError && (
              <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-start gap-3 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{walletError}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={handleRejectSession}
                disabled={rejectingSession || submittingProof || !walletCanAct}
                className="sm:w-1/3 py-3.5 px-4 rounded-xl bg-slate-800 hover:bg-rose-950/60 disabled:opacity-40 text-slate-200 hover:text-rose-300 border border-slate-700 hover:border-rose-500/40 font-bold text-xs transition-all flex items-center justify-center gap-2"
              >
                <XCircle className="w-4 h-4" />
                <span>{rejectingSession ? 'Declining...' : 'Decline Request'}</span>
              </button>

              <button
                onClick={handleSubmitProof}
                disabled={submittingProof || rejectingSession || !walletCanAct || !matchingItem}
                className="flex-1 py-3.5 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 text-white font-bold text-sm transition-all shadow-lg flex items-center justify-center gap-2"
              >
                {submittingProof ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>
                      {liveSession?.credential_type === 'AGE'
                        ? 'Computing Proof & Submitting...'
                        : 'Submitting Verified Presentation...'}
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Authorize & Submit Proof</span>
                  </>
                )}
              </button>
            </div>

            {submitResult && (
              <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-3 text-emerald-300 text-xs">
                <CheckCircle className="w-4 h-4 shrink-0" />
                <span>{submitResult.message} Terminal has been unlocked.</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
