import React from 'react';
import OnboardingWizard from './onboarding/OnboardingWizard';

/**
 * Backward-compatible wrapper delegating to the modular 5-step OnboardingWizard.
 */
export default function OnboardingModal() {
  return <OnboardingWizard />;
}
