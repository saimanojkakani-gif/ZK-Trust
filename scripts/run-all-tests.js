import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

/**
 * Repeatable automated test runner executed under c8 for honest backend coverage reporting.
 */
const SUITES = [
  'tests/e2e_workflow.test.js',
  'tests/phase2_backend.test.js',
  'tests/phase3_advanced.test.js',
  'tests/r3_verifier_integration.test.js',
  'tests/r4_rbac_security.test.js',
  'tests/four_role_portals.test.js',
  'tests/performance_analytics.test.js',
  'tests/revocation_integration.test.js',
  'tests/qr_payload_and_session.test.js',
  'tests/university_email_verification.test.js',
  'tests/circuit_age_scenarios.test.js',
  'tests/wallet_multi_credential.test.js',
  'tests/r5_i18n_accessibility.test.js',
  'tests/accessibility_alerts_onboarding.test.js',
];

console.log('\n================================================================');
console.log(`   ZK-TRUST AUTOMATED TEST RUNNER (${SUITES.length} SUITES)`);
console.log('================================================================\n');

const results = [];
let failed = 0;

for (const suite of SUITES) {
  console.log(`\n>>> Running ${suite}`);
  const start = Date.now();
  const proc = spawnSync(process.execPath, [path.join(rootDir, suite)], {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env },
  });
  const durationMs = Date.now() - start;
  const ok = proc.status === 0;
  if (!ok) failed++;
  results.push({ suite, ok, durationMs, status: proc.status });
}

console.log('\n================================================================');
console.log('   TEST SUITE SUMMARY');
console.log('================================================================');
for (const r of results) {
  console.log(`  [${r.ok ? 'PASS' : 'FAIL'}] ${r.suite} (${r.durationMs}ms)`);
}
console.log('----------------------------------------------------------------');
console.log(`  Total: ${results.length} | Passed: ${results.length - failed} | Failed: ${failed}`);
console.log('================================================================\n');

process.exit(failed > 0 ? 1 : 0);
