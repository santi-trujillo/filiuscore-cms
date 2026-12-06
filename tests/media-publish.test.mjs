import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from '../functions/api/_lib/crypto.js';
import { utf8ToBase64 } from '../functions/api/_lib/github.js';
import {
  buildMediaPaths,
  detectImageFormat,
  MAX_MEDIA_BYTES,
  validateMediaBytes
} from '../functions/api/_lib/media-utils.js';
import { onRequestPost as loginHandler } from '../functions/api/auth/login.js';
import { onRequestPost as mediaHandler } from '../functions/api/media.js';
import { onRequestPost as publishHandler } from '../functions/api/publish.js';

const schemaText = fs.readFileSync(path.resolve('public/schema.json'), 'utf8');
const initialContent = JSON.parse(
  fs.readFileSync(path.resolve('public/data/content.json'), 'utf8')
);

const SESSION_SECRET = 'secreto-super-largo-para-pruebas-media-publish-sprint2';

function makeWebpBytes(totalLen = 32) {
  const bytes = new Uint8Array(totalLen);
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50], 0);
  return bytes;
}

function makePngBytes(totalLen = 32) {
  const bytes = new Uint8Array(totalLen);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  return bytes;
}

function makeJpegBytes(totalLen = 32) {
  const bytes = new Uint8Array(totalLen);
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
  return bytes;
}

async function createSessionContext() {
  const env = {
    ADMIN_PASSWORD_HASH: await hashPassword('ClaveSprint2!'),
    SESSION_SECRET,
    GITHUB_TOKEN: 'ghp_test_sprint2',
    GITHUB_REPO: 'filiustec/demo-client',
    GITHUB_BRANCH: 'main',
    ASSETS: {
      fetch: async () => new Response(schemaText, { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
  };

  const loginReq = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://cliente.com' },
    body: JSON.stringify({ password: 'ClaveSprint2!' })
  });
  const loginRes = await loginHandler({ request: loginReq, env });
  const cookie = loginRes.headers.get('Set-Cookie').split(';')[0];
  return { env, cookie };
}

test('media-utils detecta magic bytes reales y deriva extensión honesta', () => {
  assert.equal(detectImageFormat(makeWebpBytes()).extension, 'webp');
  assert.equal(detectImageFormat(makePngBytes()).extension, 'png');
  assert.equal(detectImageFormat(makeJpegBytes()).extension, 'jpg');

  const fakeHtml = new TextEncoder().encode('<html><script>alert(1)</script></html>');
  assert.equal(detectImageFormat(fakeHtml), null);
  assert.equal(validateMediaBytes(fakeHtml).status, 415);
  assert.equal(validateMediaBytes(new Uint8Array(MAX_MEDIA_BYTES + 1)).status, 413);

  const paths = buildMediaPaths('Café & Pan.jpg', 'png', 1700000000);
  assert.equal(paths.filename, 'cafe-pan-1700000000.png');
  assert.equal(paths.publicPath, '/uploads/cafe-pan-1700000000.png');
});

test('POST /api/media rechaza archivos falsos y >2MB, y sube WebP/PNG con [skip ci]', async () => {
  const { env, cookie } = await createSessionContext();

  const unauthRes = await mediaHandler({
    request: new Request('https://cliente.com/api/media', {
      method: 'POST',
      headers: { Origin: 'https://cliente.com' }
    }),
    env
  });
  assert.equal(unauthRes.status, 401);

  const fakeForm = new FormData();
  fakeForm.append('file', new Blob(['<svg onload=alert(1)>'], { type: 'image/webp' }), 'falsa.webp');
  const fakeRes = await mediaHandler({
    request: new Request('https://cliente.com/api/media', {
      method: 'POST',
      headers: { Origin: 'https://cliente.com', Cookie: cookie },
      body: fakeForm
    }),
    env
  });
  assert.equal(fakeRes.status, 415);

  const bigForm = new FormData();
  bigForm.append('file', new Blob([makeWebpBytes(MAX_MEDIA_BYTES + 10)], { type: 'image/webp' }), 'grande.webp');
  const bigRes = await mediaHandler({
    request: new Request('https://cliente.com/api/media', {
      method: 'POST',
      headers: { Origin: 'https://cliente.com', Cookie: cookie },
      body: bigForm
    }),
    env
  });
  assert.equal(bigRes.status, 413);

  let capturedCommitMessage = '';
  const mockFetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    capturedCommitMessage = body.message;
    return new Response(
      JSON.stringify({ content: { path: 'public/uploads/ok.webp', sha: 'imgsha1' } }),
      { status: 201 }
    );
  };

  const okForm = new FormData();
  okForm.append('file', new Blob([makeWebpBytes()], { type: 'image/webp' }), 'Espresso Doble.webp');
  okForm.append('slug', 'Espresso Doble');
  const okRes = await mediaHandler({
    request: new Request('https://cliente.com/api/media', {
      method: 'POST',
      headers: { Origin: 'https://cliente.com', Cookie: cookie },
      body: okForm
    }),
    env,
    fetchImpl: mockFetch
  });
  assert.equal(okRes.status, 201);
  const okJson = await okRes.json();
  assert.match(okJson.path, /^\/uploads\/espresso-doble-\d+\.webp$/);
  assert.ok(capturedCommitMessage.includes('[skip ci]'));

  const pngForm = new FormData();
  pngForm.append('file', new Blob([makePngBytes()], { type: 'image/png' }), 'logo.png');
  const pngRes = await mediaHandler({
    request: new Request('https://cliente.com/api/media', {
      method: 'POST',
      headers: { Origin: 'https://cliente.com', Cookie: cookie },
      body: pngForm
    }),
    env,
    fetchImpl: mockFetch
  });
  assert.equal(pngRes.status, 201);
  assert.match((await pngRes.json()).path, /\.png$/);
});

test('POST /api/publish valida schema (ASSETS y fallback GitHub), maneja 409 Conflict y publica v+1', async () => {
  const { env, cookie } = await createSessionContext();

  const invalidContent = structuredClone(initialContent);
  invalidContent.sections.configuracion.titular = '<script>alert(1)</script>';
  const invalidRes = await publishHandler({
    request: new Request('https://cliente.com/api/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://cliente.com',
        Cookie: cookie
      },
      body: JSON.stringify({ baseSha: 'sha-1', content: invalidContent })
    }),
    env
  });
  assert.equal(invalidRes.status, 422);

  const conflictRes = await publishHandler({
    request: new Request('https://cliente.com/api/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://cliente.com',
        Cookie: cookie
      },
      body: JSON.stringify({ baseSha: 'sha-viejo', content: initialContent })
    }),
    env,
    fetchImpl: async () => new Response(JSON.stringify({ message: 'SHA mismatch' }), { status: 409 })
  });
  assert.equal(conflictRes.status, 409);

  // Prueba fallback sin env.ASSETS leyendo public/schema.json desde GitHub
  const envWithoutAssets = { ...env, ASSETS: undefined };
  const okRes = await publishHandler({
    request: new Request('https://cliente.com/api/publish', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://cliente.com',
        Cookie: cookie
      },
      body: JSON.stringify({ baseSha: 'sha-actual', content: initialContent })
    }),
    env: envWithoutAssets,
    fetchImpl: async (url, options) => {
      if (options.method === 'GET' && url.includes('public/schema.json')) {
        return new Response(
          JSON.stringify({ path: 'public/schema.json', sha: 'schemasha', content: utf8ToBase64(schemaText) }),
          { status: 200 }
        );
      }
      if (options.method === 'PUT' && url.includes('public/data/content.json')) {
        return new Response(
          JSON.stringify({ content: { path: 'public/data/content.json', sha: 'sha-nuevo' } }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    }
  });
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.sha, 'sha-nuevo');
  assert.equal(okJson.version, 2);
});
