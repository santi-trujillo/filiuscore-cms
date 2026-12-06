import { GitHubApiError, putFile } from './_lib/github.js';
import { loadSchema } from './_lib/schema-loader.js';
import {
  errorResponse,
  jsonResponse,
  readJsonBody,
  requireAuth,
  requireSameOrigin
} from './_lib/security.js';
import { syncContentToSheets } from './_lib/sheets.js';
import { validateContent } from './_lib/validator.js';

const CONTENT_FILE_PATH = 'public/data/content.json';
const MAX_PUBLISH_BYTES = 1024 * 1024;

/**
 * POST /api/publish
 * Valida sesión, Origin, baseSha (409 Conflict) y todo el payload contra schema.json,
 * luego publica public/data/content.json en GitHub en un único commit/deploy.
 */
export async function onRequestPost(context) {
  const { request, env = {}, fetchImpl = fetch } = context;

  const originError = requireSameOrigin(request, env);
  if (originError) {
    return originError;
  }

  const auth = await requireAuth(request, env);
  if (!auth.ok) {
    return auth.response;
  }

  const bodyResult = await readJsonBody(request, MAX_PUBLISH_BYTES);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  const { baseSha, content } = bodyResult.data || {};
  if (typeof baseSha !== 'string' || !baseSha.trim()) {
    return errorResponse('Falta el identificador de versión (baseSha) para publicar de forma segura.', 400);
  }

  let schema;
  try {
    schema = await loadSchema(request, env, { fetchImpl });
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('No se pudo cargar schema.json para validar la publicación.', 500);
  }

  const validation = validateContent(content, schema);
  if (!validation.valid) {
    return errorResponse(
      'Hay errores de validación en los datos. Revisa los campos marcados.',
      422,
      validation.errors
    );
  }

  const updatedAt = new Date().toISOString();
  const nextVersion = (validation.data.meta?.version || 0) + 1;
  const finalContent = {
    meta: {
      version: nextVersion,
      updatedAt
    },
    sections: validation.data.sections
  };

  try {
    const putResult = await putFile(
      CONTENT_FILE_PATH,
      `${JSON.stringify(finalContent, null, 2)}\n`,
      {
        sha: baseSha.trim(),
        message: `Publica cambios de contenido (v${nextVersion})`
      },
      env,
      { fetchImpl }
    );

    const sheetsSync = await syncContentToSheets(finalContent, schema, env, { fetchImpl });

    return jsonResponse(
      {
        ok: true,
        sha: putResult.sha,
        updatedAt,
        version: nextVersion,
        sheetsSync,
        content: finalContent
      },
      200
    );
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('Error inesperado al publicar los cambios.', 500);
  }
}
