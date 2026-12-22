import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Landmark,
  ShieldCheck,
  ShieldAlert,
  KeyRound,
  FilePlus2,
  RefreshCw,
  Building2,
  Link2,
  History,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiService } from '../../services/api';
import { useAccessibility } from '../../context/AccessibilityContext';

export default function IssuerDashboardHome({ mode = 'dashboard' }) {
  const { notify } = useAccessibility();
  const [issuers, setIssuers] = useState([]);
  const [selectedIssuerId, setSelectedIssuerId] = useState('');
  const [credentials, setCredentials] = useState([]);
  const [revocations, setRevocations] = useState([]);
  const [renewalRequests, setRenewalRequests] = useState([]);
  const [orgs, setOrgs] = useState([]);
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [rotating, setRotating] = useState(false);
  const [resolvingId, setResolvingId] = useState(null);
  const [error, setError] = useState(null);

  const loadData = async (issuerIdOverride = null) => {
    setLoading(true);
    setError(null);
    try {
      const [issRes, credRes, revRes, orgRes, renRes] = await Promise.all([
        apiService.getIssuers(),
        apiService.listIssuerCredentials(),
        apiService.listRevocations().catch(() => ({ revocations: [] })),
        apiService.getOrganizations().catch(() => ({ organizations: [] })),
        apiService.listRenewalRequests().catch(() => ({ renewalRequests: [] })),
      ]);

      const issuerList = issRes.issuers || [];
      setIssuers(issuerList);
      setCredentials(credRes.credentials || []);
      setRevocations(revRes.revocations || []);
      setOrgs(orgRes.organizations || []);
      setRenewalRequests(renRes.renewalRequests || []);

      const targetId = issuerIdOverride || selectedIssuerId || issuerList[0]?.issuer_id || '';
      if (targetId) {
        setSelectedIssuerId(targetId);
        const dashRes = await apiService.getIssuerDashboard(targetId).catch(() => null);
        setDashboard(dashRes);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load issuer dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSelectIssuer = async (id) => {
    setSelectedIssuerId(id);
    try {
      const dashRes = await apiService.getIssuerDashboard(id);
      setDashboard(dashRes);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    }
  };

  const handleRotateKey = async () => {
    if (!selectedIssuerId) return;
    if (!window.confirm(`Rotate the Ed25519 signing keypair for ${selectedIssuerId}?`)) return;
    setRotating(true);
    try {
      await apiService.rotateIssuerKey({ issuerId: selectedIssuerId });
      notify({ type: 'success', message: 'Issuer Ed25519 signing key rotated and synced.' });
      await loadData(selectedIssuerId);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Key rotation failed.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setRotating(false);
    }
  };

  const handleResolveRenewal = async (requestId, action) => {
    setResolvingId(requestId);
    setError(null);
    try {
      await apiService.resolveRenewalRequest(requestId, {
        action,
        resolutionNote: action === 'APPROVED'
          ? 'Approved by issuer. Issue replacement credential with fresh 1-month validity.'
          : 'Rejected by issuer authority.',
      });
      notify({ type: action === 'APPROVED' ? 'success' : 'info', message: `Renewal request ${action.toLowerCase()}.` });
      await loadData(selectedIssuerId);
    } catch (err) {
      const msg = err.response?.data?.error || err.message || 'Failed to update renewal request.';
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setResolvingId(null);
    }
  };

  const nowMs = Date.now();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const totalIssued = credentials.length;
  const activeCount = credentials.filter(
    (c) => c.status === 'ACTIVE' && (!c.expires_at || new Date(c.expires_at).getTime() > nowMs)
  ).length;
  const expiringSoonCount = credentials.filter((c) => {
    if (c.status !== 'ACTIVE' || !c.expires_at) return false;
    const expMs = new Date(c.expires_at).getTime();
    return expMs > nowMs && expMs - nowMs <= sevenDaysMs;
  }).length;
  const expiredCount = credentials.filter(
    (c) => c.status === 'EXPIRED' || (c.status === 'ACTIVE' && c.expires_at && new Date(c.expires_at).getTime() <= nowMs)
  ).length;
  const revokedCount = credentials.filter((c) => c.status === 'REVOKED').length;
  const typeCounts = credentials.reduce((acc, c) => {
    const t = c.credential_type || 'AGE';
    acc[t] = (acc[t] || 0) + 1;
    return acc;
  }, {});
  const maxType = Math.max(1, ...Object.values(typeCounts));
  const selectedIssuer = issuers.find((i) => i.issuer_id === selectedIssuerId);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-indigo-950/50 via-slate-900 to-slate-900 border border-indigo-500/20 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
            <Landmark className="w-3 h-3" />
            <span>ISSUER PORTAL • {mode.toUpperCase()}</span>
          </span>
          <h1 className="text-2xl font-extrabold text-white">
            {mode === 'keys'
              ? 'Ed25519 Key Management'
              : mode === 'history'
              ? 'Issuance & Revocation History'
              : mode === 'organizations'
              ? 'Organization Management'
              : 'Issuer Authority Dashboard'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Live multi-issuer telemetry, credential minting statistics, revocation tracking, and Ed25519 key lifecycle.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/issuer/issue" className="cyber-btn-primary text-xs px-4 py-2">
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Issue Credential</span>
          </Link>
          <button
            type="button"
            onClick={() => loadData(selectedIssuerId)}
            disabled={loading}
            className="cyber-btn-secondary text-xs px-3.5 py-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPIs */}
      {(mode === 'dashboard' || mode === 'history') && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Total Issued', value: totalIssued, color: 'text-cyan-400', icon: FilePlus2 },
            { label: 'Active Credentials', value: activeCount, color: 'text-emerald-400', icon: ShieldCheck },
            { label: 'Expiring Soon (≤7d)', value: expiringSoonCount, color: 'text-amber-400', icon: History },
            { label: 'Expired Credentials', value: expiredCount, color: 'text-orange-400', icon: AlertCircle },
            { label: 'Revoked Credentials', value: revokedCount, color: 'text-rose-400', icon: ShieldAlert },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400 font-semibold">
                  <span>{k.label}</span>
                  <Icon className={`w-4 h-4 ${k.color}`} />
                </div>
                <div className={`text-3xl font-black ${k.color}`}>{k.value}</div>
              </div>
            );
          })}
        </div>
      )}

      {/* Renewal Requests Section */}
      {mode === 'dashboard' && (
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-amber-400" />
              <span>Renewal Requests ({renewalRequests.length})</span>
            </h2>
            <Link to="/issuer/issue" className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold">
              Issue Replacement Credential &rarr;
            </Link>
          </div>
          {renewalRequests.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">No credential renewal requests submitted yet.</p>
          ) : (
            <div className="space-y-2">
              {renewalRequests.slice(0, 8).map((rr) => (
                <div
                  key={rr.request_id}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-cyan-300 truncate">{rr.credential_id}</div>
                    <div className="text-[11px] text-slate-400">
                      {rr.credential_type} • {rr.reason || 'Renewal requested'}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        rr.status === 'PENDING'
                          ? 'bg-amber-500/15 text-amber-300'
                          : rr.status === 'REJECTED'
                          ? 'bg-rose-500/15 text-rose-400'
                          : 'bg-emerald-500/15 text-emerald-400'
                      }`}
                    >
                      {rr.status}
                    </span>
                    {rr.status === 'PENDING' && (
                      <>
                        <button
                          type="button"
                          disabled={resolvingId === rr.request_id}
                          onClick={() => handleResolveRenewal(rr.request_id, 'APPROVED')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-semibold disabled:opacity-50"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={resolvingId === rr.request_id}
                          onClick={() => handleResolveRenewal(rr.request_id, 'REJECTED')}
                          className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-[11px] font-semibold disabled:opacity-50"
                        >
                          Reject
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Key Management Section */}
      {(mode === 'dashboard' || mode === 'keys') && (
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-cyan-400" />
              <span>Issuer Signing Key Management</span>
            </h2>
            <select
              value={selectedIssuerId}
              onChange={(e) => handleSelectIssuer(e.target.value)}
              className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200"
            >
              {issuers.map((i) => (
                <option key={i.issuer_id} value={i.issuer_id}>
                  {i.name} ({i.issuer_type})
                </option>
              ))}
            </select>
          </div>

          {selectedIssuer ? (
            <div className="space-y-3">
              <div className="grid sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Issuer DID</div>
                  <div className="font-mono text-cyan-300 mt-1 break-all">{selectedIssuer.issuer_id}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Key Status</div>
                  <div className="text-emerald-400 font-bold mt-1 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{selectedIssuer.is_active ? 'ACTIVE • Ed25519 SPKI' : 'INACTIVE'}</span>
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <div className="text-[10px] uppercase text-slate-400">Issued by Authority</div>
                  <div className="text-white font-bold mt-1">
                    {dashboard?.stats?.totalIssued ?? '—'} Total / {dashboard?.stats?.revokedCount ?? 0} Revoked
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] uppercase text-slate-400 mb-1">Public Key (PEM)</div>
                <pre className="text-[10px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
                  {selectedIssuer.public_key}
                </pre>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleRotateKey}
                  disabled={rotating}
                  className="cyber-btn-secondary text-xs px-4 py-2 border-amber-500/40 text-amber-300"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
                  <span>{rotating ? 'Rotating...' : 'Rotate Ed25519 Keypair'}</span>
                </button>
                <Link to="/issuer/blockchain" className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1">
                  <Link2 className="w-3.5 h-3.5" />
                  <span>View On-Chain Registry</span>
                </Link>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No issuers loaded.</p>
          )}
        </div>
      )}

      {/* Credential Distribution Chart */}
      {mode === 'dashboard' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
            <h2 className="text-sm font-bold text-white">Credential Type Distribution</h2>
            <div className="space-y-3">
              {['AGE', 'STUDENT', 'KYC', 'HUMAN'].map((type) => {
                const count = typeCounts[type] || 0;
                const pct = Math.round((count / maxType) * 100);
                return (
                  <div key={type} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-semibold text-slate-300">{type}</span>
                      <span className="font-mono text-cyan-300">{count}</span>
                    </div>
                    <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-indigo-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-400" />
                <span>Recent Revocations</span>
              </h2>
              <Link to="/issuer/revoke" className="text-xs text-rose-400 hover:text-rose-300 font-semibold">
                Manage Revocations &rarr;
              </Link>
            </div>
            {revocations.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No revoked credentials yet.</p>
            ) : (
              <div className="space-y-2">
                {revocations.slice(0, 5).map((r) => (
                  <div key={r.id || r.credential_id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-rose-300 truncate">{r.credential_id}</div>
                      <div className="text-[11px] text-slate-400 truncate">{r.reason}</div>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap">
                      {r.revoked_at ? new Date(r.revoked_at).toLocaleString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Organizations Table */}
      {mode === 'organizations' && (
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-400" />
              <span>Registered Organizations ({orgs.length})</span>
            </h2>
            <Link to="/issuer/universities" className="cyber-btn-primary text-xs px-3.5 py-2">
              Accredit New University
            </Link>
          </div>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs min-w-[540px]">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Organization</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Domain</th>
                  <th className="py-2.5 px-3">Email Verified</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-300">
                {orgs.map((o) => (
                  <tr key={o.org_id}>
                    <td className="py-2.5 px-3 font-semibold text-white">{o.name}</td>
                    <td className="py-2.5 px-3 font-mono text-indigo-300">{o.org_type}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">{o.institutional_domain || '—'}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${o.email_verified ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'}`}>
                        {o.email_verified ? 'VERIFIED' : 'N/A'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${o.is_verified ? 'bg-cyan-500/15 text-cyan-300' : 'bg-amber-500/15 text-amber-300'}`}>
                        {o.is_verified ? 'ACTIVE' : 'PENDING'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Activity History Table */}
      {mode === 'history' && (
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-white">Credential Issuance History</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs min-w-[560px]">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-3">Credential ID</th>
                  <th className="py-2.5 px-3">Type</th>
                  <th className="py-2.5 px-3">Issuer</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-300">
                {credentials.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400">
                      No credentials issued yet.
                    </td>
                  </tr>
                ) : (
                  credentials.slice(0, 30).map((c) => (
                    <tr key={c.credential_id}>
                      <td className="py-2.5 px-3 font-mono text-cyan-300">{c.credential_id}</td>
                      <td className="py-2.5 px-3 font-semibold">{c.credential_type}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">{c.issuer_id}</td>
                      <td className="py-2.5 px-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${c.status === 'ACTIVE' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                          {c.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                        {new Date(c.issued_at).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
