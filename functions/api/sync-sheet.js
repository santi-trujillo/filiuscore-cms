import { timingSafeEqualStrings } from './_lib/crypto.js';
import { getFile, GitHubApiError, putFile } from './_lib/github.js';
import { loadSchema } from './_lib/schema-loader.js';
import { errorResponse, jsonResponse, readJsonBody } from './_lib/security.js';
import { mapTabsToContent } from './_lib/sheet-mapper.js';

const CONTENT_FILE_PATH = 'public/data/content.json';
const MAX_SYNC_BYTES = 1024 * 1024;

/**
 * POST /api/sync-sheet
 * Invocado servidor-a-servidor desde Google Apps Script mediante X-Filius-Secret.
 */
export async function onRequestPost(context) {
  const { request, env = {}, fetchImpl = fetch } = context;

  const expectedSecret = env.BRIDGE_SECRET;
  if (typeof expectedSecret !== 'string' || expectedSecret.length < 16) {
    return errorResponse('Configuración del puente de Google Sheets incompleta en el servidor.', 500);
  }

  const providedSecret = request.headers.get('X-Filius-Secret') || '';
  const authorized = providedSecret.length > 0 && await timingSafeEqualStrings(providedSecret, expectedSecret);
  if (!authorized) {
    return errorResponse('Secreto de sincronización inválido o ausente.', 401);
  }

  const bodyResult = await readJsonBody(request, MAX_SYNC_BYTES);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }

  let schema;
  try {
    schema = await loadSchema(request, env, { fetchImpl });
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('No se pudo cargar schema.json para validar la hoja.', 500);
  }

  const mapped = mapTabsToContent(bodyResult.data?.tabs, schema);
  if (!mapped.valid) {
    return errorResponse(
      'No se pudo publicar por errores en la hoja de cálculo. Revisa las celdas indicadas.',
      422,
      mapped.errors
    );
  }

  let currentSha;
  let currentVersion = 0;
  try {
    const existing = await getFile(CONTENT_FILE_PATH, env, { fetchImpl });
    currentSha = existing.sha;
    const parsedExisting = JSON.parse(existing.text);
    if (typeof parsedExisting?.meta?.version === 'number') {
      currentVersion = parsedExisting.meta.version;
    }
  } catch (err) {
    if (!(err instanceof GitHubApiError && err.status === 404)) {
      if (err instanceof GitHubApiError) {
        return errorResponse(err.message, err.status);
      }
      return errorResponse('No se pudo consultar la versión vigente en GitHub.', 502);
    }
  }

  const nextVersion = currentVersion + 1;
  const updatedAt = new Date().toISOString();
  const finalContent = {
    meta: { version: nextVersion, updatedAt },
    sections: mapped.data.sections
  };

  try {
    const putResult = await putFile(
      CONTENT_FILE_PATH,
      `${JSON.stringify(finalContent, null, 2)}\n`,
      {
        sha: currentSha,
        message: `Publica cambios desde Google Sheets (v${nextVersion})`
      },
      env,
      { fetchImpl }
    );

    return jsonResponse(
      {
        ok: true,
        sha: putResult.sha,
        version: nextVersion,
        updatedAt,
        generatedIds: mapped.generatedIds,
        content: finalContent
      },
      200
    );
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('Error inesperado al guardar en GitHub desde Google Sheets.', 500);
  }
}
