import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  XCircle,
  ShieldAlert,
  Activity,
  QrCode,
  History,
  RefreshCw,
} from 'lucide-react';
import { apiService } from '../../services/api';

export default function VerifierDashboardHome() {
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiService.getAuditLogs({ limit: 100 });
      setLogs(res.logs || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load verification stats.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const total = logs.length;
  const valid = logs.filter((l) => l.result === 'VALID').length;
  const rejected = logs.filter((l) => l.result !== 'VALID').length;
  const replay = logs.filter(
    (l) => l.reason_code === 'REPLAY_DETECTED' || l.nonce_status === 'ALREADY_CONSUMED'
  ).length;
  const passRate = total > 0 ? Math.round((valid / total) * 100) : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-emerald-950/40 via-slate-900 to-slate-900 border border-emerald-500/20 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <CheckCircle2 className="w-3 h-3" />
            <span>VERIFIER PORTAL • RELYING PARTY</span>
          </span>
          <h1 className="text-2xl font-extrabold text-white">Verifier Operations Dashboard</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Monitor nonce-bound verification challenges, Groth16 proof checks, replay blocks, and privacy-safe audit logs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/verifier/verify" className="cyber-btn-primary text-xs px-4 py-2">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Create Challenge & Verify</span>
          </Link>
          <Link to="/verifier/qr" className="cyber-btn-secondary text-xs px-3.5 py-2">
            <QrCode className="w-3.5 h-3.5" />
            <span>QR Verification</span>
          </Link>
          <button type="button" onClick={loadData} disabled={loading} className="cyber-btn-secondary text-xs px-3 py-2">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Total Verifications</span>
            <Activity className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-3xl font-black text-cyan-400">{total}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Access Granted</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-black text-emerald-400">{valid}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Rejected Proofs</span>
            <XCircle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-3xl font-black text-rose-400">{rejected}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Replay Attempts Blocked</span>
            <ShieldAlert className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-black text-amber-400">{replay}</div>
        </div>
      </div>

      {/* Outcome Ratio Bar */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
        <div className="flex justify-between text-xs">
          <span className="font-bold text-white">Verification Pass Rate</span>
          <span className="font-mono text-emerald-400 font-bold">{passRate}% Valid</span>
        </div>
        <div className="h-3 rounded-full bg-slate-800 overflow-hidden flex">
          <div
            className="bg-emerald-500 h-full transition-all"
            style={{ width: `${passRate}%` }}
          />
          <div
            className="bg-rose-500 h-full transition-all"
            style={{ width: `${total > 0 ? 100 - passRate : 0}%` }}
          />
        </div>
      </div>

      {/* Recent Verifications */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400" />
            <span>Recent Verification Events</span>
          </h2>
          <Link to="/verifier/audit" className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold">
            Open Full Audit Logs &rarr;
          </Link>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs min-w-[540px]">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Request ID</th>
                <th className="py-2.5 px-3">Claim</th>
                <th className="py-2.5 px-3">Result</th>
                <th className="py-2.5 px-3">Reason Code</th>
                <th className="py-2.5 px-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No verifications executed yet.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 10).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-cyan-300">{l.request_id}</td>
                    <td className="py-2.5 px-3">{l.requested_claim}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${l.result === 'VALID' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                        {l.result}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">{l.reason_code || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                      {new Date(l.verified_at).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
