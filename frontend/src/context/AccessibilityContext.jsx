import React from 'react';
import { AlertProvider, useAlerts } from './AlertProvider';
import { OnboardingProvider, useOnboarding, ONBOARDING_STORAGE_KEY } from '../components/onboarding/OnboardingProvider';

export const ONBOARDING_COMPLETED_KEY = ONBOARDING_STORAGE_KEY;

/**
 * Backward-compatible AccessibilityProvider composing AlertProvider + OnboardingProvider.
 * All existing useAccessibility() consumers keep working unchanged while gaining opt-in audio,
 * volume control, 5 alert categories (including 'security'), deduplication, and 5-step onboarding.
 */
export function AccessibilityProvider({ children }) {
  return (
    <AlertProvider>
      <OnboardingProvider>{children}</OnboardingProvider>
    </AlertProvider>
  );
}

export function useAccessibility() {
  const alerts = useAlerts();
  const onboarding = useOnboarding();
  return {
    ...alerts,
    ...onboarding,
  };
}

export default AccessibilityProvider;
