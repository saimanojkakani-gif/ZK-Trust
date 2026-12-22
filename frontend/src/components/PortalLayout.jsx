import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Shield,
  LogOut,
  Menu,
  X,
  Bell,
  Home,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useAccessibility } from '../context/AccessibilityContext';
import LanguageSwitcher from './LanguageSwitcher';

export default function PortalLayout({
  portalTitle,
  portalBadge,
  accentClass = 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
  activeNavClass = 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
  navItems = [],
  quickLinks = [],
}) {
  const { user, logout } = useAuth();
  const { alerts, notify } = useAccessibility();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    notify({ type: 'info', message: 'Signed out successfully.' });
    navigate('/login', { replace: true });
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand + Portal Badge */}
      <div className="p-4 border-b border-slate-800/80 space-y-3">
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="p-2 rounded-xl bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/30">
            <Shield className="w-5 h-5 text-cyan-400" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white leading-tight">ZK-Trust</div>
            <div className="text-[10px] text-slate-400 truncate">{portalTitle}</div>
          </div>
        </Link>
        <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${accentClass}`}>
          <span className="w-1.5 h-1.5 rounded-full bg-current" />
          <span>{portalBadge}</span>
        </div>
      </div>

      {/* Navigation Links */}
      <nav aria-label={`${portalTitle} navigation`} className="flex-1 overflow-y-auto p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold border transition-all ${
                  isActive
                    ? activeNavClass
                    : 'text-slate-300 border-transparent hover:bg-slate-800/70 hover:text-white'
                }`
              }
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}

        {quickLinks.length > 0 && (
          <div className="pt-4 mt-4 border-t border-slate-800/80 space-y-1">
            <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Cross-Portal Access
            </div>
            {quickLinks.map((q) => {
              const QIcon = q.icon;
              return (
                <Link
                  key={q.to}
                  to={q.to}
                  onClick={() => setSidebarOpen(false)}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-[11px] font-semibold text-slate-400 hover:text-white hover:bg-slate-800/60 transition-all"
                >
                  <QIcon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{q.label}</span>
                </Link>
              );
            })}
          </div>
        )}
      </nav>

      {/* Profile & Logout Footer */}
      <div className="p-3 border-t border-slate-800/80 space-y-2.5 bg-slate-950/60">
        {user && (
          <div className="px-2.5 py-2 rounded-xl bg-slate-900/90 border border-slate-800">
            <div className="text-xs font-bold text-white truncate">{user.username}</div>
            <div className="text-[10px] font-mono text-slate-400 truncate">{user.email}</div>
            <div className="mt-1 inline-block px-2 py-0.5 rounded text-[9px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              {user.role}
            </div>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Link
            to="/"
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-slate-300 text-[11px] font-semibold border border-slate-800"
          >
            <Home className="w-3.5 h-3.5" />
            <span>Site</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-[11px] font-semibold border border-rose-500/30"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#070b14] text-slate-100 overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 flex-col border-r border-slate-800/80 bg-[#0a101d] sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0a101d] border-r border-slate-800 h-full z-10 shadow-2xl">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Close portal menu"
              className="absolute top-3 right-3 p-1.5 rounded-lg bg-slate-900 text-slate-300 hover:text-white border border-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Portal Header */}
        <header className="sticky top-0 z-30 h-14 px-3 sm:px-6 border-b border-slate-800/80 bg-[#070b14]/90 backdrop-blur-md flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open portal menu"
              className="lg:hidden p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-white truncate">{portalTitle}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <LanguageSwitcher compact />
            </div>
            <div
              className="relative p-2 rounded-lg bg-slate-900 border border-slate-800 text-slate-300"
              title="Notifications"
            >
              <Bell className="w-3.5 h-3.5" />
              {alerts.length > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-cyan-500 text-black text-[9px] font-black flex items-center justify-center">
                  {alerts.length}
                </span>
              )}
            </div>
            {user && (
              <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-900 text-slate-200 border border-slate-700">
                {user.username} ({user.role})
              </span>
            )}
          </div>
        </header>

        {/* Outlet Content */}
        <main className="flex-1 min-w-0 pb-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
