import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { hashPassword } from '../functions/api/_lib/crypto.js';
import { utf8ToBase64 } from '../functions/api/_lib/github.js';
import { onRequestPost as loginHandler } from '../functions/api/auth/login.js';
import { onRequestPost as logoutHandler } from '../functions/api/auth/logout.js';
import { onRequestGet as contentHandler } from '../functions/api/content.js';

const SESSION_SECRET = 'secreto-super-largo-para-pruebas-de-endpoints-sprint1';
const sampleContent = fs.readFileSync(path.resolve('public/data/content.json'), 'utf8');

async function createEnv() {
  return {
    ADMIN_PASSWORD_HASH: await hashPassword('MiClaveFilius2026'),
    SESSION_SECRET,
    GITHUB_TOKEN: 'ghp_test_token',
    GITHUB_REPO: 'filiustec/demo-client',
    GITHUB_BRANCH: 'main'
  };
}

function extractCookiePair(setCookieHeader) {
  assert.ok(setCookieHeader, 'Debe existir cabecera Set-Cookie');
  return setCookieHeader.split(';')[0];
}

test('POST /api/auth/login rechaza Origin ajeno con 403 y sin CORS abierto', async () => {
  const env = await createEnv();
  const request = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://sitio-malicioso.com'
    },
    body: JSON.stringify({ password: 'MiClaveFilius2026' })
  });

  const res = await loginHandler({ request, env });
  assert.equal(res.status, 403);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
});

test('POST /api/auth/login rechaza clave incorrecta o >128 caracteres con 401', async () => {
  const env = await createEnv();

  const badReq = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://cliente.com'
    },
    body: JSON.stringify({ password: 'clave-equivocada' })
  });
  const badRes = await loginHandler({ request: badReq, env });
  assert.equal(badRes.status, 401);
  assert.equal(badRes.headers.get('Set-Cookie'), null);

  const tooLongReq = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://cliente.com'
    },
    body: JSON.stringify({ password: 'x'.repeat(129) })
  });
  const tooLongRes = await loginHandler({ request: tooLongReq, env });
  assert.equal(tooLongRes.status, 401);
});

test('POST /api/auth/login emite cookie segura con clave correcta y logout la limpia', async () => {
  const env = await createEnv();
  const loginReq = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://cliente.com'
    },
    body: JSON.stringify({ password: 'MiClaveFilius2026' })
  });

  const loginRes = await loginHandler({ request: loginReq, env });
  assert.equal(loginRes.status, 200);
  const setCookie = loginRes.headers.get('Set-Cookie');
  assert.ok(setCookie.includes('HttpOnly'));
  assert.ok(setCookie.includes('Secure'));
  assert.ok(setCookie.includes('SameSite=Strict'));
  assert.ok(setCookie.includes('Path=/api'));
  assert.ok(setCookie.includes('Max-Age=86400'));

  const logoutReq = new Request('https://cliente.com/api/auth/logout', {
    method: 'POST',
    headers: {
      Origin: 'https://cliente.com',
      Cookie: extractCookiePair(setCookie)
    }
  });
  const logoutRes = await logoutHandler({ request: logoutReq, env });
  assert.equal(logoutRes.status, 200);
  assert.ok(logoutRes.headers.get('Set-Cookie').includes('Max-Age=0'));
});

test('GET /api/content exige sesión (401) y con sesión válida devuelve content.json y sha desde GitHub', async () => {
  const env = await createEnv();

  const unauthReq = new Request('https://cliente.com/api/content', { method: 'GET' });
  const unauthRes = await contentHandler({ request: unauthReq, env });
  assert.equal(unauthRes.status, 401);

  const loginReq = new Request('https://cliente.com/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://cliente.com'
    },
    body: JSON.stringify({ password: 'MiClaveFilius2026' })
  });
  const loginRes = await loginHandler({ request: loginReq, env });
  const cookiePair = extractCookiePair(loginRes.headers.get('Set-Cookie'));

  const encodedGitHubContent = utf8ToBase64(sampleContent).replace(/(.{64})/g, '$1\n');
  const mockFetch = async (url, options) => {
    assert.ok(url.includes('/repos/filiustec/demo-client/contents/public/data/content.json'));
    assert.equal(options.headers.Authorization, 'Bearer ghp_test_token');
    return new Response(
      JSON.stringify({
        path: 'public/data/content.json',
        sha: 'abc123sha',
        content: encodedGitHubContent
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const contentReq = new Request('https://cliente.com/api/content', {
    method: 'GET',
    headers: { Cookie: cookiePair }
  });
  const contentRes = await contentHandler({ request: contentReq, env, fetchImpl: mockFetch });
  assert.equal(contentRes.status, 200);

  const json = await contentRes.json();
  assert.equal(json.sha, 'abc123sha');
  assert.equal(json.updatedAt, '2026-12-06T21:00:00.000Z');
  assert.equal(json.content.sections.configuracion.nombre, 'Café & Taller Origen');
});
