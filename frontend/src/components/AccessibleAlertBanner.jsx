import React from 'react';
import { useAccessibility } from '../context/AccessibilityContext';
import AlertNotification from './AlertNotification';

export default function AccessibleAlertBanner() {
  const { alerts, dismissAlert } = useAccessibility();

  if (!alerts.length) return null;

  return (
    <div
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:w-full sm:max-w-sm z-50 space-y-2.5 pointer-events-none"
      aria-label="Notifications"
    >
      {alerts.map((alert) => (
        <AlertNotification key={alert.id} alert={alert} onDismiss={dismissAlert} />
      ))}
    </div>
  );
}
