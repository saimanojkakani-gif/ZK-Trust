import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ShieldCheck,
  Wallet,
  Landmark,
  ArrowRight,
  History,
  GraduationCap,
  FileCheck2,
  QrCode,
  ShieldAlert,
  Link2,
  Zap,
} from 'lucide-react';
import { useWallet } from '../context/WalletContext';
import { apiService } from '../services/api';

export default function UserDashboard() {
  const { t } = useTranslation();
  const { credentials } = useWallet();
  const [recentLogs, setRecentLogs] = useState([]);
  const [stats, setStats] = useState({ totalLogs: 0, validCount: 0 });
  const [blockchainInfo, setBlockchainInfo] = useState(null);

  useEffect(() => {
    const loadData = async () => {
      try {
        const [logData, chainData] = await Promise.all([
          apiService.getAuditLogs({ limit: 5 }),
          apiService.getBlockchainStatus().catch(() => null),
        ]);
        const logs = logData.logs || [];
        setRecentLogs(logs.slice(0, 4));
        setStats({
          totalLogs: logs.length,
          validCount: logs.filter((l) => l.result === 'VALID').length,
        });
        setBlockchainInfo(chainData);
      } catch (e) {
        console.warn('Could not load dashboard data:', e);
      }
    };
    loadData();
  }, []);

  const featureCards = [
    {
      title: t('dashboard.features.studentTitle'),
      desc: t('dashboard.features.studentDesc'),
      icon: GraduationCap,
      path: '/student',
      badge: 'R1 / F1',
      color: 'from-emerald-600 to-teal-700',
    },
    {
      title: t('dashboard.features.ageTitle'),
      desc: t('dashboard.features.ageDesc'),
      icon: Zap,
      path: '/age-verification',
      badge: 'R2 / F2',
      color: 'from-cyan-600 to-blue-700',
    },
    {
      title: t('dashboard.features.kycTitle'),
      desc: t('dashboard.features.kycDesc'),
      icon: FileCheck2,
      path: '/kyc',
      badge: 'F3',
      color: 'from-purple-600 to-indigo-700',
    },
    {
      title: t('dashboard.features.qrTitle'),
      desc: t('dashboard.features.qrDesc'),
      icon: QrCode,
      path: '/qr',
      badge: 'R1 / F4',
      color: 'from-blue-600 to-cyan-700',
    },
    {
      title: t('dashboard.features.issuerTitle'),
      desc: t('dashboard.features.issuerDesc'),
      icon: Landmark,
      path: '/issuer',
      badge: 'R1 / F5',
      color: 'from-indigo-600 to-violet-700',
    },
    {
      title: t('dashboard.features.revocationTitle'),
      desc: t('dashboard.features.revocationDesc'),
      icon: ShieldAlert,
      path: '/credentials',
      badge: 'R1 / F6',
      color: 'from-rose-600 to-red-700',
    },
    {
      title: t('dashboard.features.blockchainTitle'),
      desc: t('dashboard.features.blockchainDesc'),
      icon: Link2,
      path: '/blockchain',
      badge: 'F7',
      color: 'from-indigo-600 to-blue-800',
    },
    {
      title: t('dashboard.features.auditTitle'),
      desc: t('dashboard.features.auditDesc'),
      icon: History,
      path: '/audit',
      badge: 'R3 / F10',
      color: 'from-slate-700 to-slate-800',
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
      {/* Hero Welcome */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-cyan-950/40 to-slate-900 border border-cyan-500/20 p-5 sm:p-8 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 min-w-0">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('dashboard.badge')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight break-words">
              {t('dashboard.title')}
            </h1>
            <p className="text-slate-400 text-xs sm:text-sm max-w-2xl break-words">
              {t('dashboard.subtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 self-start md:self-auto">
            <Link
              to="/wallet"
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-medium text-xs sm:text-sm transition-all shadow-lg shadow-cyan-950"
            >
              <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{t('dashboard.openWallet')} ({credentials.length})</span>
            </Link>
            <Link
              to="/verifier"
              className="cyber-btn-secondary px-4 py-2.5 text-xs sm:text-sm"
            >
              <span>{t('dashboard.verifyNow')}</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Metrics Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">
            {t('dashboard.statCredentials')}
          </span>
          <div className="text-2xl font-black text-cyan-400">{credentials.length}</div>
          <p className="text-[11px] text-slate-400">Age, Student, KYC & Human</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">
            {t('dashboard.statVerifications')}
          </span>
          <div className="text-2xl font-black text-emerald-400">{stats.totalLogs}</div>
          <p className="text-[11px] text-slate-400">{t('dashboard.statValid')}: {stats.validCount}</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">
            {t('dashboard.statValid')}
          </span>
          <div className="text-2xl font-black text-white">0 Bytes</div>
          <p className="text-[11px] text-emerald-400 font-bold">Zero-Knowledge</p>
        </div>

        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2">
          <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">
            {t('dashboard.statBlockchain')}
          </span>
          <div className="text-sm font-bold text-indigo-300 truncate">
            {blockchainInfo ? blockchainInfo.network : t('dashboard.statBlockchainFallback')}
          </div>
          <p className="text-[11px] text-slate-400">IssuerRegistry.sol</p>
        </div>
      </div>

      {/* 8 Feature Modules Hub */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-200">{t('dashboard.modulesTitle')}</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {featureCards.map((feat) => {
            const Icon = feat.icon;
            return (
              <Link
                key={feat.path}
                to={feat.path}
                className="group p-5 rounded-2xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition-all hover:shadow-xl hover:-translate-y-0.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className={`p-2.5 rounded-xl bg-gradient-to-br ${feat.color} text-white shadow-md shrink-0`}>
                    <Icon className="w-5 h-5" aria-hidden="true" />
                  </div>
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
                    {feat.badge}
                  </span>
                </div>
                <div>
                  <h3 className="font-bold text-slate-200 text-sm group-hover:text-cyan-300 transition-colors break-words">
                    {feat.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-1 line-clamp-2 break-words">{feat.desc}</p>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-semibold text-cyan-400 group-hover:gap-1.5 transition-all">
                  <span>{t('common.next')}</span>
                  <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Recent Verifications Feed */}
      <div className="bg-slate-900/90 rounded-2xl border border-slate-800 p-4 sm:p-6 space-y-4 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-200 flex items-center gap-2">
            <History className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
            <span>{t('dashboard.recentActivityTitle')}</span>
          </h2>
          <Link to="/audit" className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold">
            {t('dashboard.viewAllLogs')} &rarr;
          </Link>
        </div>

        {recentLogs.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">{t('dashboard.noActivity')}</p>
        ) : (
          <div className="space-y-2">
            {recentLogs.map((log) => (
              <div
                key={log.id}
                className="p-3.5 rounded-xl bg-slate-950/60 border border-slate-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-slate-200 break-words">{log.verifier_name}</div>
                  <div className="text-[11px] text-slate-400 break-words">
                    {t('audit.claimType')}:{' '}
                    <span className="font-mono text-cyan-400 font-bold">{log.requested_claim}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      log.result === 'VALID'
                        ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                        : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    {log.result}
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {new Date(log.verified_at).toLocaleTimeString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
