import crypto from 'crypto';
import {
  generateVerificationNonce,
  verifyCredentialSignature,
} from '../services/cryptoService.js';
import { verifyGroth16Proof } from '../services/zkVerifier.js';
import { recordPerformanceMetric } from '../services/analyticsService.js';
import { isCredentialExpired, syncExpiredCredentials } from '../services/credentialLifecycleService.js';
import { query } from '../db/index.js';
import { config } from '../config/index.js';

// In-process locks guarding atomic nonce/nullifier consumption against concurrent replay races
const consumingRequests = new Set();
const consumingNullifiers = new Set();

export const REPLAY_ERROR_MESSAGE =
  'Replay Attack Detected – Verification Challenge Already Used.';

/**
 * Available event presets for the R3 Demo Event Entry Verifier.
 */
export const VERIFIER_EVENTS = Object.freeze([
  {
    eventId: 'evt_hackwithaditya_2026',
    name: 'HackWithAditya 2026 – Main Hall',
    venue: 'Aditya University Auditorium',
    description: 'Privacy-preserving student entry check for registered hackathon participants.',
    verifierId: 'verifier:hackwithaditya-2026',
    verifierName: 'HackWithAditya 2026 Event Gate',
    requiredCredentialType: 'STUDENT',
    requiredClaims: { enrollmentStatus: 'ENROLLED' },
    minAge: 18,
  },
  {
    eventId: 'evt_campus_hackathon',
    name: 'Campus Cybersecurity Summit (18+)',
    venue: 'Innovation Center Hall B',
    description: 'Age eligibility check (18+) using Groth16 zero-knowledge proof without disclosing DOB.',
    verifierId: 'verifier:campus-summit-18',
    verifierName: 'Campus Cybersecurity Summit Gate',
    requiredCredentialType: 'AGE',
    requiredClaims: { minAge: 18 },
    minAge: 18,
  },
  {
    eventId: 'evt_vip_lounge_21',
    name: 'Industry Networking Lounge (21+)',
    venue: 'Executive Pavilion',
    description: 'Restricted 21+ entry verified mathematically via Circom/Groth16 proof.',
    verifierId: 'verifier:vip-lounge-21',
    verifierName: 'Executive Networking Lounge Gate',
    requiredCredentialType: 'AGE',
    requiredClaims: { minAge: 21 },
    minAge: 21,
  },
]);

/**
 * GET /api/verifier/events
 * Returns available demo events for the R3 Event Entry Verification System.
 */
export async function getVerifierEvents(req, res) {
  return res.json({ events: VERIFIER_EVENTS });
}

/**
 * Creates a unique verification challenge with a single-use cryptographic nonce.
 */
export async function createVerificationChallenge(req, res) {
  try {
    const {
      verifierId = 'verifier:demo-relying-party',
      verifierName = 'Age-Restricted Service (Demo)',
      purpose = 'Compliance age requirement check',
      minAge = 18,
      credentialType = 'AGE',
      requiredClaims = null,
      eventId = null,
    } = req.body || {};

    const validatedMinAge = parseInt(minAge, 10);
    if (isNaN(validatedMinAge) || validatedMinAge < 0 || validatedMinAge > 150) {
      return res.status(400).json({ error: 'Valid minimum age between 0 and 150 is required.' });
    }

    const requestId = 'req_' + crypto.randomUUID();
    const nonce = generateVerificationNonce();
    const expiresAt = new Date(
      Date.now() + config.verification.challengeExpirySeconds * 1000
    ).toISOString();

    const claimsJson = requiredClaims ? JSON.stringify(requiredClaims) : JSON.stringify({ minAge: validatedMinAge });

    await query(
      `INSERT INTO verification_requests 
        (request_id, event_id, verifier_id, verifier_name, purpose, min_age, credential_type, required_claims, nonce, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', $10)`,
      [
        requestId,
        eventId || null,
        verifierId,
        verifierName,
        purpose,
        validatedMinAge,
        credentialType,
        claimsJson,
        nonce,
        expiresAt,
      ]
    );

    return res.status(201).json({
      requestId,
      eventId: eventId || null,
      nonce,
      minAge: validatedMinAge,
      credentialType,
      requiredClaims: requiredClaims || { minAge: validatedMinAge },
      verifierId,
      verifierName,
      purpose,
      status: 'PENDING',
      expiresAt,
    });
  } catch (err) {
    console.error('Challenge creation error:', err);
    return res.status(500).json({ error: `Failed to create challenge: ${err.message}` });
  }
}

/**
 * Retrieves challenge details by requestId.
 */
export async function getVerificationChallenge(req, res) {
  try {
    const { id } = req.params;
    const result = await query(
      `SELECT request_id, event_id, verifier_id, verifier_name, purpose, min_age, 
              credential_type, required_claims, nonce, status, expires_at 
       FROM verification_requests WHERE request_id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Verification request not found.' });
    }

    const row = result.rows[0];
    return res.json({
      ...row,
      required_claims: typeof row.required_claims === 'string' ? JSON.parse(row.required_claims) : row.required_claims,
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch request: ${err.message}` });
  }
}

/**
 * Verifies a Zero-Knowledge Age Proof with complete end-to-end security checks:
 * 1. Input presence validation
 * 2. Verification challenge status & expiry check (nonce-based replay prevention)
 * 3. Issuer public key retrieval & active check
 * 4. Fast-fail revocation status check
 * 5. Issuer Ed25519 signature & credential expiration check
 * 6. Public signal binding checks (missing/invalid nonce, commitment, minAge)
 * 7. Anti-replay nullifier uniqueness verification
 * 8. Groth16 Zero-Knowledge proof cryptographic verification
 * 9. Atomic challenge consumption (prevents concurrent replay races)
 */
export async function verifyProof(req, res) {
  const {
    requestId,
    proof,
    publicSignals,
    credentialPayload,
    issuerSignature,
    eventId,
    proofGenerationMs,
  } = req.body || {};

  let requestRecord = null;
  let lockedRequest = false;
  let lockedNullifier = null;

  try {
    // ------------------------------------------------------------------------
    // Check 1: Input presence validation
    // ------------------------------------------------------------------------
    if (!requestId || !proof || !publicSignals || !credentialPayload || !issuerSignature) {
      return recordAndRespondFailure(
        requestId,
        'Missing required parameters (requestId, proof, publicSignals, credentialPayload, or issuerSignature).',
        400,
        res,
        null,
        'untrusted-or-unknown',
        {
          reasonCode: 'MISSING_PARAMETERS',
          nonceStatus: 'N/A',
          eventId: eventId || null,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 2: Verification Challenge Status & Expiry
    // ------------------------------------------------------------------------
    const reqResult = await query(
      'SELECT * FROM verification_requests WHERE request_id = $1',
      [requestId]
    );

    if (reqResult.rows.length === 0) {
      return recordAndRespondFailure(requestId, 'Verification challenge not found.', 404, res, null, 'untrusted-or-unknown', {
        reasonCode: 'CHALLENGE_NOT_FOUND',
        nonceStatus: 'INVALID',
        eventId: eventId || null,
      });
    }

    requestRecord = reqResult.rows[0];
    const resolvedEventId = eventId || requestRecord.event_id || null;

    if (requestRecord.status === 'CONSUMED') {
      return recordAndRespondFailure(
        requestId,
        `${REPLAY_ERROR_MESSAGE} (Replay attack prevented)`,
        400,
        res,
        requestRecord,
        credentialPayload?.issuerId || 'untrusted-or-unknown',
        {
          reasonCode: 'REPLAY_DETECTED',
          nonceStatus: 'ALREADY_CONSUMED',
          eventId: resolvedEventId,
        }
      );
    }

    if (requestRecord.status !== 'PENDING') {
      const isExpiredStatus = requestRecord.status === 'EXPIRED';
      return recordAndRespondFailure(
        requestId,
        isExpiredStatus
          ? 'Verification challenge has expired.'
          : `${REPLAY_ERROR_MESSAGE} Current status: ${requestRecord.status}. (Replay attack prevented)`,
        400,
        res,
        requestRecord,
        credentialPayload?.issuerId || 'untrusted-or-unknown',
        {
          reasonCode: isExpiredStatus ? 'EXPIRED_NONCE' : 'REPLAY_DETECTED',
          nonceStatus: isExpiredStatus ? 'EXPIRED' : 'INVALID',
          eventId: resolvedEventId,
        }
      );
    }

    if (new Date(requestRecord.expires_at) < new Date()) {
      await query("UPDATE verification_requests SET status = 'EXPIRED' WHERE request_id = $1 AND status = 'PENDING'", [
        requestId,
      ]);
      return recordAndRespondFailure(
        requestId,
        'Verification challenge has expired.',
        400,
        res,
        requestRecord,
        credentialPayload?.issuerId || 'untrusted-or-unknown',
        {
          reasonCode: 'EXPIRED_NONCE',
          nonceStatus: 'EXPIRED',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 3: Issuer Identity & Public Key Retrieval
    // ------------------------------------------------------------------------
    const issuerResult = await query(
      'SELECT issuer_id, name, public_key, is_active FROM issuers WHERE issuer_id = $1',
      [credentialPayload.issuerId]
    );

    if (issuerResult.rows.length === 0) {
      return recordAndRespondFailure(
        requestId,
        `Unknown or untrusted Issuer ID: ${credentialPayload.issuerId}.`,
        400,
        res,
        requestRecord,
        credentialPayload?.issuerId || 'untrusted-or-unknown',
        {
          reasonCode: 'UNTRUSTED_ISSUER',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    const issuer = issuerResult.rows[0];
    if (!issuer.is_active) {
      return recordAndRespondFailure(
        requestId,
        `Issuer ${issuer.name} is currently inactive or revoked.`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'INACTIVE_ISSUER',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 4: Revocation Status (Fast-fail with accurate reason before signature check)
    // ------------------------------------------------------------------------
    const revCheck = await query(
      'SELECT id, reason, revoked_at FROM credential_revocations WHERE credential_id = $1 ORDER BY revoked_at DESC LIMIT 1',
      [credentialPayload.credentialId]
    );

    if (revCheck.rows.length > 0) {
      return recordAndRespondFailure(
        requestId,
        `The submitted credential was revoked on ${new Date(revCheck.rows[0].revoked_at).toLocaleDateString()}. Reason: ${revCheck.rows[0].reason}`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'CREDENTIAL_REVOKED',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    const credCheck = await query(
      'SELECT status FROM credentials WHERE credential_id = $1',
      [credentialPayload.credentialId]
    );

    if (credCheck.rows.length > 0 && credCheck.rows[0].status === 'REVOKED') {
      return recordAndRespondFailure(
        requestId,
        'The submitted credential has been revoked by the issuer.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'CREDENTIAL_REVOKED',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 5: Issuer Ed25519 Signature & Credential Expiration
    // ------------------------------------------------------------------------
    const isSignatureValid = verifyCredentialSignature(
      credentialPayload,
      issuerSignature,
      issuer.public_key
    );

    if (!isSignatureValid) {
      return recordAndRespondFailure(
        requestId,
        'Invalid Issuer digital signature. Credential payload was altered or forged.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'INVALID_SIGNATURE',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    // Server-side UTC expiration enforcement (checks both DB record and signed payload)
    const dbCredExpiryRes = await query(
      'SELECT status, expires_at FROM credentials WHERE credential_id = $1 LIMIT 1',
      [credentialPayload.credentialId]
    );
    const dbCredExpiryRow = dbCredExpiryRes.rows[0];
    const isPayloadExpired = isCredentialExpired(credentialPayload.expiresAt);
    const isDbExpired = dbCredExpiryRow
      ? dbCredExpiryRow.status === 'EXPIRED' || isCredentialExpired(dbCredExpiryRow.expires_at)
      : false;

    if (isPayloadExpired || isDbExpired) {
      await syncExpiredCredentials();
      if (dbCredExpiryRow && dbCredExpiryRow.status === 'ACTIVE') {
        await query("UPDATE credentials SET status = 'EXPIRED' WHERE credential_id = $1 AND status = 'ACTIVE'", [
          credentialPayload.credentialId,
        ]);
      }
      return recordAndRespondFailure(
        requestId,
        'The submitted identity credential has expired.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'CREDENTIAL_EXPIRED',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 6: Public Signal Binding Checks
    // Expected SnarkJS layout:
    // publicSignals[0] = nullifier
    // publicSignals[1] = commitment
    // publicSignals[2] = minAge
    // publicSignals[3] = nonce
    // ------------------------------------------------------------------------
    if (!Array.isArray(publicSignals) || publicSignals.length < 4) {
      const isMissingNonce = Array.isArray(publicSignals) && publicSignals.length === 3;
      return recordAndRespondFailure(
        requestId,
        isMissingNonce
          ? 'Missing challenge nonce in proof public signals.'
          : 'Public signals array is malformed or incomplete.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: isMissingNonce ? 'MISSING_NONCE' : 'MALFORMED_SIGNALS',
          nonceStatus: isMissingNonce ? 'MISSING' : 'INVALID',
          eventId: resolvedEventId,
        }
      );
    }

    const rawNonce = publicSignals[3];
    if (
      rawNonce === undefined ||
      rawNonce === null ||
      String(rawNonce).trim() === '' ||
      String(rawNonce) === 'null' ||
      String(rawNonce) === 'undefined'
    ) {
      return recordAndRespondFailure(
        requestId,
        'Missing challenge nonce in proof public signals.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'MISSING_NONCE',
          nonceStatus: 'MISSING',
          eventId: resolvedEventId,
        }
      );
    }

    const [zkNullifier, zkCommitment, zkMinAge, zkNonce] = publicSignals.map((s) => s.toString());

    // Check 6a: Signed commitment must equal commitment in ZK proof
    if (credentialPayload.commitment.toString() !== zkCommitment) {
      return recordAndRespondFailure(
        requestId,
        'Signed credential commitment does not match ZK proof commitment.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'COMMITMENT_MISMATCH',
          nonceStatus: zkNonce === requestRecord.nonce.toString() ? 'VALID' : 'INVALID',
          eventId: resolvedEventId,
        }
      );
    }

    // Check 6b: Verified minimum age must match requested policy
    if (zkMinAge !== requestRecord.min_age.toString()) {
      return recordAndRespondFailure(
        requestId,
        `Proof minimum age (${zkMinAge}) does not match requested challenge requirement (${requestRecord.min_age}).`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'POLICY_MISMATCH',
          nonceStatus: zkNonce === requestRecord.nonce.toString() ? 'VALID' : 'INVALID',
          eventId: resolvedEventId,
        }
      );
    }

    // Check 6c: Verified nonce must match challenge nonce
    if (zkNonce !== requestRecord.nonce.toString()) {
      return recordAndRespondFailure(
        requestId,
        'Proof nonce does not match the active challenge nonce.',
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'INVALID_NONCE',
          nonceStatus: 'INVALID',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 7: Anti-Replay Nullifier Verification
    // Prevent duplicate proof presentations using the same nullifier
    // ------------------------------------------------------------------------
    const nullifierCheck = await query(
      'SELECT id FROM verification_logs WHERE nullifier = $1 AND result = $2',
      [zkNullifier, 'VALID']
    );

    if (nullifierCheck.rows.length > 0) {
      return recordAndRespondFailure(
        requestId,
        `${REPLAY_ERROR_MESSAGE} This nullifier has already been consumed in a prior verification.`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'REPLAY_DETECTED',
          nonceStatus: 'ALREADY_CONSUMED',
          eventId: resolvedEventId,
          nullifier: zkNullifier,
          commitment: zkCommitment,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Check 8: Groth16 Zero-Knowledge Proof Cryptographic Verification
    // ------------------------------------------------------------------------
    if (proofGenerationMs !== undefined && proofGenerationMs !== null) {
      recordPerformanceMetric({
        metricType: 'PROOF_GEN_MS',
        metricValue: Number(proofGenerationMs),
        operationId: requestId,
        outcome: 'OK',
        credentialType: requestRecord?.credential_type || 'AGE',
        dataSource: 'PRODUCTION',
      });
    }

    const proofResult = await verifyGroth16Proof(proof, publicSignals, {
      credentialType: requestRecord?.credential_type || 'AGE',
      operationId: requestId,
      dataSource: 'PRODUCTION',
    });

    if (!proofResult.isValid) {
      return recordAndRespondFailure(
        requestId,
        `Zero-Knowledge proof rejected: ${proofResult.error}`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'INVALID_PROOF',
          nonceStatus: 'VALID',
          eventId: resolvedEventId,
        }
      );
    }

    // ------------------------------------------------------------------------
    // Step 9: Atomic Nonce/Challenge Consumption (Prevents Concurrent Replays)
    // ------------------------------------------------------------------------
    if (consumingRequests.has(requestId) || consumingNullifiers.has(zkNullifier)) {
      return recordAndRespondFailure(
        requestId,
        `${REPLAY_ERROR_MESSAGE} (Concurrent replay attack prevented)`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'REPLAY_DETECTED',
          nonceStatus: 'ALREADY_CONSUMED',
          eventId: resolvedEventId,
          nullifier: zkNullifier,
          commitment: zkCommitment,
        }
      );
    }

    consumingRequests.add(requestId);
    consumingNullifiers.add(zkNullifier);
    lockedRequest = true;
    lockedNullifier = zkNullifier;

    // Atomic DB conditional update guarantees only ONE concurrent request can consume this nonce
    const consumeRes = await query(
      `UPDATE verification_requests
       SET status = 'CONSUMED'
       WHERE request_id = $1 AND status = 'PENDING'
       RETURNING request_id`,
      [requestId]
    );

    if (consumeRes.rows.length === 0) {
      return recordAndRespondFailure(
        requestId,
        `${REPLAY_ERROR_MESSAGE} (Replay attack prevented)`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'REPLAY_DETECTED',
          nonceStatus: 'ALREADY_CONSUMED',
          eventId: resolvedEventId,
          nullifier: zkNullifier,
          commitment: zkCommitment,
        }
      );
    }

    // Re-check nullifier once lock & challenge are atomically held
    const finalNullifierCheck = await query(
      'SELECT id FROM verification_logs WHERE nullifier = $1 AND result = $2',
      [zkNullifier, 'VALID']
    );
    if (finalNullifierCheck.rows.length > 0) {
      return recordAndRespondFailure(
        requestId,
        `${REPLAY_ERROR_MESSAGE} This nullifier has already been consumed in a prior verification.`,
        400,
        res,
        requestRecord,
        issuer.issuer_id,
        {
          reasonCode: 'REPLAY_DETECTED',
          nonceStatus: 'ALREADY_CONSUMED',
          eventId: resolvedEventId,
          nullifier: zkNullifier,
          commitment: zkCommitment,
        }
      );
    }

    await query(
      `INSERT INTO verification_logs 
        (request_id, event_id, verifier_id, verifier_name, requested_claim, nullifier, commitment, result, nonce_status, reason_code, issuer_id, credential_type, verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'VALID', 'VALID', 'VERIFIED_OK', $8, 'AGE', CURRENT_TIMESTAMP)`,
      [
        requestId,
        resolvedEventId,
        requestRecord.verifier_id,
        requestRecord.verifier_name,
        `Age >= ${requestRecord.min_age}`,
        zkNullifier,
        zkCommitment,
        credentialPayload.issuerId,
      ]
    );

    console.log(
      `[Verifier] VALID proof verified for request: ${requestId} (Claim: Age >= ${requestRecord.min_age})`
    );

    return res.json({
      verified: true,
      accessDecision: 'ACCESS_GRANTED',
      message: 'Access Granted – Proof cryptographically verified. Age requirement satisfied.',
      claim: `Age >= ${requestRecord.min_age}`,
      verifierName: requestRecord.verifier_name,
      eventId: resolvedEventId,
      requestId,
      verificationRefId: requestId,
      nullifier: zkNullifier,
      nonceStatus: 'VALID',
      reasonCode: 'VERIFIED_OK',
      timestamp: new Date().toISOString(),
      details: {
        issuerSignatureValid: true,
        commitmentMatches: true,
        groth16ProofValid: true,
        antiReplayVerified: true,
        credentialActive: true,
      },
    });
  } catch (err) {
    console.error('Verification route error:', err);
    return recordAndRespondFailure(
      requestId,
      `Internal verification error: ${err.message}`,
      500,
      res,
      requestRecord,
      credentialPayload?.issuerId || 'untrusted-or-unknown',
      {
        reasonCode: 'INTERNAL_ERROR',
        nonceStatus: 'N/A',
        eventId: eventId || requestRecord?.event_id || null,
      }
    );
  } finally {
    if (lockedRequest) consumingRequests.delete(requestId);
    if (lockedNullifier) consumingNullifiers.delete(lockedNullifier);
  }
}

/**
 * Selective Disclosure & Custom Credential Verification (Features 1, 3, 8, 9 & R3 Event Entry).
 * Verifies Student enrollment, KYC status, or Proof of Human without revealing sensitive attributes.
 */
export async function verifySelectiveDisclosure(req, res) {
  const {
    credentialType, // 'STUDENT', 'KYC', 'HUMAN'
    credentialPayload,
    issuerSignature,
    disclosedClaims = {},
    verifierId = 'verifier:partner-service',
    verifierName = 'Partner Service',
    eventId = null,
    nonce = null,
  } = req.body || {};

  const verificationRefId = 'sd_' + crypto.randomUUID();
  const requestedClaim =
    credentialType === 'STUDENT'
      ? `Student Status: ${disclosedClaims.enrollmentStatus || 'ENROLLED'}`
      : credentialType === 'KYC'
      ? `KYC Tier >= ${disclosedClaims.kycTier || 1}`
      : `Proof of Human: Liveness >= ${disclosedClaims.minLiveness || 90}%`;

  const logSdFailure = async (reasonCode, rejectionReason, nonceStatus = 'N/A', statusCode = 400) => {
    try {
      await query(
        `INSERT INTO verification_logs 
          (request_id, event_id, verifier_id, verifier_name, requested_claim, nullifier, commitment, result, nonce_status, reason_code, rejection_reason, issuer_id, credential_type, verified_at)
         VALUES ($1, $2, $3, $4, $5, 'n/a', 'n/a', 'REJECTED', $6, $7, $8, $9, $10, CURRENT_TIMESTAMP)`,
        [
          verificationRefId,
          eventId || null,
          verifierId,
          verifierName,
          requestedClaim,
          nonceStatus,
          reasonCode,
          rejectionReason,
          credentialPayload?.issuerId || 'untrusted-or-unknown',
          credentialType || 'UNKNOWN',
        ]
      );
    } catch (logErr) {
      console.error('Failed to log selective disclosure rejection:', logErr.message);
    }
    return res.status(statusCode).json({
      verified: false,
      accessDecision: 'ACCESS_DENIED',
      reasonCode,
      nonceStatus,
      verificationRefId,
      eventId: eventId || null,
      error: rejectionReason,
      timestamp: new Date().toISOString(),
    });
  };

  try {
    if (!credentialPayload || !issuerSignature || !credentialType) {
      return logSdFailure(
        'MISSING_PARAMETERS',
        'credentialPayload, issuerSignature, and credentialType are required.'
      );
    }

    // 1. Verify Issuer
    const issuerResult = await query(
      'SELECT issuer_id, name, public_key, is_active FROM issuers WHERE issuer_id = $1',
      [credentialPayload.issuerId]
    );

    if (issuerResult.rows.length === 0 || !issuerResult.rows[0].is_active) {
      return logSdFailure('UNTRUSTED_ISSUER', 'Untrusted or inactive issuer authority.');
    }

    // 2. Check Revocation Status (Fast-fail if revoked)
    const revCheck = await query(
      'SELECT id, reason FROM credential_revocations WHERE credential_id = $1 ORDER BY revoked_at DESC LIMIT 1',
      [credentialPayload.credentialId]
    );

    if (revCheck.rows.length > 0) {
      return logSdFailure('CREDENTIAL_REVOKED', `Credential is REVOKED. Reason: ${revCheck.rows[0].reason}`);
    }

    const credStatusCheck = await query('SELECT status, expires_at FROM credentials WHERE credential_id = $1', [
      credentialPayload.credentialId,
    ]);
    if (credStatusCheck.rows.length > 0 && credStatusCheck.rows[0].status === 'REVOKED') {
      return logSdFailure('CREDENTIAL_REVOKED', 'Credential is REVOKED by the issuer authority.');
    }

    // Check expiry against both DB record and signed payload using server-side UTC time
    const sdDbCred = credStatusCheck.rows[0];
    const sdPayloadExpired = isCredentialExpired(credentialPayload.expiresAt);
    const sdDbExpired = sdDbCred
      ? sdDbCred.status === 'EXPIRED' || isCredentialExpired(sdDbCred.expires_at)
      : false;
    if (sdPayloadExpired || sdDbExpired) {
      if (sdDbCred && sdDbCred.status === 'ACTIVE') {
        await query("UPDATE credentials SET status = 'EXPIRED' WHERE credential_id = $1 AND status = 'ACTIVE'", [
          credentialPayload.credentialId,
        ]);
      }
      return logSdFailure('CREDENTIAL_EXPIRED', 'Credential has expired.');
    }

    // 3. Verify Issuer Signature
    const isSigValid = verifyCredentialSignature(
      credentialPayload,
      issuerSignature,
      issuerResult.rows[0].public_key
    );

    if (!isSigValid) {
      return logSdFailure('INVALID_SIGNATURE', 'Invalid issuer signature. Credential was modified or forged.');
    }

    // 4. Optional challenge nonce validation & atomic consumption if nonce provided
    let nonceStatus = 'N/A';
    if (nonce) {
      const challengeRes = await query(
        'SELECT request_id, status, expires_at FROM verification_requests WHERE nonce = $1',
        [String(nonce)]
      );
      if (challengeRes.rows.length === 0) {
        return logSdFailure('INVALID_NONCE', 'Supplied challenge nonce does not exist.', 'INVALID');
      }
      const ch = challengeRes.rows[0];
      if (ch.status !== 'PENDING') {
        return logSdFailure('REPLAY_DETECTED', REPLAY_ERROR_MESSAGE, 'ALREADY_CONSUMED');
      }
      if (new Date(ch.expires_at) < new Date()) {
        await query("UPDATE verification_requests SET status = 'EXPIRED' WHERE request_id = $1 AND status = 'PENDING'", [
          ch.request_id,
        ]);
        return logSdFailure('EXPIRED_NONCE', 'Verification challenge nonce has expired.', 'EXPIRED');
      }
      const consumed = await query(
        "UPDATE verification_requests SET status = 'CONSUMED' WHERE request_id = $1 AND status = 'PENDING' RETURNING request_id",
        [ch.request_id]
      );
      if (consumed.rows.length === 0) {
        return logSdFailure('REPLAY_DETECTED', REPLAY_ERROR_MESSAGE, 'ALREADY_CONSUMED');
      }
      nonceStatus = 'VALID';
    }

    // 5. Generate unique audit nullifier
    const auditNullifier = 'sd_' + crypto.randomUUID().slice(0, 16);

    // 6. Log privacy-preserving audit entry (no PII, no raw credentials, no full proof payloads)
    await query(
      `INSERT INTO verification_logs 
        (request_id, event_id, verifier_id, verifier_name, requested_claim, nullifier, commitment, result, nonce_status, reason_code, issuer_id, credential_type, verified_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'VALID', $8, 'VERIFIED_OK', $9, $10, CURRENT_TIMESTAMP)`,
      [
        verificationRefId,
        eventId || null,
        verifierId,
        verifierName,
        requestedClaim,
        auditNullifier,
        credentialPayload.commitment,
        nonceStatus,
        credentialPayload.issuerId,
        credentialType,
      ]
    );

    return res.json({
      verified: true,
      accessDecision: 'ACCESS_GRANTED',
      verificationRefId,
      eventId: eventId || null,
      credentialType,
      claim: requestedClaim,
      disclosedClaims,
      issuerName: issuerResult.rows[0].name,
      nullifier: auditNullifier,
      nonceStatus,
      reasonCode: 'VERIFIED_OK',
      timestamp: new Date().toISOString(),
      details: {
        issuerSignatureValid: true,
        revocationChecked: true,
        credentialActive: true,
        zeroDocumentLeakage: true,
      },
    });
  } catch (err) {
    console.error('Selective disclosure error:', err);
    return logSdFailure(
      'INTERNAL_ERROR',
      `Selective disclosure verification failed: ${err.message}`,
      'N/A',
      500
    );
  }
}

/**
 * Helper to record rejection in privacy-preserving audit history and send error response.
 * Never stores PII, raw credentials, private secrets, or full ZK proofs.
 */
async function recordAndRespondFailure(
  requestId,
  reason,
  statusCode,
  res,
  requestRecord = null,
  issuerId = 'untrusted-or-unknown',
  meta = {}
) {
  const reasonCode = meta.reasonCode || 'VERIFICATION_FAILED';
  const nonceStatus = meta.nonceStatus || 'N/A';
  const eventId = meta.eventId ?? requestRecord?.event_id ?? null;

  try {
    if (requestId) {
      await query(
        `INSERT INTO verification_logs 
          (request_id, event_id, verifier_id, verifier_name, requested_claim, nullifier, commitment, result, nonce_status, reason_code, rejection_reason, issuer_id, credential_type, verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'REJECTED', $8, $9, $10, $11, 'AGE', CURRENT_TIMESTAMP)`,
        [
          requestId,
          eventId,
          requestRecord?.verifier_id || 'unknown',
          requestRecord?.verifier_name || 'Verifier Portal',
          requestRecord ? `Age >= ${requestRecord.min_age}` : 'Age Verification',
          meta.nullifier || 'n/a',
          meta.commitment || 'n/a',
          nonceStatus,
          reasonCode,
          reason,
          issuerId,
        ]
      );
    }
  } catch (logErr) {
    console.error('Failed to log audit rejection:', logErr.message);
  }

  return res.status(statusCode).json({
    verified: false,
    accessDecision: 'ACCESS_DENIED',
    error: reason,
    reasonCode,
    nonceStatus,
    eventId,
    requestId,
    verificationRefId: requestId || null,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Retrieves privacy-preserving audit logs with advanced filtering (Feature 10 & R3).
 * Supports: dateFrom, dateTo, issuerId, eventId, verifierId, claimType, result ('VALID' | 'REJECTED').
 */
export async function getAuditLogs(req, res) {
  try {
    const {
      dateFrom,
      dateTo,
      issuerId,
      eventId,
      verifierId,
      claimType,
      result,
      limit = 50,
      offset = 0,
    } = req.query || {};

    let queryText = `
      SELECT id, request_id, event_id, verifier_id, verifier_name, requested_claim, 
             nullifier, commitment, result, nonce_status, reason_code, rejection_reason,
             issuer_id, credential_type, verified_at 
      FROM verification_logs 
      WHERE 1=1
    `;
    const params = [];

    if (dateFrom) {
      params.push(dateFrom);
      queryText += ` AND verified_at >= $${params.length}`;
    }

    if (dateTo) {
      params.push(dateTo);
      queryText += ` AND verified_at <= $${params.length}`;
    }

    if (issuerId) {
      params.push(issuerId);
      queryText += ` AND issuer_id = $${params.length}`;
    }

    if (eventId) {
      params.push(eventId);
      queryText += ` AND event_id = $${params.length}`;
    }

    if (verifierId) {
      params.push(verifierId);
      queryText += ` AND verifier_id = $${params.length}`;
    }

    if (claimType) {
      params.push(`%${claimType}%`);
      queryText += ` AND (requested_claim ILIKE $${params.length} OR credential_type ILIKE $${params.length})`;
    }

    if (result) {
      params.push(result.toUpperCase());
      queryText += ` AND result = $${params.length}`;
    }

    queryText += ` ORDER BY verified_at DESC, id DESC`;

    const parsedLimit = Math.min(parseInt(limit, 10) || 50, 100);
    const parsedOffset = Math.max(parseInt(offset, 10) || 0, 0);

    params.push(parsedLimit);
    queryText += ` LIMIT $${params.length}`;

    params.push(parsedOffset);
    queryText += ` OFFSET $${params.length}`;

    const dbResult = await query(queryText, params);

    return res.json({
      logs: dbResult.rows,
      count: dbResult.rows.length,
      limit: parsedLimit,
      offset: parsedOffset,
    });
  } catch (err) {
    return res.status(500).json({ error: `Failed to fetch logs: ${err.message}` });
  }
}
