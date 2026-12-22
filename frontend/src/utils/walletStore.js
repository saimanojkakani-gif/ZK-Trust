/**
 * Pure multi-credential wallet state helpers for ZK-Trust.
 *
 * Storage format intentionally preserved verbatim so client-side Groth16
 * proof generation remains 100% compatible:
 *   localStorage['zktrust_wallet_data_v2'] = { credentials: [...], activeCredentialId }
 *
 * SECURITY NOTE (Prototype Limitation):
 * privateData (age, DOB, student ID, secret salt) is persisted in browser
 * localStorage in plaintext JSON so credentials survive page refreshes in this demo.
 * Production wallets should encrypt secrets at rest using WebCrypto (AES-GCM)
 * with a user passphrase / passkey or store keys in hardware secure enclaves.
 */

export const LOCAL_STORAGE_KEY = 'zktrust_wallet_data_v2';
export const LEGACY_STORAGE_KEY = 'zktrust_wallet_data';

/**
 * Deduplicates credential entries by credential.credentialId, preserving first occurrence order.
 */
export function deduplicateCredentials(entries) {
  if (!Array.isArray(entries)) return [];
  const seen = new Set();
  const result = [];

  for (const item of entries) {
    const id = item?.credential?.credentialId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push(item);
  }

  return result;
}

/**
 * Computes effective display status taking expiry and revocation into account.
 */
export function getEffectiveCredentialStatus(credential, now = new Date()) {
  if (!credential) return 'UNKNOWN';
  if (credential.status === 'REVOKED') return 'REVOKED';
  if (credential.expiresAt && new Date(credential.expiresAt).getTime() < now.getTime()) {
    return 'EXPIRED';
  }
  return credential.status || 'ACTIVE';
}

/**
 * Computes human-readable remaining validity and expiring-soon flag (<= 7 UTC calendar days).
 */
export function getRemainingValidityInfo(expiresAt, now = new Date()) {
  if (!expiresAt) {
    return { daysRemaining: null, label: 'Unknown', isExpiringSoon: false, isExpired: false };
  }
  const exp = new Date(expiresAt);
  if (Number.isNaN(exp.getTime())) {
    return { daysRemaining: null, label: 'Invalid date', isExpiringSoon: false, isExpired: false };
  }
  if (exp.getTime() <= now.getTime()) {
    return { daysRemaining: 0, label: 'Expired', isExpiringSoon: false, isExpired: true };
  }
  const expDay = Date.UTC(exp.getUTCFullYear(), exp.getUTCMonth(), exp.getUTCDate());
  const nowDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const daysRemaining = Math.max(0, Math.round((expDay - nowDay) / (24 * 60 * 60 * 1000)));
  const label =
    daysRemaining === 0
      ? 'Expires today'
      : daysRemaining === 1
      ? '1 day remaining'
      : `${daysRemaining} days remaining`;
  return {
    daysRemaining,
    label,
    isExpiringSoon: daysRemaining >= 0 && daysRemaining <= 7,
    isExpired: false,
  };
}

/**
 * Restores wallet state from a Storage-compatible object (window.localStorage).
 */
export function loadWalletState(storage) {
  if (!storage) {
    return { credentials: [], activeCredentialId: null, error: null };
  }

  try {
    const savedV2 = storage.getItem(LOCAL_STORAGE_KEY);
    if (savedV2) {
      const parsed = JSON.parse(savedV2);
      if (Array.isArray(parsed?.credentials) && parsed.credentials.length > 0) {
        const deduped = deduplicateCredentials(parsed.credentials);
        const hasActive = deduped.some((c) => c.credential.credentialId === parsed.activeCredentialId);
        return {
          credentials: deduped,
          activeCredentialId: hasActive
            ? parsed.activeCredentialId
            : deduped[0]?.credential?.credentialId || null,
          error: null,
        };
      }
      if (Array.isArray(parsed?.credentials)) {
        return { credentials: [], activeCredentialId: null, error: null };
      }
    }

    // Fallback: legacy single credential format
    const legacySaved = storage.getItem(LEGACY_STORAGE_KEY);
    if (legacySaved) {
      const parsed = JSON.parse(legacySaved);
      if (parsed?.credential?.credentialId && parsed?.privateData) {
        return {
          credentials: [{ credential: parsed.credential, privateData: parsed.privateData }],
          activeCredentialId: parsed.credential.credentialId,
          error: null,
        };
      }
    }

    return { credentials: [], activeCredentialId: null, error: null };
  } catch (err) {
    return {
      credentials: [],
      activeCredentialId: null,
      error: `Could not restore saved wallet data: ${err.message}`,
    };
  }
}

/**
 * Persists wallet state to storage preserving exact zktrust_wallet_data_v2 schema.
 */
export function saveWalletState(storage, credentials, activeCredentialId) {
  if (!storage) return { ok: true, error: null };
  try {
    storage.setItem(
      LOCAL_STORAGE_KEY,
      JSON.stringify({ credentials, activeCredentialId })
    );
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to save wallet to browser storage: ${err.message}`,
    };
  }
}

/**
 * Adds a credential without overwriting previously stored credentials.
 * Prevents duplicate credentialId entries from being inserted.
 */
export function addCredentialEntry(state, newCred, newPrivateData) {
  const credentialId = newCred?.credentialId;
  if (!credentialId || typeof credentialId !== 'string') {
    return {
      credentials: state.credentials,
      activeCredentialId: state.activeCredentialId,
      added: false,
      duplicate: false,
      error: 'Cannot add credential: missing valid credentialId.',
    };
  }

  const current = deduplicateCredentials(state.credentials);
  const existing = current.find((c) => c.credential.credentialId === credentialId);

  if (existing) {
    return {
      credentials: current,
      activeCredentialId: credentialId,
      added: false,
      duplicate: true,
      error: null,
    };
  }

  const updated = [{ credential: newCred, privateData: newPrivateData }, ...current];
  return {
    credentials: updated,
    activeCredentialId: credentialId,
    added: true,
    duplicate: false,
    error: null,
  };
}

/**
 * Removes a single credential by ID and selects the next available credential cleanly.
 */
export function removeCredentialEntry(state, credentialId) {
  const updated = state.credentials.filter((c) => c.credential.credentialId !== credentialId);
  const stillActive = updated.some((c) => c.credential.credentialId === state.activeCredentialId);
  const nextActive = stillActive
    ? state.activeCredentialId
    : updated.length > 0
    ? updated[0].credential.credentialId
    : null;

  return {
    credentials: updated,
    activeCredentialId: nextActive,
  };
}

/**
 * Applies batch or single revocation/expiry status updates without touching privateData.
 */
export function applyStatusUpdates(state, statuses) {
  if (!Array.isArray(statuses) || statuses.length === 0) {
    return { credentials: state.credentials, activeCredentialId: state.activeCredentialId, changed: false };
  }

  let changed = false;
  const updated = state.credentials.map((item) => {
    const match = statuses.find((s) => s.credentialId === item.credential.credentialId);
    if (!match) return item;

    const statusChanged = match.status && match.status !== item.credential.status;
    const revChanged =
      JSON.stringify(match.revocationDetails || null) !==
      JSON.stringify(item.credential.revocationDetails || null);

    if (!statusChanged && !revChanged) return item;

    changed = true;
    return {
      ...item,
      credential: {
        ...item.credential,
        status: match.status || item.credential.status,
        revocationDetails: match.revocationDetails || null,
      },
    };
  });

  return {
    credentials: updated,
    activeCredentialId: state.activeCredentialId,
    changed,
  };
}
