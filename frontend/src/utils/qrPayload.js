/**
 * Privacy-preserving QR payload helpers for ZK-Trust.
 *
 * Ensures QR codes contain ONLY minimal protocol/session metadata or
 * public cryptographic credential fields — NEVER DOB, exact age,
 * student ID, full name, secret salt, or private witness data.
 */

export const FORBIDDEN_QR_FIELDS = Object.freeze([
  'age',
  'dateOfBirth',
  'dob',
  'studentId',
  'student_id',
  'secret',
  'privateKey',
  'private_key',
  'fullName',
  'full_name',
  'idDocument',
  'idNumber',
  'id_number',
  'password',
  'witness',
  'privateData',
]);

/**
 * Checks whether an object contains any forbidden personal/private fields recursively.
 */
export function findSensitiveQrFields(value, path = '') {
  if (!value || typeof value !== 'object') return [];
  const found = [];

  for (const [key, val] of Object.entries(value)) {
    const currentPath = path ? `${path}.${key}` : key;
    if (FORBIDDEN_QR_FIELDS.includes(key)) {
      found.push(currentPath);
    }
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      found.push(...findSensitiveQrFields(val, currentPath));
    }
  }

  return found;
}

/**
 * Builds a strictly allowlisted, privacy-minimal QR payload for exporting
 * a wallet credential (public commitment + Ed25519 signature only).
 */
export function buildCredentialQrPayload(credential) {
  if (!credential || typeof credential !== 'object') {
    throw new Error('Credential object is required to build a QR payload.');
  }

  return {
    protocol: 'zktrust-v1',
    action: 'present-credential',
    credentialId: credential.credentialId,
    issuerId: credential.issuerId,
    credentialType: credential.credentialType || 'AGE',
    commitment: credential.commitment,
    issuedAt: credential.issuedAt,
    expiresAt: credential.expiresAt,
    issuerSignature: credential.issuerSignature,
  };
}

/**
 * Builds the canonical JSON string encoded inside a verifier challenge QR code.
 * Uses only the fields created by POST /api/verifier/qr-session.
 */
export function buildSessionQrPayloadString(qrSession) {
  if (!qrSession) return '';

  let sourceObj = null;
  if (typeof qrSession.qrPayload === 'string' && qrSession.qrPayload.trim()) {
    try {
      sourceObj = JSON.parse(qrSession.qrPayload);
    } catch {
      return '';
    }
  } else if (qrSession.sessionId) {
    sourceObj = {
      protocol: 'zktrust-v1',
      action: 'verify-credential',
      sessionId: qrSession.sessionId,
      verifierId: qrSession.verifierId,
      verifierName: qrSession.verifierName,
      credentialType: qrSession.credentialType,
      requiredClaims: qrSession.requiredClaims,
      nonce: qrSession.nonce,
      expiresAt: qrSession.expiresAt,
    };
  }

  if (!sourceObj || !sourceObj.sessionId) return '';

  // Strictly allowlist session challenge fields to prevent accidental PII leakage
  const safePayload = {
    protocol: sourceObj.protocol || 'zktrust-v1',
    action: sourceObj.action || 'verify-credential',
    sessionId: sourceObj.sessionId,
    verifierId: sourceObj.verifierId,
    verifierName: sourceObj.verifierName,
    credentialType: sourceObj.credentialType,
    requiredClaims: sourceObj.requiredClaims || {},
    nonce: sourceObj.nonce,
    expiresAt: sourceObj.expiresAt,
  };

  return JSON.stringify(safePayload);
}

/**
 * Parses a scanned/pasted QR string.
 * Supports:
 *  - ZK-Trust JSON session challenge payloads
 *  - zktrust://verify?sessionId=...&type=...&nonce=... deep links
 *  - ZK-Trust JSON exported credential payloads (flagged distinctly)
 */
export function parseQrPayload(rawInput) {
  if (typeof rawInput !== 'string' || !rawInput.trim()) {
    return { valid: false, kind: null, error: 'QR payload is empty.' };
  }

  const text = rawInput.trim();

  // Case 1: Deep link format (zktrust://verify?sessionId=...&type=...&nonce=...)
  if (text.toLowerCase().startsWith('zktrust://')) {
    try {
      const normalized = text.replace(/^zktrust:\/\//i, 'https://zktrust.local/');
      const url = new URL(normalized);
      const sessionId = url.searchParams.get('sessionId');
      const credentialType = url.searchParams.get('type') || undefined;
      const nonce = url.searchParams.get('nonce') || undefined;

      if (!sessionId || !sessionId.startsWith('qr_sess_')) {
        return {
          valid: false,
          kind: null,
          error: 'Deep link does not contain a valid ZK-Trust QR session ID.',
        };
      }

      return {
        valid: true,
        kind: 'session',
        session: {
          protocol: 'zktrust-v1',
          action: 'verify-credential',
          sessionId,
          credentialType,
          nonce,
        },
      };
    } catch {
      return {
        valid: false,
        kind: null,
        error: 'Malformed zktrust:// deep link.',
      };
    }
  }

  // Case 2: JSON payload
  try {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        valid: false,
        kind: null,
        error: 'QR code JSON must represent an object.',
      };
    }

    if (parsed.action === 'present-credential' || (parsed.credentialId && !parsed.sessionId)) {
      return {
        valid: false,
        kind: 'credential',
        error:
          'This QR code contains an exported credential rather than a verifier challenge session. Scan a Verifier Terminal QR code instead.',
      };
    }

    if (!parsed.sessionId || typeof parsed.sessionId !== 'string') {
      return {
        valid: false,
        kind: null,
        error: 'QR payload is missing required "sessionId" field.',
      };
    }

    const sensitive = findSensitiveQrFields(parsed);
    if (sensitive.length > 0) {
      return {
        valid: false,
        kind: null,
        error: `Rejected unsafe QR payload containing unexpected private field(s): ${sensitive.join(', ')}.`,
      };
    }

    return {
      valid: true,
      kind: 'session',
      session: {
        protocol: parsed.protocol || 'zktrust-v1',
        action: parsed.action || 'verify-credential',
        sessionId: parsed.sessionId,
        verifierId: parsed.verifierId,
        verifierName: parsed.verifierName,
        credentialType: parsed.credentialType,
        requiredClaims: parsed.requiredClaims,
        nonce: parsed.nonce,
        expiresAt: parsed.expiresAt,
      },
    };
  } catch {
    return {
      valid: false,
      kind: null,
      error: 'Unrecognized QR payload format. Provide a valid ZK-Trust JSON session payload or zktrust:// deep link.',
    };
  }
}
