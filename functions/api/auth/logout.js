import {
  buildClearSessionCookie,
  jsonResponse,
  requireSameOrigin
} from '../_lib/security.js';

/**
 * POST /api/auth/logout
 * Limpia la cookie de sesión de forma explícita.
 */
export async function onRequestPost(context) {
  const { request, env = {} } = context;

  const originError = requireSameOrigin(request, env);
  if (originError) {
    return originError;
  }

  return jsonResponse(
    { ok: true, message: 'Sesión cerrada correctamente.' },
    200,
    { 'Set-Cookie': buildClearSessionCookie() }
  );
}
