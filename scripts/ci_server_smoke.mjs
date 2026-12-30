import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distIndex = path.join(rootDir, 'dist', 'index.html');

if (!fs.existsSync(distIndex)) {
  console.error('[ci-server-smoke] Missing dist/index.html — run npm run build first.');
  process.exit(1);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral port')));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  let stderr = '';
  let stdout = '';

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: rootDir,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (chunk) => {
    stdout += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  const stopChild = async () => {
    if (child.exitCode !== null) return;
    child.kill('SIGTERM');
    const exited = await Promise.race([
      new Promise((resolve) => child.once('exit', () => resolve(true))),
      wait(3000).then(() => false),
    ]);
    if (!exited && child.exitCode === null) {
      child.kill('SIGKILL');
    }
  };

  try {
    let healthy = false;
    let healthJson = null;

    for (let attempt = 1; attempt <= 25; attempt++) {
      if (child.exitCode !== null) {
        throw new Error(`server.ts exited early with code ${child.exitCode}`);
      }
      try {
        const res = await fetch(`${baseUrl}/api/wave-probe/health`, {
          signal: AbortSignal.timeout(1500),
        });
        if (res.ok) {
          healthJson = await res.json();
          if (healthJson?.ok === true) {
            healthy = true;
            break;
          }
        }
      } catch {
        // Still booting
      }
      await wait(200);
    }

    if (!healthy) {
      throw new Error('Timed out waiting for /api/wave-probe/health');
    }

    const indexRes = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(1500) });
    if (!indexRes.ok) {
      throw new Error(`Expected GET / to return 200, got ${indexRes.status}`);
    }
    const html = await indexRes.text();
    if (!html.includes('<!doctype html') && !html.includes('<!DOCTYPE html')) {
      throw new Error('GET / did not return built HTML document');
    }

    console.log(
      `[ci-server-smoke] PASS port=${port} mode=${healthJson.probeMode} profile=${healthJson.listeningProfile}`
    );
  } catch (err) {
    console.error('[ci-server-smoke] FAIL:', err instanceof Error ? err.message : String(err));
    if (stdout.trim()) console.error('[ci-server-smoke] stdout:', stdout.trim());
    if (stderr.trim()) console.error('[ci-server-smoke] stderr:', stderr.trim());
    process.exitCode = 1;
  } finally {
    await stopChild();
  }
}

await main();
