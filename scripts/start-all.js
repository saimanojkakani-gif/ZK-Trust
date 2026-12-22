import { spawn } from 'child_process';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';
const backendPort = process.env.PORT || '5001';

let shuttingDown = false;
const children = [];

function prefixStream(stream, prefix, target) {
  stream.on('data', (chunk) => {
    const lines = chunk.toString().split(/\r?\n/);
    for (const line of lines) {
      if (line.trim()) target.write(`[${prefix}] ${line}\n`);
    }
  });
}

function waitForHealth(port, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      if (shuttingDown) return resolve(false);
      const req = http.get(
        { hostname: '127.0.0.1', port, path: '/api/health', timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode === 200) return resolve(true);
          if (Date.now() - start >= timeoutMs) return resolve(false);
          setTimeout(check, 500);
        }
      );
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(check, 500);
      });
      req.on('timeout', () => req.destroy());
    };
    check();
  });
}

function stopAll(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[START-ALL] Stopping backend and frontend services...');
  for (const child of children) {
    if (child && !child.killed) {
      try {
        if (isWin) {
          spawn('taskkill', ['/pid', String(child.pid), '/f', '/t'], { stdio: 'ignore' });
        } else {
          child.kill('SIGTERM');
        }
      } catch {
        // ignore cleanup errors
      }
    }
  }
  setTimeout(() => process.exit(exitCode), 400);
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

console.log('=== Starting ZK-Trust Full-Stack Application ===');

const backend = spawn(npmCmd, ['run', 'dev'], {
  cwd: backendDir,
  env: { ...process.env, PORT: backendPort },
  shell: isWin,
  stdio: 'pipe',
});
children.push(backend);
prefixStream(backend.stdout, 'BACKEND', process.stdout);
prefixStream(backend.stderr, 'BACKEND', process.stderr);

const frontend = spawn(npmCmd, ['run', 'dev'], {
  cwd: frontendDir,
  env: { ...process.env },
  shell: isWin,
  stdio: 'pipe',
});
children.push(frontend);
prefixStream(frontend.stdout, 'FRONTEND', process.stdout);
prefixStream(frontend.stderr, 'FRONTEND', process.stderr);

backend.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[START-ALL] Backend exited unexpectedly (code ${code}).`);
    stopAll(code || 1);
  }
});

frontend.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[START-ALL] Frontend exited unexpectedly (code ${code}).`);
    stopAll(code || 1);
  }
});

waitForHealth(backendPort).then((healthy) => {
  console.log('\n--------------------------------------------------');
  console.log(`Backend API:    http://localhost:${backendPort} (${healthy ? 'HEALTHY' : 'starting...'})`);
  console.log(`Health Check:   http://localhost:${backendPort}/api/health`);
  console.log('Frontend App:   http://localhost:5173');
  console.log('Press Ctrl+C to stop both services.');
  console.log('--------------------------------------------------\n');
});
