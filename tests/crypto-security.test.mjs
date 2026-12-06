import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  MAX_PASSWORD_LENGTH,
  signSessionToken,
  timingSafeEqualStrings,
  verifyPassword,
  verifySessionToken
} from '../functions/api/_lib/crypto.js';
import { isSameOriginRequest } from '../functions/api/_lib/security.js';
import { base64ToUtf8, putFile, utf8ToBase64 } from '../functions/api/_lib/github.js';

const TEST_SECRET = 'secreto-de-prueba-super-seguro-de-32-caracteres-minimo';

test('hashPassword y verifyPassword generan formato PBKDF2-SHA256 válido y verifican en tiempo constante', async () => {
  const hash1 = await hashPassword('ClaveSegura2026!');
  const hash2 = await hashPassword('ClaveSegura2026!');

  assert.match(hash1, /^pbkdf2\$sha256\$100000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
  assert.notEqual(hash1, hash2);

  assert.equal(await verifyPassword('ClaveSegura2026!', hash1), true);
  assert.equal(await verifyPassword('ClaveIncorrecta', hash1), false);
  assert.equal(await verifyPassword('x'.repeat(MAX_PASSWORD_LENGTH + 1), hash1), false);
  assert.equal(await verifyPassword('ClaveSegura2026!', 'pbkdf2$sha256$999999$abc$def'), false);
});

test('timingSafeEqualStrings compara cadenas de igual y distinta longitud', async () => {
  assert.equal(await timingSafeEqualStrings('secreto-123', 'secreto-123'), true);
  assert.equal(await timingSafeEqualStrings('secreto-123', 'secreto-124'), false);
  assert.equal(await timingSafeEqualStrings('secreto-123', 'secreto-1234'), false);
});

test('signSessionToken y verifySessionToken validan firma, expiración y alteraciones', async () => {
  const now = 1_700_000_000_000;
  const token = await signSessionToken(TEST_SECRET, { ttlSeconds: 60, nowMs: now });

  const ok = await verifySessionToken(token, TEST_SECRET, { nowMs: now + 30_000 });
  assert.equal(ok.valid, true);
  assert.equal(ok.payload.sub, 'admin');

  const expired = await verifySessionToken(token, TEST_SECRET, { nowMs: now + 61_000 });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired');

  const tampered = token.slice(0, -2) + 'aa';
  const badSig = await verifySessionToken(tampered, TEST_SECRET, { nowMs: now + 10_000 });
  assert.equal(badSig.valid, false);

  const wrongSecret = await verifySessionToken(token, 'otro-' + TEST_SECRET, { nowMs: now + 10_000 });
  assert.equal(wrongSecret.valid, false);
});

test('isSameOriginRequest bloquea orígenes ajenos, null o ausentes y permite mismo origen', () => {
  const makeReq = (headers) => new Request('https://miweb.com/api/auth/login', { method: 'POST', headers });

  assert.equal(isSameOriginRequest(makeReq({ Origin: 'https://miweb.com' })), true);
  assert.equal(isSameOriginRequest(makeReq({ Referer: 'https://miweb.com/admin/' })), true);
  assert.equal(isSameOriginRequest(makeReq({ Origin: 'https://atacante.com' })), false);
  assert.equal(isSameOriginRequest(makeReq({ Origin: 'null' })), false);
  assert.equal(isSameOriginRequest(makeReq({})), false);
  assert.equal(
    isSameOriginRequest(
      makeReq({ Origin: 'https://custom.miweb.com' }),
      { ALLOWED_ORIGIN: 'https://custom.miweb.com' }
    ),
    true
  );
});

test('github.js codifica por bloques >80 KB sin desbordar pila y limpia saltos de línea al decodificar UTF-8', async () => {
  const largeText = 'Café Ñandú 🚀 — '.repeat(6000); // ~100 KB UTF-8
  const encoded = utf8ToBase64(largeText);
  const withNewlines = encoded.replace(/(.{60})/g, '$1\n');
  const decoded = base64ToUtf8(withNewlines);
  assert.equal(decoded, largeText);

  await assert.rejects(
    () =>
      putFile(
        'public/data/content.json',
        '{}',
        { sha: 'sha-viejo' },
        { GITHUB_TOKEN: 'tok', GITHUB_REPO: 'filius/demo' },
        {
          fetchImpl: async () => new Response(JSON.stringify({ message: 'Conflict' }), { status: 409 })
        }
      ),
    (err) => err.status === 409
  );
});
