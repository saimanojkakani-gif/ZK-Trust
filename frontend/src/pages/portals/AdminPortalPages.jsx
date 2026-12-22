import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Users,
  Landmark,
  CheckCircle2,
  Activity,
  Server,
  History,
  RefreshCw,
  AlertCircle,
  Search,
  UserCheck,
  UserX,
  BarChart3,
  ShieldAlert,
  Link2,
} from 'lucide-react';
import { apiService } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useAccessibility } from '../../context/AccessibilityContext';

function BarStat({ label, count, max, colorClass = 'from-cyan-500 to-blue-500' }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs">
        <span className="font-semibold text-slate-300">{label}</span>
        <span className="font-mono text-white font-bold">{count}</span>
      </div>
      <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full bg-gradient-to-r ${colorClass} transition-all duration-300`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function AdminOverviewPage() {
  const [data, setData] = useState(null);
  const [expStats, setExpStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, reminderRes] = await Promise.all([
        apiService.getAdminOverview(),
        apiService.getExpirationReminderStats().catch(() => null),
      ]);
      setData(res);
      setExpStats(reminderRes);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load admin overview.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const stats = data?.stats;
  const maxCredType = Math.max(1, ...Object.values(stats?.credentials?.byType || { AGE: 1 }));
  const maxRole = Math.max(1, ...Object.values(stats?.users?.byRole || { HOLDER: 1 }));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="rounded-2xl bg-gradient-to-r from-amber-950/30 via-slate-900 to-slate-900 border border-amber-500/20 p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <ShieldCheck className="w-3 h-3" />
            <span>SUPER ADMIN PORTAL • PLATFORM GOVERNANCE</span>
          </span>
          <h1 className="text-2xl font-extrabold text-white">Administration & Security Overview</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Monitor users, issuers, verifiers, credentials, replay blocks, blockchain status, and security events.
            Administrators never gain access to holders' private ZK witness secrets.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="cyber-btn-secondary text-xs px-4 py-2 self-start">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Telemetry</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400 font-semibold flex justify-between">
            <span>Registered Users</span>
            <Users className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="text-3xl font-black text-white">{stats?.users?.total ?? '—'}</div>
          <div className="text-[11px] text-emerald-400">
            {stats?.users?.active ?? 0} Active • {stats?.users?.inactive ?? 0} Inactive
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400 font-semibold flex justify-between">
            <span>Trusted Issuers</span>
            <Landmark className="w-4 h-4 text-indigo-400" />
          </div>
          <div className="text-3xl font-black text-indigo-400">{stats?.issuers?.total ?? '—'}</div>
          <div className="text-[11px] text-slate-400">
            {stats?.issuers?.active ?? 0} Active • {stats?.issuers?.onChain ?? 0} On-Chain
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400 font-semibold flex justify-between">
            <span>Issued Credentials</span>
            <ShieldAlert className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-3xl font-black text-emerald-400">{stats?.credentials?.total ?? '—'}</div>
          <div className="text-[11px] text-slate-400">
            {stats?.credentials?.byStatus?.ACTIVE ?? 0} Active • {stats?.credentials?.byStatus?.REVOKED ?? 0} Revoked
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400 font-semibold flex justify-between">
            <span>Verification Attempts</span>
            <Activity className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-3xl font-black text-amber-400">{stats?.verifications?.totalAttempts ?? '—'}</div>
          <div className="text-[11px] text-slate-400">
            {stats?.verifications?.valid ?? 0} Valid • {stats?.verifications?.replayAttempts ?? 0} Replays Blocked
          </div>
        </div>
      </div>

      {/* Expiration & Email Reminder Statistics */}
      {expStats && (
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-400" />
            <span>Credential Expiration, Renewals &amp; Email Reminder Statistics</span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Active</div>
              <div className="text-xl font-black text-emerald-400">{expStats.credentials?.active ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Expiring Soon</div>
              <div className="text-xl font-black text-amber-400">{expStats.credentials?.expiringSoon ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Expired</div>
              <div className="text-xl font-black text-orange-400">{expStats.credentials?.expired ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Emails Sent</div>
              <div className="text-xl font-black text-cyan-400">{expStats.reminders?.sent ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Emails Failed</div>
              <div className="text-xl font-black text-rose-400">{expStats.reminders?.failed ?? 0}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Pending Renewals</div>
              <div className="text-xl font-black text-indigo-400">{expStats.renewals?.pending ?? 0}</div>
            </div>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-cyan-400" />
            <span>Users by Role</span>
          </h2>
          <div className="space-y-3">
            {['ISSUER', 'HOLDER', 'VERIFIER', 'ADMIN'].map((r) => (
              <BarStat
                key={r}
                label={r}
                count={stats?.users?.byRole?.[r] || 0}
                max={maxRole}
                colorClass={
                  r === 'ADMIN'
                    ? 'from-amber-500 to-orange-500'
                    : r === 'ISSUER'
                    ? 'from-indigo-500 to-violet-500'
                    : r === 'VERIFIER'
                    ? 'from-emerald-500 to-teal-500'
                    : 'from-cyan-500 to-blue-500'
                }
              />
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            <span>Credential Distribution</span>
          </h2>
          <div className="space-y-3">
            {['AGE', 'STUDENT', 'KYC', 'HUMAN'].map((t) => (
              <BarStat
                key={t}
                label={t}
                count={stats?.credentials?.byType?.[t] || 0}
                max={maxCredType}
                colorClass="from-emerald-500 to-cyan-500"
              />
            ))}
          </div>
        </div>
      </div>

      {/* Recent Security Events & System Summary */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-amber-400" />
              <span>Recent Security Audit Events</span>
            </h2>
            <Link to="/admin/security-logs" className="text-xs text-cyan-400 hover:text-cyan-300 font-semibold">
              View All &rarr;
            </Link>
          </div>
          <div className="space-y-2">
            {(data?.recentSecurityEvents || []).map((ev) => (
              <div key={ev.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-mono font-bold text-white">{ev.action}</span>
                  <span className="text-slate-400 ml-2">by {ev.user_role}</span>
                  <div className="text-[11px] text-slate-500 font-mono truncate">{ev.resource}</div>
                </div>
                <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${ev.status === 'SUCCESS' ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                  {ev.status}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-3 text-xs">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Server className="w-4 h-4 text-cyan-400" />
            <span>Platform Health</span>
          </h2>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="text-slate-400">Database Engine</div>
            <div className="font-mono text-emerald-400 font-bold">{data?.system?.databaseMode || '—'}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="text-slate-400">Blockchain Registry</div>
            <div className="font-mono text-indigo-300 font-bold">{data?.blockchain?.network || 'Local Fallback'}</div>
          </div>
          <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
            <div className="text-slate-400">Server Uptime</div>
            <div className="font-mono text-cyan-300 font-bold">{data?.system?.uptimeSeconds ?? 0}s</div>
          </div>
          <Link to="/admin/system-health" className="cyber-btn-secondary w-full text-xs">
            Inspect Full System Health
          </Link>
        </div>
      </div>
    </div>
  );
}

export function AdminUsersRolesPage() {
  const { user: currentAdmin } = useAuth();
  const { notify } = useAccessibility();
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState(null);

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiService.getAdminUsers();
      setUsers(res.users || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message || 'Failed to load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadUsers();
  }, []);

  const handleToggleStatus = async (targetUser) => {
    const nextActive = !targetUser.isActive;
    if (!window.confirm(`${nextActive ? 'Activate' : 'Deactivate'} account ${targetUser.email}?`)) return;
    setBusyId(targetUser.id);
    setError(null);
    try {
      const res = await apiService.updateUserStatus(targetUser.id, nextActive);
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.user : u)));
      notify({ type: 'success', message: res.message });
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setBusyId(null);
    }
  };

  const handleRoleChange = async (targetUser, newRole) => {
    if (newRole === targetUser.role) return;
    if (!window.confirm(`Change role for ${targetUser.email} from ${targetUser.role} to ${newRole}?`)) return;
    setBusyId(targetUser.id);
    setError(null);
    try {
      const res = await apiService.updateUserRole(targetUser.id, newRole);
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? res.user : u)));
      notify({ type: 'success', message: res.message });
    } catch (err) {
      const msg = err.response?.data?.error || err.message;
      setError(msg);
      notify({ type: 'error', message: msg });
    } finally {
      setBusyId(null);
    }
  };

  const filtered = users.filter((u) => {
    const matchesRole = roleFilter === 'ALL' || u.role === roleFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch = !q || u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
    return matchesRole && matchesSearch;
  });

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white">User & Role Management</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Search users, activate/deactivate accounts, and manage RBAC role assignments with full audit logging.
          </p>
        </div>
        <button type="button" onClick={loadUsers} disabled={loading} className="cyber-btn-secondary text-xs px-3.5 py-2">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search by username or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="cyber-input pl-9 text-xs py-2.5"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="ALL">All Roles</option>
          <option value="ISSUER">ISSUER</option>
          <option value="HOLDER">HOLDER</option>
          <option value="VERIFIER">VERIFIER</option>
          <option value="ADMIN">ADMIN</option>
        </select>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90">
        <table className="w-full text-left text-xs min-w-[660px]">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="py-3 px-4">ID</th>
              <th className="py-3 px-4">Username</th>
              <th className="py-3 px-4">Email</th>
              <th className="py-3 px-4">Role Assignment</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-slate-200">
            {filtered.map((u) => {
              const isSelf = String(u.id) === String(currentAdmin?.id);
              return (
                <tr key={u.id}>
                  <td className="py-3 px-4 font-mono text-slate-400">{u.id}</td>
                  <td className="py-3 px-4 font-semibold">
                    {u.username}
                    {isSelf && <span className="ml-2 text-[10px] text-cyan-400">(You)</span>}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-300">{u.email}</td>
                  <td className="py-3 px-4">
                    <select
                      value={u.role}
                      disabled={busyId === u.id}
                      onChange={(e) => handleRoleChange(u, e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1 text-[11px] font-bold text-cyan-300"
                    >
                      <option value="ISSUER">ISSUER</option>
                      <option value="HOLDER">HOLDER</option>
                      <option value="VERIFIER">VERIFIER</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${u.isActive ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                      {u.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      disabled={busyId === u.id || (isSelf && u.isActive)}
                      onClick={() => handleToggleStatus(u)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border disabled:opacity-40 ${
                        u.isActive
                          ? 'bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/25'
                          : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                      }`}
                    >
                      {u.isActive ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                      <span>{u.isActive ? 'Deactivate' : 'Activate'}</span>
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminIssuersVerifiersPage() {
  const [issuers, setIssuers] = useState([]);
  const [verifiers, setVerifiers] = useState({ accounts: [], verifierActivity: [] });
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([apiService.getIssuers(), apiService.getAdminVerifiers()])
      .then(([iss, ver]) => {
        setIssuers(iss.issuers || []);
        setVerifiers(ver || { accounts: [], verifierActivity: [] });
      })
      .catch((err) => setError(err.response?.data?.error || err.message));
  }, []);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-white">Issuers & Verifiers Directory</h1>
        <p className="text-xs sm:text-sm text-slate-400">
          Monitor trusted issuing authorities and relying-party verifier activity across the platform.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Landmark className="w-4 h-4 text-indigo-400" />
          <span>Registered Trusted Issuers ({issuers.length})</span>
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs min-w-[540px]">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Name</th>
                <th className="py-2.5 px-3">Issuer ID</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">On-Chain</th>
                <th className="py-2.5 px-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {issuers.map((i) => (
                <tr key={i.issuer_id}>
                  <td className="py-2.5 px-3 font-semibold text-white">{i.name}</td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-cyan-300">{i.issuer_id}</td>
                  <td className="py-2.5 px-3">{i.issuer_type}</td>
                  <td className="py-2.5 px-3 font-mono text-[10px] text-indigo-300">
                    {i.onchain_address ? `${i.onchain_address.slice(0, 12)}...` : 'Local'}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${i.is_active ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'}`}>
                      {i.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-5 sm:p-6 space-y-4">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>Verifier Accounts & Activity</span>
        </h2>
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs min-w-[540px]">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-3">Verifier</th>
                <th className="py-2.5 px-3">Total Checks</th>
                <th className="py-2.5 px-3">Valid</th>
                <th className="py-2.5 px-3">Rejected</th>
                <th className="py-2.5 px-3">Replays</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 text-slate-300">
              {verifiers.verifierActivity.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-5 text-center text-slate-400">
                    No verifier activity recorded yet. Accounts registered: {verifiers.accounts.length}.
                  </td>
                </tr>
              ) : (
                verifiers.verifierActivity.map((v) => (
                  <tr key={v.verifierId}>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-white">{v.verifierName}</div>
                      <div className="text-[10px] font-mono text-slate-400">{v.verifierId}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">{v.total}</td>
                    <td className="py-2.5 px-3 font-mono text-emerald-400">{v.valid}</td>
                    <td className="py-2.5 px-3 font-mono text-rose-400">{v.rejected}</td>
                    <td className="py-2.5 px-3 font-mono text-amber-400">{v.replayAttempts}</td>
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

export function AdminSecurityLogsPage() {
  const [logs, setLogs] = useState([]);
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [actionSearch, setActionSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = { limit: 100 };
      if (roleFilter) params.role = roleFilter;
      if (statusFilter) params.status = statusFilter;
      if (actionSearch.trim()) params.action = actionSearch.trim();
      const res = await apiService.getAdminAuditLogs(params);
      setLogs(res.logs || []);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [roleFilter, statusFilter]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white">Security Audit Logs</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Admin-only audit trail for logins, logouts, registrations, invalid JWTs, HTTP 403 denials, and role changes.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="cyber-btn-secondary text-xs px-3.5 py-2">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input
          type="text"
          placeholder="Filter action (e.g. LOGIN, FORBIDDEN)..."
          value={actionSearch}
          onChange={(e) => setActionSearch(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && load()}
          className="cyber-input text-xs py-2"
        />
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All Roles</option>
          <option value="ADMIN">ADMIN</option>
          <option value="ISSUER">ISSUER</option>
          <option value="HOLDER">HOLDER</option>
          <option value="VERIFIER">VERIFIER</option>
          <option value="UNAUTHENTICATED">UNAUTHENTICATED</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200"
        >
          <option value="">All Statuses</option>
          <option value="SUCCESS">SUCCESS</option>
          <option value="FAILURE">FAILURE</option>
          <option value="DENIED">DENIED</option>
        </select>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/90">
        <table className="w-full text-left text-xs min-w-[680px] font-mono">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 font-sans">
            <tr>
              <th className="py-2.5 px-3">Timestamp</th>
              <th className="py-2.5 px-3">User ID</th>
              <th className="py-2.5 px-3">Role</th>
              <th className="py-2.5 px-3">Action</th>
              <th className="py-2.5 px-3">Resource</th>
              <th className="py-2.5 px-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70 text-slate-300">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-slate-400 font-sans">
                  No matching security events found.
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3">{l.user_id || 'anon'}</td>
                  <td className="py-2.5 px-3 text-cyan-400">{l.user_role}</td>
                  <td className="py-2.5 px-3 font-bold text-white">{l.action}</td>
                  <td className="py-2.5 px-3 text-slate-400">{l.resource || '—'}</td>
                  <td className={`py-2.5 px-3 font-bold ${l.status === 'SUCCESS' ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {l.status}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function AdminSystemHealthPage() {
  const [health, setHealth] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiService.getSystemHealth();
      setHealth(res);
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-white">System Health & Service Telemetry</h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Live backend status, database query latency, memory footprint, and blockchain registry connectivity.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="cyber-btn-secondary text-xs px-3.5 py-2">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Recheck</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-emerald-500/30 space-y-1">
          <div className="text-xs text-slate-400">API Status</div>
          <div className="text-2xl font-black text-emerald-400">{health?.status || '—'}</div>
          <div className="text-[11px] font-mono text-slate-400">{health?.nodeVersion}</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400">Database</div>
          <div className="text-xl font-black text-cyan-400">{health?.database?.status || '—'}</div>
          <div className="text-[11px] text-slate-400">
            {health?.database?.mode} • {health?.database?.latencyMs ?? 0}ms
          </div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400">Memory (Heap / RSS)</div>
          <div className="text-xl font-black text-indigo-400">
            {health?.memory?.heapUsedMb ?? 0} / {health?.memory?.rssMb ?? 0} MB
          </div>
          <div className="text-[11px] text-slate-400">Total Heap: {health?.memory?.heapTotalMb ?? 0} MB</div>
        </div>
        <div className="p-5 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1">
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <Link2 className="w-3.5 h-3.5 text-indigo-400" />
            <span>Blockchain Mode</span>
          </div>
          <div className="text-sm font-bold text-white truncate">{health?.blockchain?.network || 'Local Mode'}</div>
          <div className="text-[11px] text-slate-400">Uptime: {health?.uptimeSeconds ?? 0}s</div>
        </div>
      </div>
    </div>
  );
}
