#!/usr/bin/env node
/**
 * Servidor local de vista previa para FiliusCore CMS (Node 22 nativo, cero dependencias).
 * Sirve public/ en 127.0.0.1 y ejecuta los handlers reales de functions/api/* en disco.
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { hashPassword } from '../functions/api/_lib/crypto.js';
import { onRequestPost as loginHandler } from '../functions/api/auth/login.js';
import { onRequestPost as logoutHandler } from '../functions/api/auth/logout.js';
import { onRequestGet as contentHandler } from '../functions/api/content.js';
import { onRequestPost as mediaHandler } from '../functions/api/media.js';
import { onRequestPost as publishHandler } from '../functions/api/publish.js';
import { onRequestPost as syncSheetHandler } from '../functions/api/sync-sheet.js';

const HOST = '127.0.0.1';
const DEFAULT_PORT = Number(process.env.PORT) || 4173;
const ROOT_DIR = process.cwd();
const PUBLIC_DIR = path.resolve(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

const API_ROUTES = new Map([
  ['POST /api/auth/login', loginHandler],
  ['POST /api/auth/logout', logoutHandler],
  ['GET /api/content', contentHandler],
  ['POST /api/media', mediaHandler],
  ['POST /api/publish', publishHandler],
  ['POST /api/sync-sheet', syncSheetHandler]
]);

function computeGitBlobSha(buffer) {
  return crypto
    .createHash('sha1')
    .update(`blob ${buffer.length}\0`)
    .update(buffer)
    .digest('hex');
}

function resolvePublicPath(urlPathname) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  const normalized = cleanPath.endsWith('/') ? `${cleanPath}index.html` : cleanPath;
  const target = path.resolve(PUBLIC_DIR, `.${normalized}`);
  if (target !== PUBLIC_DIR && !target.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
    return null;
  }
  return target;
}

async function readStaticResponse(urlPathname) {
  const target = resolvePublicPath(urlPathname);
  if (!target) {
    return new Response('Ruta no permitida', { status: 403 });
  }
  try {
    const stat = await fs.stat(target);
    const filePath = stat.isDirectory() ? path.join(target, 'index.html') : target;
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      }
    });
  } catch {
    return new Response('Archivo no encontrado', { status: 404 });
  }
}

function createLocalGitHubFetch() {
  return async (url, options = {}) => {
    const parsed = new URL(String(url));
    const match = parsed.pathname.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
    if (!match) {
      return fetch(url, options);
    }

    const repoPath = match[1].split('/').map(decodeURIComponent).join('/');
    const targetPath = path.resolve(ROOT_DIR, repoPath);
    if (!targetPath.startsWith(`${PUBLIC_DIR}${path.sep}`)) {
      return new Response(JSON.stringify({ message: 'Ruta fuera de public/' }), { status: 403 });
    }

    const method = (options.method || 'GET').toUpperCase();
    if (method === 'GET') {
      try {
        const buf = await fs.readFile(targetPath);
        return new Response(JSON.stringify({
          path: repoPath,
          sha: computeGitBlobSha(buf),
          content: buf.toString('base64')
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      } catch {
        return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      }
    }

    if (method === 'PUT') {
      const payload = JSON.parse(options.body || '{}');
      let currentSha = null;
      try {
        const existingBuf = await fs.readFile(targetPath);
        currentSha = computeGitBlobSha(existingBuf);
      } catch {
        currentSha = null;
      }

      if (currentSha && payload.sha && payload.sha !== currentSha) {
        return new Response(JSON.stringify({ message: 'sha does not match' }), { status: 409 });
      }

      const nextBuf = Buffer.from(payload.content || '', 'base64');
      await fs.mkdir(path.dirname(targetPath), { recursive: true });
      await fs.writeFile(targetPath, nextBuf);
      const nextSha = computeGitBlobSha(nextBuf);

      return new Response(JSON.stringify({
        content: { path: repoPath, sha: nextSha },
        commit: { sha: nextSha }
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }

    return new Response(JSON.stringify({ message: 'Method Not Allowed' }), { status: 405 });
  };
}

async function toWebRequest(req, origin) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) {
      headers.set(key, Array.isArray(value) ? value.join(', ') : value);
    }
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  let body;
  if (hasBody) {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    body = Buffer.concat(chunks);
  }
  return new Request(`${origin}${req.url}`, { method: req.method, headers, body });
}

async function sendWebResponse(res, webRes) {
  const headers = {};
  for (const [key, value] of webRes.headers.entries()) {
    if (key.toLowerCase() !== 'set-cookie') {
      headers[key] = value;
    }
  }
  const cookies = typeof webRes.headers.getSetCookie === 'function'
    ? webRes.headers.getSetCookie().map((c) => c.replace(/;\s*Secure\b/gi, ''))
    : [];
  if (cookies.length > 0) {
    headers['Set-Cookie'] = cookies;
  }
  const bodyBuf = Buffer.from(await webRes.arrayBuffer());
  res.writeHead(webRes.status, headers);
  res.end(bodyBuf);
}

export async function createDevServer({ password = process.env.DEV_ADMIN_PASSWORD || 'FiliusDemo2026' } = {}) {
  const env = {
    ADMIN_PASSWORD_HASH: await hashPassword(password),
    SESSION_SECRET: crypto.randomBytes(32).toString('hex'),
    BRIDGE_SECRET: crypto.randomBytes(24).toString('hex'),
    GITHUB_TOKEN: 'local-dev-token',
    GITHUB_REPO: 'local/filiuscore-dev',
    GITHUB_BRANCH: 'main',
    ASSETS: { fetch: (assetUrl) => readStaticResponse(new URL(String(assetUrl)).pathname) }
  };
  const fetchImpl = createLocalGitHubFetch();

  const server = http.createServer(async (req, res) => {
    const hostHeader = req.headers.host || `${HOST}:${DEFAULT_PORT}`;
    const origin = `http://${hostHeader}`;
    const reqUrl = new URL(req.url || '/', origin);

    if (req.method === 'GET' && reqUrl.pathname === '/admin') {
      res.writeHead(302, { Location: '/admin/' });
      res.end();
      return;
    }

    const handler = API_ROUTES.get(`${req.method} ${reqUrl.pathname}`);
    if (handler) {
      try {
        const webReq = await toWebRequest(req, origin);
        const webRes = await handler({ request: webReq, env, fetchImpl });
        await sendWebResponse(res, webRes);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || 'Error interno en servidor local.' }));
      }
      return;
    }

    const staticRes = await readStaticResponse(reqUrl.pathname);
    await sendWebResponse(res, staticRes);
  });

  return { server, password, env };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { server, password } = await createDevServer();
  server.listen(DEFAULT_PORT, HOST, () => {
    console.log(`FiliusCore CMS en modo local (solo ${HOST}):`);
    console.log(`  Web pública: http://${HOST}:${DEFAULT_PORT}/`);
    console.log(`  Micro-panel: http://${HOST}:${DEFAULT_PORT}/admin/`);
    console.log(`  Clave demo:  ${password}`);
  });
}
