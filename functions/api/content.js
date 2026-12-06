import { getFile, GitHubApiError } from './_lib/github.js';
import { errorResponse, jsonResponse, requireAuth } from './_lib/security.js';

const CONTENT_FILE_PATH = 'public/data/content.json';

/**
 * GET /api/content
 * Devuelve el content.json vigente junto con su SHA de GitHub y metadatos.
 */
export async function onRequestGet(context) {
  const { request, env = {}, fetchImpl = fetch } = context;

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return auth.response;
  }

  try {
    const file = await getFile(CONTENT_FILE_PATH, env, { fetchImpl });
    let parsed;
    try {
      parsed = JSON.parse(file.text);
    } catch {
      return errorResponse('El archivo de contenidos almacenado no es un JSON válido.', 502);
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.sections) {
      return errorResponse('La estructura de content.json es inválida.', 502);
    }

    return jsonResponse({
      sha: file.sha,
      updatedAt: parsed.meta?.updatedAt || null,
      content: parsed
    }, 200);
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('Error inesperado al consultar el contenido.', 500);
  }
}
