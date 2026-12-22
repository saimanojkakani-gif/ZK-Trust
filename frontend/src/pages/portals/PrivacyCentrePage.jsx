import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, RefreshCw, AlertCircle } from 'lucide-react';
import { apiService } from '../../services/api';
import { useWallet } from '../../context/WalletContext';

export default function PrivacyCentrePage() {
  const { credentials } = useWallet();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadConsentRecords = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiService.getConsentRecords();
      setRecords(res.records || res.consentRecords || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Could not load consent records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConsentRecords();
  }, []);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-cyan-950/40 via-slate-900 to-slate-900 border border-cyan-500/20 p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-extrabold text-white flex items-center gap-2">
            <Lock className="w-6 h-6 text-cyan-400" />
            <span>Holder Privacy & Consent Centre</span>
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Review every selective-disclosure consent decision and confirm your private witness secrets remain strictly
            on your device.
          </p>
        </div>
        <button type="button" onClick={loadConsentRecords} disabled={loading} className="cyber-btn-secondary text-xs px-3.5 py-2 self-start">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-xl bg-slate-900/90 border border-emerald-500/30 space-y-1">
          <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4" />
            <span>Private Witness Isolation</span>
          </div>
          <p className="text-[11px] text-slate-400">Local browser storage only — never uploaded to backend or logs.</p>
        </div>
        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs font-bold text-cyan-300">Stored Credentials</div>
          <div className="text-2xl font-black text-white">{credentials.length}</div>
        </div>
        <div className="p-4 rounded-xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs font-bold text-indigo-300">Consent Decisions Recorded</div>
          <div className="text-2xl font-black text-white">{records.length}</div>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-white">User Consent History</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs min-w-[540px]">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Session / Request ID</th>
                <th className="py-2.5 px-3">Verifier</th>
                <th className="py-2.5 px-3">Action</th>
                <th className="py-2.5 px-3">Approved Claims</th>
                <th className="py-2.5 px-3">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    No consent decisions recorded yet. Approve or reject a QR/verification request to populate this list.
                  </td>
                </tr>
              ) : (
                records.map((rec) => (
                  <tr key={rec.id}>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-cyan-300">{rec.session_or_request_id}</td>
                    <td className="py-2.5 px-3">{rec.verifier_id}</td>
                    <td className="py-2.5 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${rec.consent_action === 'APPROVED' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                        {rec.consent_action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400">{rec.approved_attributes}</td>
                    <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                      {new Date(rec.consented_at).toLocaleString()}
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
