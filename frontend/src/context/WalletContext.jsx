import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiService } from '../services/api';
import {
  LOCAL_STORAGE_KEY,
  LEGACY_STORAGE_KEY,
  loadWalletState,
  saveWalletState,
  addCredentialEntry,
  removeCredentialEntry,
  applyStatusUpdates,
} from '../utils/walletStore';

const WalletContext = createContext();

function getStorage() {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function WalletProvider({ children }) {
  const [currentRole, setCurrentRole] = useState('user'); // 'user' | 'issuer' | 'verifier' | 'student' | 'admin'
  const [walletState, setWalletState] = useState(() => loadWalletState(getStorage()));
  const [walletError, setWalletError] = useState(null);
  const [activeChallenge, setActiveChallenge] = useState(null);
  const [consentModalOpen, setConsentModalOpen] = useState(false);
  const [verificationResult, setVerificationResult] = useState(null);
  const lastSyncedIdsRef = useRef('');

  const { credentials, activeCredentialId } = walletState;

  // Surface any storage load error once on mount
  useEffect(() => {
    if (walletState.error) {
      setWalletError(walletState.error);
    }
  }, [walletState.error]);

  // Persist credentials cleanly preserving exact zktrust_wallet_data_v2 schema
  const persistState = useCallback((nextCredentials, nextActiveId) => {
    const res = saveWalletState(getStorage(), nextCredentials, nextActiveId);
    if (!res.ok) {
      setWalletError(res.error);
    }
  }, []);

  const setActiveCredentialId = useCallback(
    (credentialId) => {
      setWalletState((prev) => {
        const next = { ...prev, activeCredentialId: credentialId };
        persistState(next.credentials, next.activeCredentialId);
        return next;
      });
    },
    [persistState]
  );

  const walletStateRef = useRef(walletState);
  walletStateRef.current = walletState;

  const addCredential = useCallback(
    (newCred, newPrivateData) => {
      const res = addCredentialEntry(walletStateRef.current, newCred, newPrivateData);
      if (res.error) {
        setWalletError(res.error);
        return { added: false, duplicate: false, error: res.error };
      }

      setWalletError(null);
      const nextState = {
        credentials: res.credentials,
        activeCredentialId: res.activeCredentialId,
        error: null,
      };
      walletStateRef.current = nextState;
      setWalletState(nextState);
      persistState(res.credentials, res.activeCredentialId);
      return { added: res.added, duplicate: res.duplicate, error: null };
    },
    [persistState]
  );

  // Backward compatibility: saveWalletCredential
  const saveWalletCredential = useCallback(
    (newCred, newPrivateData) => addCredential(newCred, newPrivateData),
    [addCredential]
  );

  const removeCredential = useCallback(
    (credentialId) => {
      const res = removeCredentialEntry(walletStateRef.current, credentialId);
      const nextState = {
        credentials: res.credentials,
        activeCredentialId: res.activeCredentialId,
        error: null,
      };
      walletStateRef.current = nextState;
      setWalletState(nextState);
      persistState(res.credentials, res.activeCredentialId);
    },
    [persistState]
  );

  const updateCredentialStatus = useCallback(
    (credentialId, status, revocationDetails = null) => {
      const res = applyStatusUpdates(walletStateRef.current, [{ credentialId, status, revocationDetails }]);
      if (!res.changed) return;
      const nextState = {
        credentials: res.credentials,
        activeCredentialId: res.activeCredentialId,
        error: null,
      };
      walletStateRef.current = nextState;
      setWalletState(nextState);
      persistState(res.credentials, res.activeCredentialId);
    },
    [persistState]
  );

  const syncWalletRevocations = useCallback(async () => {
    if (credentials.length === 0) return { synced: 0, error: null };
    try {
      const ids = credentials.map((c) => c.credential.credentialId);
      const res = await apiService.batchCheckStatus(ids);
      if (Array.isArray(res.statuses)) {
        setWalletState((prev) => {
          const updated = applyStatusUpdates(prev, res.statuses);
          if (updated.changed) {
            persistState(updated.credentials, updated.activeCredentialId);
          }
          return {
            credentials: updated.credentials,
            activeCredentialId: updated.activeCredentialId,
            error: null,
          };
        });
        return { synced: res.statuses.length, error: null };
      }
      return { synced: 0, error: null };
    } catch (e) {
      const msg = e.response?.data?.error || e.message || 'Could not sync credential statuses.';
      console.warn('Could not auto-sync wallet revocations:', msg);
      return { synced: 0, error: msg };
    }
  }, [credentials, persistState]);

  // Auto-sync revocation statuses whenever the set of stored credential IDs changes
  useEffect(() => {
    if (credentials.length === 0) {
      lastSyncedIdsRef.current = '';
      return;
    }
    const idSignature = credentials
      .map((c) => c.credential.credentialId)
      .sort()
      .join('|');
    if (idSignature && idSignature !== lastSyncedIdsRef.current) {
      lastSyncedIdsRef.current = idSignature;
      syncWalletRevocations();
    }
  }, [credentials, syncWalletRevocations]);

  const clearWallet = useCallback(() => {
    setWalletState({ credentials: [], activeCredentialId: null, error: null });
    setWalletError(null);
    lastSyncedIdsRef.current = '';
    try {
      const storage = getStorage();
      storage?.removeItem(LOCAL_STORAGE_KEY);
      storage?.removeItem(LEGACY_STORAGE_KEY);
    } catch (e) {
      setWalletError(`Failed to clear wallet storage: ${e.message}`);
    }
  }, []);

  // Active credential and private witness data getters
  const activeItem =
    credentials.find((c) => c.credential.credentialId === activeCredentialId) ||
    credentials[0] ||
    null;
  const credential = activeItem ? activeItem.credential : null;
  const privateData = activeItem ? activeItem.privateData : null;

  return (
    <WalletContext.Provider
      value={{
        currentRole,
        setCurrentRole,
        credentials,
        activeCredentialId,
        setActiveCredentialId,
        activeItem,
        credential,
        privateData,
        walletError,
        setWalletError,
        addCredential,
        saveWalletCredential,
        removeCredential,
        updateCredentialStatus,
        syncWalletRevocations,
        clearWallet,
        activeChallenge,
        setActiveChallenge,
        consentModalOpen,
        setConsentModalOpen,
        verificationResult,
        setVerificationResult,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet() {
  const context = useContext(WalletContext);
  if (!context) {
    throw new Error('useWallet must be used within a WalletProvider');
  }
  return context;
}
