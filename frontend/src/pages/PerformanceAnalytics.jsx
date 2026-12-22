import React, { useEffect, useState, useCallback } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Activity,
  Cpu,
  ShieldCheck,
  ShieldAlert,
  Clock,
  Lock,
  Server,
  FileCheck2,
  RefreshCw,
  Download,
  AlertCircle,
  BarChart3,
  Filter,
} from 'lucide-react';
import { apiService } from '../services/api';

const RANGE_OPTIONS = [
  { id: '24h', label: 'Last 24 Hours' },
  { id: '7d', label: 'Last 7 Days' },
  { id: '30d', label: 'Last 30 Days' },
  { id: 'all', label: 'All Time' },
  { id: 'custom', label: 'Custom Range' },
];

const TOOLTIP_STYLE = {
  backgroundColor: '#0c1322',
  border: '1px solid #334155',
  borderRadius: '10px',
  color: '#f1f5f9',
  fontSize: '12px',
};

function fmtMs(val) {
  return val === null || val === undefined ? 'N/A' : `${val} ms`;
}

function fmtPct(val) {
  return val === null || val === undefined ? 'N/A' : `${val}%`;
}

function GaugeDonut({ percentage, label, color, sublabel }) {
  const hasData = percentage !== null && percentage !== undefined;
  const safeVal = hasData ? Math.min(100, Math.max(0, Number(percentage))) : 0;
  const data = hasData
    ? [
        { name: label, value: safeVal },
        { name: 'Remaining', value: Math.max(0, Math.round((100 - safeVal) * 100) / 100) },
      ]
    : [{ name: 'No Data', value: 100 }];

  return (
    <div className="relative h-52 flex items-center justify-center">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            startAngle={180}
            endAngle={0}
            cx="50%"
            cy="72%"
            innerRadius={62}
            outerRadius={88}
            paddingAngle={hasData ? 2 : 0}
            stroke="none"
          >
            <Cell fill={hasData ? color : '#1e293b'} />
            <Cell fill="#1e293b" />
          </Pie>
          {hasData && <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(v) => `${v}%`} />}
        </PieChart>
      </ResponsiveContainer>
      <div className="absolute bottom-7 text-center pointer-events-none">
        <div className="text-2xl font-black text-white">{hasData ? `${safeVal}%` : 'N/A'}</div>
        <div className="text-[11px] text-slate-400">{sublabel}</div>
      </div>
    </div>
  );
}

function EmptyChart({ message = 'No telemetry recorded for the selected filters yet.' }) {
  return (
    <div className="h-52 flex flex-col items-center justify-center text-center text-xs text-slate-400 border border-dashed border-slate-800 rounded-xl p-4">
      <BarChart3 className="w-6 h-6 text-slate-600 mb-2" />
      <span>{message}</span>
    </div>
  );
}

export default function PerformanceAnalytics() {
  const [range, setRange] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [credentialType, setCredentialType] = useState('ALL');
  const [source, setSource] = useState('ALL');

  const [perf, setPerf] = useState(null);
  const [auth, setAuth] = useState(null);
  const [creds, setCreds] = useState(null);
  const [verif, setVerif] = useState(null);
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = {
        range: range === 'custom' ? 'all' : range,
        credentialType,
        source,
      };
      if (range === 'custom') {
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;
      }

      const [perfRes, authRes, credRes, verifRes, healthRes] = await Promise.all([
        apiService.getPerformanceMetrics(params),
        apiService.getAuthenticationMetrics(params),
        apiService.getCredentialMetrics(params),
        apiService.getVerificationAnalytics(params),
        apiService.getSystemHealth(params),
      ]);

      setPerf(perfRes);
      setAuth(authRes);
      setCreds(credRes);
      setVerif(verifRes);
      setHealth(healthRes);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load analytics data.');
    } finally {
      setLoading(false);
    }
  }, [range, startDate, endDate, credentialType, source]);

  useEffect(() => {
    if (range === 'custom' && !startDate && !endDate) return;
    loadAnalytics();
  }, [loadAnalytics, range, startDate, endDate]);

  // Combined historical events table
  const historicalEvents = [
    ...(perf?.recentEvents || []),
    ...(verif?.recentEvents || []),
    ...(auth?.recentEvents || []),
  ]
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 60);

  const handleExportCsv = () => {
    const header = ['Event Type', 'Timestamp', 'Status', 'Duration (ms)', 'Credential Type', 'Source'];
    const lines = historicalEvents.map((ev) => [
      ev.eventType || '',
      ev.timestamp || '',
      ev.status || '',
      ev.durationMs ?? '',
      ev.credentialType || '',
      ev.dataSource || 'PRODUCTION',
    ]);
    const csv = [header, ...lines]
      .map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zk-trust-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  // Chart datasets (100% real data, never fabricated)
  const proofTimingData =
    perf?.byCredentialType?.length > 0
      ? perf.byCredentialType.map((c) => ({
          name: c.credentialType,
          generationMs: c.avgGenMs ?? 0,
          verificationMs: c.avgVerifyMs ?? 0,
        }))
      : perf?.proofGeneration?.samples > 0 || perf?.proofVerification?.samples > 0
      ? [
          {
            name: credentialType === 'ALL' ? 'Overall' : credentialType,
            generationMs: perf?.proofGeneration?.avgMs ?? 0,
            verificationMs: perf?.proofVerification?.avgMs ?? 0,
          },
        ]
      : [];

  const verifPieData =
    verif?.completedVerifications?.total > 0
      ? [
          { name: 'Successful', value: verif.completedVerifications.successful, color: '#10b981' },
          { name: 'Failed (Crypto)', value: verif.completedVerifications.failed, color: '#f43f5e' },
        ]
      : [];

  const invalidPieData =
    verif?.invalidProofRejection?.submitted > 0
      ? [
          { name: 'Correctly Rejected', value: verif.invalidProofRejection.correctlyRejected, color: '#06b6d4' },
          { name: 'Incorrectly Accepted', value: verif.invalidProofRejection.incorrectlyAccepted, color: '#ef4444' },
        ]
      : [];

  const authPieData =
    auth?.totalValidLoginAttempts > 0
      ? [
          { name: 'Successful Logins', value: auth.successfulLogins, color: '#10b981' },
          { name: 'Failed Logins', value: auth.failedLogins, color: '#f59e0b' },
        ]
      : [];

  const credTrendData = creds?.trends || [];

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-r from-cyan-950/40 via-slate-900 to-indigo-950/40 border border-cyan-500/20 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <Activity className="w-3 h-3" />
            <span>ADMIN ONLY • LIVE TELEMETRY (ZERO MOCK DATA)</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            Performance & Security Analytics
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 max-w-2xl">
            Real-time cryptographic timings, verification integrity, API latency, authentication health, credential
            lifecycle trends, and periodic availability probes. Values display <strong className="text-slate-200">N/A</strong> when no real events exist.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={historicalEvents.length === 0}
            className="cyber-btn-secondary text-xs px-3.5 py-2 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={loadAnalytics}
            disabled={loading}
            className="cyber-btn-primary text-xs px-4 py-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Dashboard</span>
          </button>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 mr-1">
            <Filter className="w-3.5 h-3.5 text-cyan-400" />
            <span>Time Range:</span>
          </span>
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                range === opt.id
                  ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                  : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}

          <select
            aria-label="Credential Type Filter"
            value={credentialType}
            onChange={(e) => setCredentialType(e.target.value)}
            className="ml-auto bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">All Credential Types</option>
            <option value="AGE">AGE</option>
            <option value="STUDENT">STUDENT</option>
            <option value="KYC">KYC</option>
            <option value="HUMAN">HUMAN</option>
          </select>

          <select
            aria-label="Data Source Filter"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200"
          >
            <option value="ALL">Production + Benchmark</option>
            <option value="PRODUCTION">Production Only</option>
            <option value="BENCHMARK">Benchmark Only</option>
          </select>
        </div>

        {range === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-800 text-xs">
            <label className="text-slate-400 flex items-center gap-2">
              <span>From</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200"
              />
            </label>
            <label className="text-slate-400 flex items-center gap-2">
              <span>To</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-slate-200"
              />
            </label>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* TOP SECTION: 8 KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Avg Proof Generation Time',
            value: fmtMs(perf?.proofGeneration?.avgMs),
            sub: `Median: ${fmtMs(perf?.proofGeneration?.medianMs)} • n=${perf?.proofGeneration?.samples ?? 0}`,
            icon: Cpu,
            color: 'text-cyan-400',
          },
          {
            label: 'Avg Proof Verification Time',
            value: fmtMs(perf?.proofVerification?.avgMs),
            sub: `Median: ${fmtMs(perf?.proofVerification?.medianMs)} • n=${perf?.proofVerification?.samples ?? 0}`,
            icon: Clock,
            color: 'text-blue-400',
          },
          {
            label: 'Verification Success Rate',
            value: fmtPct(verif?.completedVerifications?.successRatePct),
            sub: `${verif?.completedVerifications?.successful ?? 0} / ${verif?.completedVerifications?.total ?? 0} completed`,
            icon: ShieldCheck,
            color: 'text-emerald-400',
          },
          {
            label: 'Authentication Success Rate',
            value: fmtPct(auth?.successRatePct),
            sub: `${auth?.successfulLogins ?? 0} / ${auth?.totalValidLoginAttempts ?? 0} valid logins`,
            icon: Lock,
            color: 'text-indigo-400',
          },
          {
            label: 'Invalid Proof Rejection Rate',
            value: fmtPct(verif?.invalidProofRejection?.rejectionRatePct),
            sub: `${verif?.invalidProofRejection?.correctlyRejected ?? 0} / ${verif?.invalidProofRejection?.submitted ?? 0} rejected`,
            icon: ShieldAlert,
            color: 'text-cyan-300',
          },
          {
            label: 'System Availability',
            value: fmtPct(health?.availability?.availabilityPct),
            sub: `${health?.availability?.healthyProbes ?? 0} / ${health?.availability?.totalProbes ?? 0} probes UP`,
            icon: Server,
            color: 'text-emerald-300',
          },
          {
            label: 'Total Credentials Issued',
            value: creds?.totalIssued ?? 'N/A',
            sub: `Active: ${creds?.totalActive ?? 0} • Expired: ${creds?.totalExpired ?? 0}`,
            icon: FileCheck2,
            color: 'text-white',
          },
          {
            label: 'Total Credentials Revoked',
            value: creds?.totalRevoked ?? 'N/A',
            sub: 'Excluded from active count',
            icon: ShieldAlert,
            color: 'text-rose-400',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="p-4 sm:p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-400">
                <span className="truncate">{card.label}</span>
                <Icon className={`w-4 h-4 shrink-0 ${card.color}`} />
              </div>
              <div className={`text-2xl font-black ${card.color}`}>{card.value}</div>
              <div className="text-[10px] text-slate-400 font-mono truncate">{card.sub}</div>
            </div>
          );
        })}
      </div>

      {/* MIDDLE SECTION: PERFORMANCE GRAPHS (1, 2, 3) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Graph 1: Grouped Bar - Proof Gen vs Verify */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-white">1. Proof Generation vs Verification (ms)</h2>
            <p className="text-[11px] text-slate-400">Average timing from zkProver.js & zkVerifier.js</p>
            <span className="sr-only">
              Average proof generation time is {fmtMs(perf?.proofGeneration?.avgMs)}, average proof verification time is{' '}
              {fmtMs(perf?.proofVerification?.avgMs)}.
            </span>
          </div>
          {proofTimingData.length === 0 ? (
            <EmptyChart message="Run a Groth16 proof generation/verification to populate timings." />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={proofTimingData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="generationMs" name="Generation (ms)" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="verificationMs" name="Verification (ms)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Graph 2: Donut - Successful vs Failed Verifications */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-white">2. Successful vs Failed Verifications</h2>
            <p className="text-[11px] text-slate-400">Completed proof checks only (replays/revoked separate)</p>
            <span className="sr-only">
              {verif?.completedVerifications?.successful ?? 0} successful verifications and{' '}
              {verif?.completedVerifications?.failed ?? 0} failed cryptographic verifications.
            </span>
          </div>
          {verifPieData.length === 0 ? (
            <EmptyChart message="No completed verification attempts yet." />
          ) : (
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={verifPieData} dataKey="value" innerRadius={48} outerRadius={72} paddingAngle={3}>
                    {verifPieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono pt-1 border-t border-slate-800">
            <span className="text-amber-300">Replays: {verif?.excludedCategories?.replayAttempts ?? 0}</span>
            <span className="text-rose-300">Revoked: {verif?.excludedCategories?.revokedCredentials ?? 0}</span>
            <span className="text-slate-300">Expired: {verif?.excludedCategories?.expiredChallenges ?? 0}</span>
            <span className="text-slate-400">Malformed: {verif?.excludedCategories?.malformedRequests ?? 0}</span>
          </div>
        </div>

        {/* Graph 3: Line - API Response Time */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-3">
          <div>
            <h2 className="text-sm font-bold text-white">3. API Response Time (ms)</h2>
            <p className="text-[11px] text-slate-400">
              Avg: {fmtMs(perf?.apiResponseTime?.avgMs)} • Med: {fmtMs(perf?.apiResponseTime?.medianMs)} • P95:{' '}
              {fmtMs(perf?.apiResponseTime?.p95Ms)}
            </p>
          </div>
          {!perf?.apiResponseTime?.trend?.length ? (
            <EmptyChart message="API timing middleware excludes health/analytics routes; call core APIs to populate." />
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={perf.apiResponseTime.trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="bucket" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={11} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Line type="monotone" dataKey="avgMs" name="Avg (ms)" stroke="#06b6d4" strokeWidth={2} />
                  <Line type="monotone" dataKey="p95Ms" name="P95 (ms)" stroke="#f59e0b" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM SECTION: SECURITY & SYSTEM GRAPHS (4, 5, 6, 7) */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {/* Graph 4: Authentication Success Rate */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-2">
          <h2 className="text-sm font-bold text-white">4. Auth Success Rate</h2>
          <GaugeDonut
            percentage={auth?.successRatePct}
            label="Success Rate"
            color="#10b981"
            sublabel={`${auth?.successfulLogins ?? 0} ok / ${auth?.failedLogins ?? 0} fail`}
          />
          <div className="text-[10px] text-slate-400 font-mono text-center">
            Server Errors (excluded): {auth?.serverErrors ?? 0}
          </div>
          {authPieData.length === 0 && (
            <div className="text-[10px] text-center text-slate-500">No login events recorded yet.</div>
          )}
        </div>

        {/* Graph 5: Invalid Proof Rejection Rate */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-2">
          <h2 className="text-sm font-bold text-white">5. Invalid Proof Rejection</h2>
          {invalidPieData.length === 0 ? (
            <EmptyChart message="No invalid proof checks recorded yet." />
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={invalidPieData} dataKey="value" innerRadius={48} outerRadius={72} paddingAngle={3}>
                    {invalidPieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="text-[10px] text-slate-400 font-mono text-center">
            Accepted Invalid: {verif?.invalidProofRejection?.incorrectlyAccepted ?? 0}
          </div>
        </div>

        {/* Graph 6: Credentials Issued vs Revoked */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-2">
          <h2 className="text-sm font-bold text-white">6. Issued vs Revoked</h2>
          {credTrendData.length === 0 ? (
            <EmptyChart message="No credential issuance/revocation records yet." />
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={credTrendData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={10} />
                  <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="issued" name="Issued" fill="#06b6d4" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="revoked" name="Revoked" fill="#f43f5e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Graph 7: System Availability Gauge */}
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 space-y-2">
          <h2 className="text-sm font-bold text-white">7. System Availability</h2>
          <span className="sr-only">
            System availability is {fmtPct(health?.availability?.availabilityPct)} across{' '}
            {health?.availability?.totalProbes ?? 0} health probes.
          </span>
          <GaugeDonut
            percentage={health?.availability?.availabilityPct}
            label="Availability"
            color="#06b6d4"
            sublabel={`Uptime: ${health?.uptimeSeconds ?? 0}s`}
          />
          <div className="text-[10px] text-slate-400 font-mono text-center">
            DB: {health?.database?.status || '—'} ({health?.database?.latencyMs ?? 0}ms)
          </div>
        </div>
      </div>

      {/* Historical Telemetry Event Table */}
      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-white">Historical Telemetry & Security Events</h2>
          <span className="text-[11px] text-slate-400 font-mono">{historicalEvents.length} events shown</span>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs min-w-[600px] font-mono">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 font-sans">
              <tr>
                <th className="py-2.5 px-3">Event Type</th>
                <th className="py-2.5 px-3">Timestamp</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">Duration</th>
                <th className="py-2.5 px-3">Credential Type</th>
                <th className="py-2.5 px-3">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {historicalEvents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                    No telemetry events recorded for the selected filters.
                  </td>
                </tr>
              ) : (
                historicalEvents.map((ev, idx) => (
                  <tr key={`${ev.eventType}-${ev.id}-${idx}`}>
                    <td className="py-2.5 px-3 text-cyan-300 font-semibold">{ev.eventType}</td>
                    <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                      {new Date(ev.timestamp).toLocaleString()}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          ['OK', 'VALID', 'SUCCESS', 'VERIFIED_OK'].includes(ev.status)
                            ? 'bg-emerald-500/15 text-emerald-400'
                            : 'bg-rose-500/15 text-rose-400'
                        }`}
                      >
                        {ev.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3">{ev.durationMs !== undefined ? `${ev.durationMs} ms` : '—'}</td>
                    <td className="py-2.5 px-3">{ev.credentialType || '—'}</td>
                    <td className="py-2.5 px-3 text-slate-400">{ev.dataSource || 'PRODUCTION'}</td>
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
