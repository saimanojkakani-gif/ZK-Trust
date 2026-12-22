import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  ShieldCheck,
  ShieldAlert,
  Clock,
  QrCode,
  Lock,
  History,
  RefreshCw,
  ArrowRight,
  GraduationCap,
  Zap,
  FileCheck2,
} from 'lucide-react';
import { useWallet } from '../../context/WalletContext';
import { apiService } from '../../services/api';
import { getEffectiveCredentialStatus } from '../../utils/walletStore';

export default function HolderDashboardHome() {
  const { credentials, syncWalletRevocations } = useWallet();
  const [recentLogs, setRecentLogs] = useState([]);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    apiService
      .getAuditLogs({ limit: 8 })
      .then((res) => setRecentLogs(res.logs || []))
      .catch(() => setRecentLogs([]));
  }, []);

  const statuses = credentials.map((item) => getEffectiveCredentialStatus(item.credential));
  const activeCount = statuses.filter((s) => s === 'ACTIVE').length;
  const revokedCount = statuses.filter((s) => s === 'REVOKED').length;
  const expiredCount = statuses.filter((s) => s === 'EXPIRED').length;

  const handleSync = async () => {
    setSyncing(true);
    try {
      await syncWalletRevocations();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-cyan-950/50 via-slate-900 to-slate-900 border border-cyan-500/20 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <Wallet className="w-3 h-3" />
            <span>HOLDER PORTAL • SOVEREIGN WALLET</span>
          </span>
          <h1 className="text-2xl font-extrabold text-white">Holder Identity Dashboard</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Your private witness secrets remain strictly inside local browser storage and are never sent to verifiers or
            administrators.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/holder/wallet" className="cyber-btn-primary text-xs px-4 py-2">
            <Wallet className="w-3.5 h-3.5" />
            <span>Open Digital Wallet</span>
          </Link>
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="cyber-btn-secondary text-xs px-3.5 py-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing...' : 'Check Revocations'}</span>
          </button>
        </div>
      </div>

      {/* Wallet KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Total Credentials</span>
            <Wallet className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-3xl font-black text-cyan-400">{credentials.length}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Active</span>
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-black text-emerald-400">{activeCount}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Expired</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-black text-amber-400">{expiredCount}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Revoked</span>
            <ShieldAlert className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-3xl font-black text-rose-400">{revokedCount}</div>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { to: '/holder/age', title: 'Age Proof (18+/21+)', desc: 'Local Groth16 proving without DOB', icon: Zap, color: 'text-cyan-400' },
          { to: '/holder/student', title: 'Student Status', desc: 'Selective enrollment disclosure', icon: GraduationCap, color: 'text-emerald-400' },
          { to: '/holder/kyc', title: 'KYC & Human', desc: 'Compliance tier & human proofs', icon: FileCheck2, color: 'text-purple-400' },
          { to: '/holder/qr', title: 'QR Sharing', desc: 'Scan & respond to challenges', icon: QrCode, color: 'text-blue-400' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-cyan-500/40 transition-all space-y-2 group"
            >
              <Icon className={`w-5 h-5 ${item.color}`} />
              <div className="font-bold text-sm text-white group-hover:text-cyan-300">{item.title}</div>
              <p className="text-xs text-slate-400">{item.desc}</p>
              <div className="text-[11px] font-semibold text-cyan-400 inline-flex items-center gap-1 pt-1">
                <span>Open</span>
                <ArrowRight className="w-3 h-3" />
              </div>
            </Link>
          );
        })}
      </div>

      {/* Recent Verification Activity & Privacy Guarantee */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              <span>Recent Verification Activity</span>
            </h2>
            <Link to="/holder/privacy" className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold">
              Privacy Centre &rarr;
            </Link>
          </div>
          {recentLogs.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No verification activity recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {recentLogs.slice(0, 5).map((l) => (
                <div key={l.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{l.verifier_name}</div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">{l.requested_claim}</div>
                  </div>
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${l.result === 'VALID' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                    {l.result}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-slate-900/90 border border-emerald-500/30 p-5 sm:p-6 space-y-3">
          <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
            <Lock className="w-4 h-4" />
            <span>Self-Sovereign Privacy Status</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Private age values, dates of birth, student IDs, and secret salts stay strictly inside your browser
            <code className="text-cyan-300 mx-1">localStorage</code>. Not even an ADMIN account can read your private
            ZK witnesses.
          </p>
          <Link to="/holder/privacy" className="cyber-btn-secondary text-xs w-full">
            Review Consent Records
          </Link>
        </div>
      </div>
    </div>
  );
}
