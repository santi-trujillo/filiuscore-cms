import {
  MAX_PASSWORD_LENGTH,
  signSessionToken,
  verifyPassword
} from '../_lib/crypto.js';
import {
  buildSessionCookie,
  errorResponse,
  jsonResponse,
  readJsonBody,
  requireSameOrigin,
  SESSION_MAX_AGE_SECONDS
} from '../_lib/security.js';

/**
 * POST /api/auth/login
 * Verifica credenciales con PBKDF2-SHA256 y emite cookie de sesión HMAC-SHA256.
 */
export async function onRequestPost(context) {
  const { request, env = {} } = context;

  const originError = requireSameOrigin(request, env);
  if (originError) {
    return originError;
  }

  if (!env.ADMIN_PASSWORD_HASH || !env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    return errorResponse('Configuración de autenticación incompleta en el servidor.', 500);
  }

  const bodyResult = await readJsonBody(request, 16384);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const password = bodyResult.data?.password;
  if (typeof password !== 'string' || password.length === 0 || password.length > MAX_PASSWORD_LENGTH) {
    return errorResponse('Contraseña incorrecta.', 401);
  }

  const isValid = await verifyPassword(password, env.ADMIN_PASSWORD_HASH);
  if (!isValid) {
    return errorResponse('Contraseña incorrecta.', 401);
  }

  const token = await signSessionToken(env.SESSION_SECRET, {
    ttlSeconds: SESSION_MAX_AGE_SECONDS
  });

  return jsonResponse(
    { ok: true, message: 'Sesión iniciada correctamente.' },
    200,
    { 'Set-Cookie': buildSessionCookie(token, SESSION_MAX_AGE_SECONDS) }
  );
}
