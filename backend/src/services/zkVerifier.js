import fs from 'fs';
import * as snarkjs from 'snarkjs';
import { config } from '../config/index.js';
import { recordPerformanceMetric } from './analyticsService.js';

let cachedVerificationKey = null;

/**
 * Loads the circuit verification key from build artifacts.
 */
export function getVerificationKey() {
  if (!cachedVerificationKey) {
    if (!fs.existsSync(config.verification.circuitVerificationKeyPath)) {
      throw new Error(
        `Verification key not found at ${config.verification.circuitVerificationKeyPath}. Run circuit setup first.`
      );
    }
    const raw = fs.readFileSync(config.verification.circuitVerificationKeyPath, 'utf8');
    cachedVerificationKey = JSON.parse(raw);
  }
  return cachedVerificationKey;
}

/**
 * Verifies a Groth16 zero-knowledge proof against public signals and the verification key.
 * Measures actual cryptographic execution duration without interrupting verification.
 *
 * Signal Mapping:
 * - publicSignals[0]: nullifier (output)
 * - publicSignals[1]: publicCommitment (input)
 * - publicSignals[2]: minAge (input)
 * - publicSignals[3]: nonce (input)
 */
export async function verifyGroth16Proof(proof, publicSignals, telemetry = {}) {
  const startNs = process.hrtime.bigint();
  const credentialType = telemetry.credentialType || 'AGE';
  const operationId = telemetry.operationId || null;
  const dataSource = telemetry.dataSource || 'PRODUCTION';
  const isKnownInvalidFixture = Boolean(telemetry.isKnownInvalidFixture);

  const finishTiming = (outcome, recordInvalidCheck = false) => {
    const verificationTimeMs = Math.round((Number(process.hrtime.bigint() - startNs) / 1e6) * 100) / 100;
    recordPerformanceMetric({
      metricType: 'PROOF_VERIFY_MS',
      metricValue: verificationTimeMs,
      operationId,
      outcome,
      credentialType,
      dataSource,
    });
    if (recordInvalidCheck) {
      recordPerformanceMetric({
        metricType: 'INVALID_PROOF_CHECK',
        metricValue: verificationTimeMs,
        operationId,
        outcome: outcome === 'VALID' ? 'ACCEPTED' : 'REJECTED',
        credentialType,
        dataSource,
      });
    }
    return verificationTimeMs;
  };

  try {
    if (!proof || !publicSignals || !Array.isArray(publicSignals)) {
      const verificationTimeMs = finishTiming('INVALID', isKnownInvalidFixture);
      return { isValid: false, verificationTimeMs, error: 'Malformed proof or public signals payload.' };
    }

    if (publicSignals.length < 4) {
      const verificationTimeMs = finishTiming('INVALID', isKnownInvalidFixture);
      return {
        isValid: false,
        verificationTimeMs,
        error: `Expected 4 public signals, but received ${publicSignals.length}.`,
      };
    }

    const vKey = getVerificationKey();
    const isCryptoValid = await snarkjs.groth16.verify(vKey, publicSignals, proof);

    if (!isCryptoValid) {
      const verificationTimeMs = finishTiming('INVALID', true);
      return {
        isValid: false,
        verificationTimeMs,
        error: 'Cryptographic Groth16 proof verification failed.',
      };
    }

    const verificationTimeMs = finishTiming('VALID', isKnownInvalidFixture);
    return {
      isValid: true,
      verificationTimeMs,
      extractedSignals: {
        nullifier: publicSignals[0].toString(),
        commitment: publicSignals[1].toString(),
        minAge: parseInt(publicSignals[2].toString(), 10),
        nonce: publicSignals[3].toString(),
      },
    };
  } catch (err) {
    const verificationTimeMs = finishTiming('INVALID', true);
    return {
      isValid: false,
      verificationTimeMs,
      error: `Proof verification exception: ${err.message}`,
    };
  }
}
