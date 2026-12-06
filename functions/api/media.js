import { GitHubApiError, putFile } from './_lib/github.js';
import { buildMediaPaths, MAX_MEDIA_BYTES, validateMediaBytes } from './_lib/media-utils.js';
import { errorResponse, jsonResponse, requireAuth, requireSameOrigin } from './_lib/security.js';

const MULTIPART_OVERHEAD_BYTES = 256 * 1024;

/**
 * POST /api/media
 * Valida sesión, Origin, tamaño <= 2 MB y magic bytes reales; guarda en public/uploads/
 * usando [skip ci] para no consumir cuota de despliegues en Cloudflare Pages.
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

  const rawContentLength = request.headers.get('Content-Length');
  if (rawContentLength !== null) {
    const parsedLen = Number.parseInt(rawContentLength, 10);
    if (Number.isFinite(parsedLen) && parsedLen > MAX_MEDIA_BYTES + MULTIPART_OVERHEAD_BYTES) {
      return errorResponse('La imagen supera el límite máximo de 2 MB.', 413);
    }
  }

  const contentType = request.headers.get('Content-Type') || '';
  if (!contentType.toLowerCase().includes('multipart/form-data')) {
    return errorResponse('La imagen debe enviarse como formulario multipart/form-data.', 415);
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return errorResponse('No se pudo procesar el archivo enviado.', 400);
  }

  const file = formData.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') {
    return errorResponse('Debes adjuntar un archivo en el campo "file".', 400);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateMediaBytes(bytes);
  if (!validation.ok) {
    return errorResponse(validation.error, validation.status);
  }

  const slugInput = formData.get('slug');
  const rawSlug = typeof slugInput === 'string' && slugInput.trim() ? slugInput : file.name;
  const { filename, repoPath, publicPath } = buildMediaPaths(rawSlug, validation.extension);

  try {
    const result = await putFile(
      repoPath,
      bytes,
      {
        isBinary: true,
        message: `Sube imagen ${filename} [skip ci]`
      },
      env,
      { fetchImpl }
    );

    return jsonResponse(
      {
        ok: true,
        path: publicPath,
        filename,
        mimeType: validation.mimeType,
        sizeBytes: bytes.length,
        sha: result.sha
      },
      201
    );
  } catch (err) {
    if (err instanceof GitHubApiError) {
      return errorResponse(err.message, err.status);
    }
    return errorResponse('Error inesperado al guardar la imagen.', 500);
  }
}
