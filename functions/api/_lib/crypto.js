/**
 * Utilidades criptográficas basadas únicamente en Web Crypto API estándar.
 * Compatible con Cloudflare Workers y Node.js >= 20 sin dependencias externas.
 */

export const PBKDF2_ITERATIONS = 100_000;
export const MAX_PASSWORD_LENGTH = 128;
const MIN_SECRET_LENGTH = 32;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const CHUNK_SIZE = 8192;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

/**
 * Codifica un Uint8Array en Base64 estándar procesando por bloques para evitar
 * desbordamientos de pila con archivos grandes.
 */
export function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const chunk = bytes.subarray(i, i + CHUNK_SIZE);
    binary += String.fromCharCode.apply(null, chunk);
  }
  return btoa(binary);
}

/**
 * Decodifica una cadena Base64 (limpiando espacios y saltos de línea) a Uint8Array.
 */
export function base64ToBytes(base64) {
  const cleaned = String(base64).replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function base64UrlToBytes(base64Url) {
  if (typeof base64Url !== 'string' || !/^[A-Za-z0-9_-]*$/.test(base64Url)) {
    throw new Error('Formato Base64URL inválido.');
  }
  const padded = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
}

/**
 * Comparación en tiempo constante de dos arreglos de bytes de igual longitud.
 */
export function timingSafeEqualBytes(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) {
    return false;
  }
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Comparación en tiempo constante para cadenas de longitud arbitraria.
 * Normaliza con SHA-256 para evitar filtrar la longitud por temporización.
 */
export async function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') {
    return false;
  }
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', textEncoder.encode(a)),
    crypto.subtle.digest('SHA-256', textEncoder.encode(b))
  ]);
  const bytesEqual = timingSafeEqualBytes(new Uint8Array(hashA), new Uint8Array(hashB));
  return bytesEqual && a.length === b.length;
}

async function derivePbkdf2Bits(password, salt, iterations) {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    keyMaterial,
    HASH_BYTES * 8
  );
  return new Uint8Array(bits);
}

/**
 * Genera un hash PBKDF2-SHA256 con 100,000 iteraciones (límite nativo de Cloudflare Workers).
 */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new Error('La contraseña no puede estar vacía.');
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`La contraseña no puede superar ${MAX_PASSWORD_LENGTH} caracteres.`);
  }
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await derivePbkdf2Bits(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$sha256$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

/**
 * Verifica una contraseña frente a un hash PBKDF2-SHA256 almacenado.
 */
export async function verifyPassword(password, storedHash) {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    password.length > MAX_PASSWORD_LENGTH ||
    typeof storedHash !== 'string'
  ) {
    return false;
  }

  const parts = storedHash.split('$');
  if (parts.length !== 5) {
    return false;
  }
  const [scheme, algorithm, iterRaw, saltB64, hashB64] = parts;
  if (scheme !== 'pbkdf2' || algorithm !== 'sha256') {
    return false;
  }

  const iterations = Number.parseInt(iterRaw, 10);
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > PBKDF2_ITERATIONS) {
    return false;
  }

  try {
    const salt = base64UrlToBytes(saltB64);
    const expected = base64UrlToBytes(hashB64);
    if (salt.length < SALT_BYTES || expected.length !== HASH_BYTES) {
      return false;
    }
    const derived = await derivePbkdf2Bits(password, salt, iterations);
    return timingSafeEqualBytes(derived, expected);
  } catch {
    return false;
  }
}

async function importHmacKey(secret, usage) {
  if (typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET debe tener al menos ${MIN_SECRET_LENGTH} caracteres.`);
  }
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage]
  );
}

/**
 * Firma un token de sesión compacto (payloadBase64Url.hmacBase64Url).
 */
export async function signSessionToken(secret, { ttlSeconds = 86400, nowMs = Date.now(), subject = 'admin' } = {}) {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttlSeconds;
  const nonce = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(12)));
  const payload = { sub: subject, iat, exp, jti: nonce };
  const payloadPart = bytesToBase64Url(textEncoder.encode(JSON.stringify(payload)));

  const key = await importHmacKey(secret, 'sign');
  const signature = await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadPart));
  const signaturePart = bytesToBase64Url(new Uint8Array(signature));
  return `${payloadPart}.${signaturePart}`;
}

/**
 * Verifica firma HMAC-SHA256 y expiración de un token de sesión.
 */
export async function verifySessionToken(token, secret, { nowMs = Date.now() } = {}) {
  if (typeof token !== 'string' || typeof secret !== 'string' || secret.length < MIN_SECRET_LENGTH) {
    return { valid: false, reason: 'missing_or_invalid' };
  }
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || token.indexOf('.', dotIdx + 1) !== -1) {
    return { valid: false, reason: 'malformed' };
  }

  const payloadPart = token.slice(0, dotIdx);
  const signaturePart = token.slice(dotIdx + 1);
  if (!payloadPart || !signaturePart) {
    return { valid: false, reason: 'malformed' };
  }

  try {
    const providedSig = base64UrlToBytes(signaturePart);
    const key = await importHmacKey(secret, 'sign');
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, textEncoder.encode(payloadPart))
    );
    if (!timingSafeEqualBytes(providedSig, expectedSig)) {
      return { valid: false, reason: 'invalid_signature' };
    }

    const payloadJson = textDecoder.decode(base64UrlToBytes(payloadPart));
    const payload = JSON.parse(payloadJson);
    const nowSec = Math.floor(nowMs / 1000);
    if (!payload || typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || nowSec >= payload.exp) {
      return { valid: false, reason: 'expired' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'corrupt' };
  }
}
