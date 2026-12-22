import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

function runStep(label, cwd, args) {
  console.log(`\n[SETUP] ${label}...`);
  const result = spawnSync(npmCmd, args, {
    cwd,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.status !== 0) {
    console.error(`[SETUP] Failed at step: ${label} (exit code ${result.status})`);
    process.exit(result.status || 1);
  }
}

function ensureEnvFile() {
  const envExample = path.join(rootDir, 'backend', '.env.example');
  const envTarget = path.join(rootDir, 'backend', '.env');
  if (!fs.existsSync(envTarget) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envTarget);
    console.log('[SETUP] Created backend/.env from backend/.env.example (existing files never overwritten).');
  } else if (fs.existsSync(envTarget)) {
    console.log('[SETUP] Preserved existing backend/.env.');
  }
}

console.log('=== ZK-Trust One-Command Setup ===');
runStep('Installing root dev dependencies (coverage tooling)', rootDir, ['install', '--no-audit', '--no-fund']);
runStep('Installing backend dependencies', path.join(rootDir, 'backend'), ['install', '--no-audit', '--no-fund']);
runStep('Installing frontend dependencies', path.join(rootDir, 'frontend'), ['install', '--no-audit', '--no-fund']);
ensureEnvFile();
console.log('\n[SETUP] Complete! Run `npm run start:all` to launch both Backend (5001) and Frontend (5173).\n');
