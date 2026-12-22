import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';

export const ONBOARDING_STORAGE_KEY = 'zktrust_onboarding_completed';

const OnboardingContext = createContext(null);

export function OnboardingProvider({ children }) {
  const [isOpen, setIsOpen] = useState(() => {
    try {
      return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) !== 'true';
    } catch {
      return false;
    }
  });

  const completeOnboarding = useCallback(() => {
    setIsOpen(false);
    try {
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  const replayOnboarding = useCallback(() => {
    setIsOpen(true);
  }, []);

  const skipOnboarding = useCallback(() => {
    completeOnboarding();
  }, [completeOnboarding]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') skipOnboarding();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, skipOnboarding]);

  return (
    <OnboardingContext.Provider
      value={{
        onboardingOpen: isOpen,
        completeOnboarding,
        skipOnboarding,
        replayOnboarding,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const ctx = useContext(OnboardingContext);
  if (!ctx) {
    throw new Error('useOnboarding must be used within OnboardingProvider');
  }
  return ctx;
}

export default OnboardingProvider;
