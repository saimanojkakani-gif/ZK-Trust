import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, ShieldAlert, X } from 'lucide-react';

export const ALERT_STYLES = {
  success: {
    container: 'bg-emerald-950/95 border-emerald-400/70 text-emerald-50',
    badge: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50',
    icon: CheckCircle2,
    iconColor: 'text-emerald-400',
    ariaRole: 'status',
    ariaLive: 'polite',
    defaultLabel: 'Success',
  },
  error: {
    container: 'bg-rose-950/95 border-rose-400/70 text-rose-50',
    badge: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
    icon: AlertCircle,
    iconColor: 'text-rose-400',
    ariaRole: 'alert',
    ariaLive: 'assertive',
    defaultLabel: 'Error',
  },
  warning: {
    container: 'bg-amber-950/95 border-amber-400/70 text-amber-50',
    badge: 'bg-amber-500/25 text-amber-200 border-amber-400/50',
    icon: AlertTriangle,
    iconColor: 'text-amber-400',
    ariaRole: 'alert',
    ariaLive: 'assertive',
    defaultLabel: 'Warning',
  },
  info: {
    container: 'bg-blue-950/95 border-blue-400/70 text-blue-50',
    badge: 'bg-blue-500/25 text-blue-200 border-blue-400/50',
    icon: Info,
    iconColor: 'text-blue-400',
    ariaRole: 'status',
    ariaLive: 'polite',
    defaultLabel: 'Information',
  },
  security: {
    container: 'bg-red-950 border-2 border-amber-400 text-white shadow-red-950/80',
    badge: 'bg-amber-400 text-black border-amber-300',
    icon: ShieldAlert,
    iconColor: 'text-amber-300',
    ariaRole: 'alert',
    ariaLive: 'assertive',
    defaultLabel: 'Security Alert',
  },
};

export default function AlertNotification({ alert, onDismiss }) {
  const { t } = useTranslation();
  const cfg = ALERT_STYLES[alert.type] || ALERT_STYLES.info;
  const Icon = cfg.icon;
  const statusLabel = t(`accessibility.status.${alert.type}`, cfg.defaultLabel);

  return (
    <div
      role={cfg.ariaRole}
      aria-live={cfg.ariaLive}
      aria-atomic="true"
      className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-2xl backdrop-blur-md break-words ${cfg.container}`}
    >
      <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${cfg.iconColor}`} aria-hidden="true" />
      <div className="flex-1 min-w-0 space-y-1">
        <span className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${cfg.badge}`}>
          {statusLabel}
        </span>
        <p className="text-xs sm:text-sm font-medium leading-snug break-words">{alert.message}</p>
      </div>
      {typeof onDismiss === 'function' && (
        <button
          type="button"
          onClick={() => onDismiss(alert.id)}
          aria-label={t('accessibility.dismissAlert', 'Dismiss notification')}
          className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors focus:outline-none focus:ring-2 focus:ring-cyan-400 shrink-0"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
