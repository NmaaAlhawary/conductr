/**
 * Lightweight dev proxy server.
 * - POST /api/messages → Anthropic Messages API (with x-api-key)
 * - Everything else → Vite dev server (localhost:5173)
 * - WebSocket upgrades → Vite HMR
 *
 * Zero npm dependencies — uses Node.js builtins only.
 */

import { createServer, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Socket, connect as netConnect } from 'node:net';
import { spawn } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// API key loader
// ---------------------------------------------------------------------------
function loadApiKey() {
  try {
    const envPath = resolve(__dirname, '.env');
    const content = readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const match = line.match(/^VITE_ANTHROPIC_API_KEY=(.+)$/);
      if (match) return match[1].trim();
    }
  } catch { /* ignore */ }
  return process.env.VITE_ANTHROPIC_API_KEY || '';
}

const API_KEY = loadApiKey();
if (!API_KEY) {
  console.error('[server] VITE_ANTHROPIC_API_KEY not found in .env or environment. Exiting.');
  process.exit(1);
}
console.log(`[server] API key loaded (${API_KEY.length} chars)`);

const PORT = parseInt(process.env.PORT || '3000', 10);
const VITE_PORT = 5173;

// ---------------------------------------------------------------------------
// COOP/COEP headers (SharedArrayBuffer / WASM threads)
// ---------------------------------------------------------------------------
const CROSS_ORIGIN_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

// ---------------------------------------------------------------------------
// /api/messages → Anthropic
// ---------------------------------------------------------------------------
function handleApiMessages(req, res) {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    const payload = Buffer.from(body, 'utf-8');

    console.log('[server] → Anthropic POST /v1/messages');

    const apiReq = httpsRequest(
      {
        hostname: 'api.anthropic.com',
        port: 443,
        path: '/v1/messages',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': API_KEY,
          'anthropic-version': '2023-06-01',
          'Content-Length': payload.length,
        },
      },
      (apiRes) => {
        console.log(`[server] ← Anthropic ${apiRes.statusCode} ${apiRes.statusMessage}`);
        res.writeHead(apiRes.statusCode, {
          ...CROSS_ORIGIN_HEADERS,
          'Content-Type': apiRes.headers['content-type'] || 'application/json',
        });
        apiRes.pipe(res);
      },
    );

    apiReq.on('error', (err) => {
      console.error('[server] Anthropic request error:', err.message);
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    });

    apiReq.write(payload);
    apiReq.end();
  });
}

// ---------------------------------------------------------------------------
// Everything else → Vite dev server
// ---------------------------------------------------------------------------
function proxyToVite(req, res) {
  const viteReq = httpRequest(
    {
      hostname: 'localhost',
      port: VITE_PORT,
      path: req.url,
      method: req.method,
      headers: req.headers,
    },
    (viteRes) => {
      // Merge COOP/COEP headers into Vite responses
      const headers = { ...viteRes.headers, ...CROSS_ORIGIN_HEADERS };
      res.writeHead(viteRes.statusCode, headers);
      viteRes.pipe(res);
    },
  );

  viteReq.on('error', (err) => {
    console.error('[server] Vite proxy error:', err.message);
    res.writeHead(502, { 'Content-Type': 'text/plain' });
    res.end('Vite dev server not reachable');
  });

  req.pipe(viteReq);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------
const server = createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/api/messages') {
    handleApiMessages(req, res);
  } else {
    proxyToVite(req, res);
  }
});

// WebSocket upgrade → Vite HMR
server.on('upgrade', (req, socket, head) => {
  const viteSocket = new Socket();
  viteSocket.connect(VITE_PORT, 'localhost', () => {
    // Replay the HTTP upgrade request to Vite
    const reqLine = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    const headers = Object.entries(req.headers)
      .map(([k, v]) => `${k}: ${v}`)
      .join('\r\n');
    viteSocket.write(reqLine + headers + '\r\n\r\n');
    if (head.length) viteSocket.write(head);

    // Bi-directional pipe
    socket.pipe(viteSocket);
    viteSocket.pipe(socket);
  });

  viteSocket.on('error', () => socket.destroy());
  socket.on('error', () => viteSocket.destroy());
});

// ---------------------------------------------------------------------------
// Start Vite as child process, then listen once it's ready
// ---------------------------------------------------------------------------
function waitForVite(retries = 30, interval = 500) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    function check() {
      const sock = netConnect(VITE_PORT, 'localhost');
      sock.on('connect', () => { sock.destroy(); resolve(); });
      sock.on('error', () => {
        sock.destroy();
        if (++attempts >= retries) {
          reject(new Error(`Vite not ready after ${retries * interval}ms`));
        } else {
          setTimeout(check, interval);
        }
      });
    }
    check();
  });
}

console.log('[server] Starting Vite dev server...');
const viteProc = spawn('npx', ['vite'], {
  cwd: __dirname,
  stdio: 'inherit',
  shell: true,
});

viteProc.on('exit', (code) => {
  console.error(`[server] Vite exited with code ${code}`);
  process.exit(1);
});

// Clean up Vite on exit
process.on('SIGINT', () => { viteProc.kill(); process.exit(); });
process.on('SIGTERM', () => { viteProc.kill(); process.exit(); });

waitForVite().then(() => {
  server.listen(PORT, () => {
    console.log(`[server] Proxy listening on http://localhost:${PORT}`);
  });
}).catch((err) => {
  console.error('[server]', err.message);
  viteProc.kill();
  process.exit(1);
});
