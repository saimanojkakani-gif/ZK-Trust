import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import * as snarkjs from '../backend/node_modules/snarkjs/main.js';
import { buildPoseidon } from '../backend/node_modules/circomlibjs/main.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const buildDir = path.join(rootDir, 'circuits', 'build');
const wasmPath = path.join(buildDir, 'age_verification_js', 'age_verification.wasm');
const zkeyPath = path.join(buildDir, 'age_verification_final.zkey');
const vkeyPath = path.join(buildDir, 'verification_key.json');

const ITERATIONS = Math.max(1, parseInt(process.env.PERF_ITERATIONS || '5', 10) || 5);
const THRESHOLD_MS = 5000;
const TIMEOUT_MS = 15000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function runPerformanceTest() {
  for (const artifact of [wasmPath, zkeyPath, vkeyPath]) {
    if (!fs.existsSync(artifact)) {
      console.error(`Missing circuit artifact: ${artifact}`);
      process.exit(1);
    }
  }

  const poseidon = await buildPoseidon();
  const vKey = JSON.parse(fs.readFileSync(vkeyPath, 'utf8'));

  const privateAge = BigInt(21);
  const privateSecret = BigInt('0x' + crypto.randomBytes(16).toString('hex'));
  const commitment = poseidon.F.toString(poseidon([privateAge, privateSecret]));

  const genTimes = [];
  const verifyTimes = [];
  const thresholds = [18, 21, 18, 20, 21];

  try {
    for (let i = 0; i < ITERATIONS; i++) {
      const minAge = thresholds[i % thresholds.length];
      const nonce = BigInt('0x' + crypto.randomBytes(12).toString('hex')).toString();

      const witnessInput = {
        privateAge: privateAge.toString(),
        privateSecret: privateSecret.toString(),
        publicCommitment: commitment,
        minAge: minAge.toString(),
        nonce,
      };

      // High-resolution cryptographic proof-generation timing ONLY
      const genStart = process.hrtime.bigint();
      const { proof, publicSignals } = await withTimeout(
        snarkjs.groth16.fullProve(witnessInput, wasmPath, zkeyPath),
        TIMEOUT_MS,
        `Groth16 proof generation (iteration ${i + 1})`
      );
      const genMs = Number(process.hrtime.bigint() - genStart) / 1e6;
      genTimes.push(genMs);

      // Verify each generated proof is mathematically valid
      const verifyStart = process.hrtime.bigint();
      const isValid = await withTimeout(
        snarkjs.groth16.verify(vKey, publicSignals, proof),
        TIMEOUT_MS,
        `Groth16 proof verification (iteration ${i + 1})`
      );
      const verifyMs = Number(process.hrtime.bigint() - verifyStart) / 1e6;
      verifyTimes.push(verifyMs);

      if (!isValid) {
        throw new Error(`Iteration ${i + 1} produced an invalid Groth16 proof.`);
      }
    }
  } catch (err) {
    console.error('\nZK-TRUST PERFORMANCE REPORT');
    console.error('--------------------------');
    console.error('Test: Groth16 Proof Generation');
    console.error(`Iterations Completed: ${genTimes.length} / ${ITERATIONS}`);
    console.error(`Error: ${err.message}`);
    console.error('Status: FAIL');
    process.exit(1);
  }

  const avg = genTimes.reduce((a, b) => a + b, 0) / genTimes.length;
  const min = Math.min(...genTimes);
  const max = Math.max(...genTimes);
  const avgVerify = verifyTimes.reduce((a, b) => a + b, 0) / verifyTimes.length;
  const passed = avg < THRESHOLD_MS && max < THRESHOLD_MS;

  console.log('\nZK-TRUST PERFORMANCE REPORT');
  console.log('--------------------------');
  console.log('Test: Groth16 Proof Generation');
  console.log(`Iterations: ${genTimes.length}`);
  console.log(`Average Time: ${avg.toFixed(2)} ms`);
  console.log(`Minimum Time: ${min.toFixed(2)} ms`);
  console.log(`Maximum Time: ${max.toFixed(2)} ms`);
  console.log(`Avg Verify Time: ${avgVerify.toFixed(2)} ms`);
  console.log(`Required Threshold: < ${THRESHOLD_MS} ms`);
  console.log(`Status: ${passed ? 'PASS' : 'FAIL'}\n`);

  process.exit(passed ? 0 : 1);
}

runPerformanceTest();
