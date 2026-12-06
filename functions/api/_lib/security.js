import { verifySessionToken } from './crypto.js';

export const SESSION_COOKIE_NAME = 'fc_session';
export const SESSION_MAX_AGE_SECONDS = 86400;

const BASE_SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};

/**
 * Construye una respuesta JSON con cabeceras de seguridad por defecto (sin CORS abierto).
 */
export function jsonResponse(data, status = 200, extraHeaders = {}) {
  const headers = new Headers(BASE_SECURITY_HEADERS);
  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export function errorResponse(message, status = 400, details = undefined, extraHeaders = {}) {
  const body = details !== undefined ? { error: message, details } : { error: message };
  return jsonResponse(body, status, extraHeaders);
}

export function buildSessionCookie(token, maxAge = SESSION_MAX_AGE_SECONDS) {
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=${maxAge}`;
}

export function buildClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

/**
 * Parsea la cabecera Cookie en un objeto sin prototipo para evitar colisiones.
 */
export function parseCookies(cookieHeader) {
  const cookies = Object.create(null);
  if (typeof cookieHeader !== 'string' || !cookieHeader.trim()) {
    return cookies;
  }
  for (const segment of cookieHeader.split(';')) {
    const eqIndex = segment.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = segment.slice(0, eqIndex).trim();
    const value = segment.slice(eqIndex + 1).trim();
    if (!name || name === '__proto__' || name === 'constructor' || name === 'prototype') {
      continue;
    }
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      cookies[name] = value;
    }
  }
  return cookies;
}

function parseStrictOrigin(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl || rawUrl === 'null') {
    return null;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

/**
 * Verifica que la petición mutable provenga estrictamente del mismo origen
 * (o del ALLOWED_ORIGIN configurado sin comodines).
 */
export function isSameOriginRequest(request, env = {}) {
  const requestOrigin = parseStrictOrigin(request.url);
  if (!requestOrigin) {
    return false;
  }

  const allowedOrigins = new Set([requestOrigin]);
  if (env.ALLOWED_ORIGIN) {
    const configuredOrigin = parseStrictOrigin(env.ALLOWED_ORIGIN);
    if (configuredOrigin) {
      allowedOrigins.add(configuredOrigin);
    }
  }

  const originHeader = request.headers.get('Origin');
  if (originHeader !== null) {
    const parsedOrigin = parseStrictOrigin(originHeader);
    return parsedOrigin !== null && allowedOrigins.has(parsedOrigin);
  }

  const refererHeader = request.headers.get('Referer');
  if (refererHeader !== null) {
    const parsedRefererOrigin = parseStrictOrigin(refererHeader);
    return parsedRefererOrigin !== null && allowedOrigins.has(parsedRefererOrigin);
  }

  return false;
}

/**
 * Guarda CSRF/Origin para endpoints POST.
 */
export function requireSameOrigin(request, env = {}) {
  if (isSameOriginRequest(request, env)) {
    return null;
  }
  return errorResponse('Origen de la petición no permitido.', 403);
}

/**
 * Guarda de sesión basada en cookie HMAC-SHA256.
 */
export async function requireAuth(request, env = {}, { nowMs = Date.now() } = {}) {
  if (!env?.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return {
      ok: false,
      response: errorResponse('Configuración de seguridad incompleta en el servidor.', 500)
    };
  }

  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) {
    return {
      ok: false,
      response: errorResponse('No hay una sesión activa. Inicia sesión para continuar.', 401)
    };
  }

  const result = await verifySessionToken(token, env.SESSION_SECRET, { nowMs });
  if (!result.valid) {
    return {
      ok: false,
      response: errorResponse('Tu sesión expiró o no es válida. Inicia sesión nuevamente.', 401)
    };
  }

  return { ok: true, session: result.payload };
}

/**
 * Lee y parsea un cuerpo JSON validando Content-Type y tamaño máximo.
 */
export async function readJsonBody(request, maxBytes = 65536) {
  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return {
      ok: false,
      response: errorResponse('La petición debe enviarse en formato JSON.', 415)
    };
  }

  let rawText = '';
  try {
    rawText = await request.text();
  } catch {
    return {
      ok: false,
      response: errorResponse('No se pudo leer el cuerpo de la petición.', 400)
    };
  }

  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    return {
      ok: false,
      response: errorResponse('El tamaño de los datos enviados supera el límite permitido.', 413)
    };
  }

  if (!rawText.trim()) {
    return {
      ok: false,
      response: errorResponse('El cuerpo JSON no puede estar vacío.', 400)
    };
  }

  try {
    const data = JSON.parse(rawText);
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: errorResponse('El formato JSON enviado no es válido.', 400)
    };
  }
}
