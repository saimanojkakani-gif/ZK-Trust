import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft, Loader2 } from 'lucide-react';
import { useAuth, getDashboardPathForRole } from '../context/AuthContext';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
        <p className="text-xs font-semibold">Verifying authenticated session...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  return children;
}

export function RoleProtectedRoute({ allowedRoles = [], children }) {
  const { isAuthenticated, loading, user, hasRole } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 text-slate-400">
        <Loader2 className="w-7 h-7 animate-spin text-cyan-400" />
        <p className="text-xs font-semibold">Checking role authorization...</p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }

  if (allowedRoles.length > 0 && !hasRole(...allowedRoles)) {
    const homePath = getDashboardPathForRole(user?.role);
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div
          role="alert"
          className="rounded-2xl bg-rose-950/30 border border-rose-500/40 p-8 text-center space-y-5 shadow-2xl"
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7 text-rose-400" />
          </div>
          <div className="space-y-2">
            <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-500/20 text-rose-300 border border-rose-500/30">
              HTTP 403 • Forbidden
            </span>
            <h1 className="text-2xl font-extrabold text-white">Access Denied</h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Your authenticated role (<strong className="text-cyan-300">{user?.role}</strong>) is not authorized to
              access this portal. Required role:{' '}
              <strong className="text-rose-300">{allowedRoles.join(' or ')}</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Link to={homePath} className="cyber-btn-primary text-xs px-5 py-2.5">
              <ArrowLeft className="w-4 h-4" />
              <span>Go to My {user?.role} Dashboard</span>
            </Link>
            <Link to="/" className="cyber-btn-secondary text-xs px-4 py-2.5">
              <span>Home</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
