import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ShieldCheck,
  Eye,
  EyeOff,
  KeyRound,
  Trash2,
  FileCheck,
  Clock,
  Fingerprint,
  AlertCircle,
  ExternalLink,
  Sparkles,
  CheckCircle2,
  XCircle,
  GraduationCap,
  FileCheck2,
  UserCheck,
  QrCode,
  RefreshCw,
  Copy,
  Check,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { useAccessibility } from '../context/AccessibilityContext';
import { apiService } from '../services/api';
import QrCodeSvg from '../components/QrCodeSvg';
import { buildCredentialQrPayload } from '../utils/qrPayload';
import { getEffectiveCredentialStatus, getRemainingValidityInfo } from '../utils/walletStore';

export default function WalletPage() {
  const { t } = useTranslation();
  const { notify } = useAccessibility();
  const {
    credentials,
    activeCredentialId,
    setActiveCredentialId,
    removeCredential,
    updateCredentialStatus,
    syncWalletRevocations,
    walletError,
    setWalletError,
    clearWallet,
  } = useWallet();

  const [filterType, setFilterType] = useState('ALL');
  const [showPrivateDetails, setShowPrivateDetails] = useState(false);
  const [qrModalCred, setQrModalCred] = useState(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [requestingRenewalId, setRequestingRenewalId] = useState(null);
  const [statusMessage, setStatusMessage] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  // Filtered credentials list
  const filteredCredentials = credentials.filter((item) => {
    if (filterType === 'ALL') return true;
    const type = item.credential.credentialType || 'AGE';
    return type === filterType;
  });

  const activeItem =
    credentials.find((c) => c.credential.credentialId === activeCredentialId) ||
    credentials[0] ||
    null;

  // Check live revocation status for active credential
  const handleCheckStatus = async (credentialId) => {
    try {
      setCheckingStatus(true);
      setStatusMessage(null);
      setStatusError(null);
      const res = await apiService.getRevocationStatus(credentialId);
      updateCredentialStatus(credentialId, res.status, res.revocationDetails);
      const msg = `Status synced: ${res.status}${res.isRevoked ? ` (Reason: ${res.revocationDetails?.reason})` : ''}`;
      setStatusMessage(msg);
      notify({
        type: res.isRevoked ? 'warning' : 'success',
        message: msg,
        voiceText: res.isRevoked
          ? t('accessibility.voiceMessages.credentialRevoked')
          : t('accessibility.voiceMessages.statusSynced'),
      });
    } catch (err) {
      const errMsg = err.response?.data?.error || err.message || 'Status check failed.';
      setStatusError(errMsg);
      notify({ type: 'error', message: errMsg });
    } finally {
      setCheckingStatus(false);
    }
  };

  // Sync statuses for all stored wallet credentials
  const handleSyncAllStatuses = async () => {
    try {
      setSyncingAll(true);
      setStatusMessage(null);
      setStatusError(null);
      const res = await syncWalletRevocations();
      if (res.error) {
        setStatusError(res.error);
        notify({ type: 'error', message: res.error });
      } else {
        const msg = `Synchronized status for ${res.synced} credential${res.synced === 1 ? '' : 's'}.`;
        setStatusMessage(msg);
        notify({
          type: 'success',
          message: msg,
          voiceText: t('accessibility.voiceMessages.statusSynced'),
        });
      }
    } finally {
      setSyncingAll(false);
    }
  };

  const handleRequestRenewal = async (credentialId) => {
    try {
      setRequestingRenewalId(credentialId);
      setStatusMessage(null);
      setStatusError(null);
      const res = await apiService.requestCredentialRenewal({
        credentialId,
        reason: 'Holder requested renewal from digital wallet',
      });
      const msg = res.message || 'Renewal request submitted to the authorized issuer.';
      setStatusMessage(msg);
      notify({ type: 'success', message: msg });
    } catch (err) {
      const errMsg = err.response?.data?.error || err.message || 'Renewal request failed.';
      setStatusError(errMsg);
      notify({ type: 'error', message: errMsg });
    } finally {
      setRequestingRenewalId(null);
    }
  };

  const handleRemoveSingle = (credentialId) => {
    if (!window.confirm('Remove this credential from your local browser wallet?')) return;
    removeCredential(credentialId);
    const msg = t('accessibility.voiceMessages.credentialRemoved');
    setStatusMessage(msg);
    notify({ type: 'info', message: msg, voiceText: msg });
    setStatusError(null);
  };

  const copyToClipboard = (text, id) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-cyan-950/40 to-slate-900 border border-cyan-500/20 p-8 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('wallet.badge')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight break-words">
              {t('wallet.title')}
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-2xl break-words">
              {t('wallet.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0 self-start md:self-auto">
            <Link
              to="/issuer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs sm:text-sm transition-all shadow-lg shadow-cyan-950"
            >
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('wallet.issueNew')}</span>
            </Link>
            {credentials.length > 0 && (
              <button
                type="button"
                onClick={handleSyncAllStatuses}
                disabled={syncingAll}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
                title={t('wallet.syncAll')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>{syncingAll ? t('wallet.syncing') : t('wallet.syncAll')}</span>
              </button>
            )}
            {credentials.length > 0 && (
              <button
                type="button"
                onClick={clearWallet}
                aria-label={t('wallet.clearWallet')}
                className="p-2.5 rounded-xl bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 transition-colors"
                title={t('wallet.clearWallet')}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {(walletError || statusError) && (
        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-between gap-3 text-rose-300 text-xs">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{walletError || statusError}</span>
          </div>
          <button
            onClick={() => {
              setStatusError(null);
              setWalletError(null);
            }}
            className="text-slate-400 hover:text-white"
          >
            &times;
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="p-4 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-between text-cyan-300 text-xs">
          <span>{statusMessage}</span>
          <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-white">
            &times;
          </button>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-3 overflow-x-auto">
        {[
          { id: 'ALL', label: `All Credentials (${credentials.length})` },
          { id: 'STUDENT', label: 'Student IDs' },
          { id: 'AGE', label: 'Age & Citizen' },
          { id: 'KYC', label: 'KYC Proofs' },
          { id: 'HUMAN', label: 'Proof of Human' },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilterType(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
              filterType === tab.id
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 shadow-sm'
                : 'text-slate-400 hover:text-slate-200 bg-slate-950/60 border border-slate-800/80'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Credentials List & Details Grid */}
      {filteredCredentials.length === 0 ? (
        <div className="p-12 rounded-2xl bg-slate-900/60 border border-dashed border-slate-800 text-center space-y-4">
          <Fingerprint className="w-12 h-12 text-slate-600 mx-auto" />
          <div className="space-y-1">
            <h3 className="text-base font-bold text-slate-300">No credentials found</h3>
            <p className="text-xs text-slate-500">
              {filterType === 'ALL'
                ? 'Your wallet is currently empty. Visit the Issuer Portal to mint your first credential.'
                : `No credentials matching filter "${filterType}".`}
            </p>
          </div>
          <Link
            to="/issuer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs"
          >
            <span>Mint Credentials</span>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Left Column: Credentials Selector Cards */}
          <div className="lg:col-span-1 space-y-3">
            {filteredCredentials.map((item) => {
              const cred = item.credential;
              const type = cred.credentialType || 'AGE';
              const isSelected = cred.credentialId === (activeItem?.credential?.credentialId);
              const effectiveStatus = getEffectiveCredentialStatus(cred);
              const validity = getRemainingValidityInfo(cred.expiresAt);
              const isBadStatus = effectiveStatus === 'REVOKED' || effectiveStatus === 'EXPIRED';
              const isExpiringSoon = effectiveStatus === 'ACTIVE' && validity.isExpiringSoon;
              const badgeLabel = isExpiringSoon ? 'EXPIRING SOON' : effectiveStatus;

              return (
                <div
                  key={cred.credentialId}
                  onClick={() => setActiveCredentialId(cred.credentialId)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-all ${
                    isSelected
                      ? 'bg-cyan-500/10 border-cyan-500/50 shadow-lg shadow-cyan-950'
                      : 'bg-slate-900/80 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-cyan-400 border border-slate-700">
                      {type}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        isBadStatus
                          ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                          : isExpiringSoon
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                      }`}
                    >
                      {badgeLabel}
                    </span>
                  </div>

                  <div className="text-xs font-bold text-slate-200">
                    {type === 'STUDENT'
                      ? cred.collegeName || item.privateData?.collegeName || 'Student Credential'
                      : type === 'KYC'
                      ? `KYC Tier ${cred.kycTier || item.privateData?.kycTier || 1}`
                      : type === 'HUMAN'
                      ? `Verified Human Credential`
                      : 'Age Verification Credential'}
                  </div>

                  <div className="text-[10px] text-slate-500 truncate mt-1">
                    Issuer: {cred.issuerId}
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                    Exp: {cred.expiresAt ? new Date(cred.expiresAt).toLocaleDateString() : 'N/A'} • {validity.label}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Active Credential Deep Inspector */}
          {activeItem && (
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-white">
                        {activeItem.credential.credentialType || 'AGE'} Credential
                      </h2>
                      {(() => {
                        const activeStatus = getEffectiveCredentialStatus(activeItem.credential);
                        const validity = getRemainingValidityInfo(activeItem.credential.expiresAt);
                        const isExpiringSoon = activeStatus === 'ACTIVE' && validity.isExpiringSoon;
                        const label = isExpiringSoon ? 'EXPIRING SOON' : activeStatus;
                        return (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              activeStatus === 'REVOKED' || activeStatus === 'EXPIRED'
                                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30'
                                : isExpiringSoon
                                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            }`}
                          >
                            {label}
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-slate-400 font-mono mt-0.5">
                      {activeItem.credential.credentialId}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => handleCheckStatus(activeItem.credential.credentialId)}
                      disabled={checkingStatus}
                      className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-slate-700"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                      <span>Check Revocation</span>
                    </button>
                    {getEffectiveCredentialStatus(activeItem.credential) !== 'REVOKED' && (
                      <button
                        type="button"
                        onClick={() => handleRequestRenewal(activeItem.credential.credentialId)}
                        disabled={requestingRenewalId === activeItem.credential.credentialId}
                        className="px-3 py-1.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 disabled:opacity-50 text-amber-300 text-xs font-semibold flex items-center gap-1.5 transition-colors border border-amber-500/40"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>
                          {requestingRenewalId === activeItem.credential.credentialId
                            ? 'Requesting...'
                            : 'Request Renewal'}
                        </span>
                      </button>
                    )}
                    <button
                      onClick={() => setQrModalCred(activeItem.credential)}
                      className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                      <span>Export QR</span>
                    </button>
                    <button
                      onClick={() => handleRemoveSingle(activeItem.credential.credentialId)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-rose-950 text-slate-400 hover:text-rose-300 text-xs font-semibold flex items-center gap-1 transition-colors border border-slate-700 hover:border-rose-500/40"
                      title="Remove credential from wallet"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                {/* Public On-Chain & Issuer Metadata */}
                <div className="space-y-3 font-mono text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                      <span className="text-slate-500 text-[10px] uppercase font-sans block">Issuer Authority</span>
                      <span className="text-slate-200 truncate block">{activeItem.credential.issuerId}</span>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                      <span className="text-slate-500 text-[10px] uppercase font-sans block">Issued Date</span>
                      <span className="text-slate-200 block">
                        {activeItem.credential.issuedAt
                          ? new Date(activeItem.credential.issuedAt).toLocaleString()
                          : 'N/A'}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                      <span className="text-slate-500 text-[10px] uppercase font-sans block">Expiration Date</span>
                      <span className="text-slate-200 block">
                        {activeItem.credential.expiresAt
                          ? new Date(activeItem.credential.expiresAt).toLocaleString()
                          : 'N/A'}
                      </span>
                    </div>
                    <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                      <span className="text-slate-500 text-[10px] uppercase font-sans block">Remaining Validity</span>
                      {(() => {
                        const validity = getRemainingValidityInfo(activeItem.credential.expiresAt);
                        const color = validity.isExpired
                          ? 'text-rose-400'
                          : validity.isExpiringSoon
                          ? 'text-amber-300'
                          : 'text-emerald-400';
                        return <span className={`font-bold block ${color}`}>{validity.label}</span>;
                      })()}
                    </div>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <div className="flex justify-between items-center text-slate-500 text-[10px] uppercase font-sans mb-1">
                      <span>Cryptographic Poseidon Commitment</span>
                      <button
                        onClick={() => copyToClipboard(activeItem.credential.commitment, 'comm')}
                        className="text-cyan-400 hover:text-cyan-300"
                      >
                        {copiedKey === 'comm' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <span className="text-cyan-300 break-all">{activeItem.credential.commitment}</span>
                  </div>

                  <div className="p-3 bg-slate-950 rounded-xl border border-slate-800">
                    <div className="flex justify-between items-center text-slate-500 text-[10px] uppercase font-sans mb-1">
                      <span>Issuer Ed25519 Signature</span>
                      <button
                        onClick={() => copyToClipboard(activeItem.credential.issuerSignature, 'sig')}
                        className="text-cyan-400 hover:text-cyan-300"
                      >
                        {copiedKey === 'sig' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <span className="text-slate-400 break-all">{activeItem.credential.issuerSignature}</span>
                  </div>
                </div>

                {/* Private Witness Inspector */}
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-amber-400" />
                      <span className="text-xs font-bold text-slate-200">Private Witness Vault</span>
                      <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        CLIENT ONLY
                      </span>
                    </div>
                    <button
                      onClick={() => setShowPrivateDetails(!showPrivateDetails)}
                      className="text-xs text-slate-400 hover:text-white flex items-center gap-1"
                    >
                      {showPrivateDetails ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{showPrivateDetails ? 'Hide Private Secrets' : 'Reveal Witness Secrets'}</span>
                    </button>
                  </div>

                  {showPrivateDetails ? (
                    <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20 font-mono text-xs space-y-2 text-slate-300">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Full Name:</span>
                        <span className="text-amber-200 font-bold">{activeItem.privateData?.fullName}</span>
                      </div>
                      {activeItem.privateData?.age && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Genuine Age:</span>
                          <span className="text-amber-200 font-bold">{activeItem.privateData.age} years</span>
                        </div>
                      )}
                      {activeItem.privateData?.dateOfBirth && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Date of Birth:</span>
                          <span className="text-amber-200 font-bold">{activeItem.privateData.dateOfBirth}</span>
                        </div>
                      )}
                      <div className="pt-2 border-t border-slate-800">
                        <span className="text-slate-500 text-[10px] block">BN254 Field Secret Salt:</span>
                        <span className="text-amber-300 break-all">{activeItem.privateData?.secret}</span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Private witness values are hidden by default. Click "Reveal Witness Secrets" above to inspect the
                      salt and secret. Demo notice: localStorage is unencrypted plaintext in this prototype—avoid storing
                      real personal data and clear wallet storage on shared devices.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* QR Code Export Modal */}
      {qrModalCred && (() => {
        const exportPayloadObj = buildCredentialQrPayload(qrModalCred);
        const exportPayloadStr = JSON.stringify(exportPayloadObj);
        const isExpired = qrModalCred.expiresAt && new Date(qrModalCred.expiresAt) < new Date();
        const isRevoked = qrModalCred.status === 'REVOKED';

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
            <div className="w-full max-w-sm bg-slate-900 rounded-2xl border border-cyan-500/30 p-6 space-y-4 text-center shadow-2xl">
              <div>
                <h3 className="font-bold text-white text-base">Export Credential QR</h3>
                <p className="text-xs text-slate-400 font-mono truncate mt-0.5">{qrModalCred.credentialId}</p>
              </div>

              {(isRevoked || isExpired) && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px] flex items-center justify-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {isRevoked
                      ? 'Warning: This credential is REVOKED and will be rejected by verifiers.'
                      : 'Warning: This credential has EXPIRED.'}
                  </span>
                </div>
              )}

              <div className="flex justify-center">
                <QrCodeSvg
                  value={exportPayloadStr}
                  size={230}
                  title={`ZK-Trust Credential ${qrModalCred.credentialId}`}
                />
              </div>

              <div className="text-left p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-[11px]">
                <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wide">
                  Privacy-Minimal Public Payload
                </div>
                <p className="text-slate-400 leading-relaxed">
                  Encodes only protocol version, credential ID, type, issuer ID, Poseidon commitment, issued/expiry
                  timestamps, and Ed25519 signature.
                </p>
                <p className="text-slate-500">
                  Excludes DOB, exact age, student ID, full name, and secret salt.
                </p>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => copyToClipboard(exportPayloadStr, 'qr_export')}
                  className="flex-1 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/30 text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  {copiedKey === 'qr_export' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'qr_export' ? 'Copied' : 'Copy Payload'}</span>
                </button>
                <button
                  onClick={() => setQrModalCred(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
