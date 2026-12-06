/**
 * Utilidades puras para validación binaria de imágenes (magic bytes),
 * límite de tamaño y generación de rutas seguras en public/uploads/.
 */

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024;
const MAX_SLUG_LENGTH = 48;

function matchesBytes(bytes, offset, signature) {
  if (bytes.length < offset + signature.length) {
    return false;
  }
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Detecta el formato real inspeccionando los magic bytes del archivo.
 * Solo permite WebP, PNG y JPEG (rechaza SVG, HTML o binarios disfrazados).
 */
export function detectImageFormat(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) {
    return null;
  }

  // WebP: "RIFF" (0..3) + "WEBP" (8..11)
  const isRiff = matchesBytes(bytes, 0, [0x52, 0x49, 0x46, 0x46]);
  const isWebp = matchesBytes(bytes, 8, [0x57, 0x45, 0x42, 0x50]);
  if (isRiff && isWebp) {
    return { format: 'webp', extension: 'webp', mimeType: 'image/webp' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (matchesBytes(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: 'png', extension: 'png', mimeType: 'image/png' };
  }

  // JPEG: FF D8 FF
  if (matchesBytes(bytes, 0, [0xff, 0xd8, 0xff])) {
    return { format: 'jpeg', extension: 'jpg', mimeType: 'image/jpeg' };
  }

  return null;
}

/**
 * Valida tamaño y firma binaria real de una imagen recibida.
 */
export function validateMediaBytes(bytes, { maxBytes = MAX_MEDIA_BYTES } = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return { ok: false, status: 400, error: 'El archivo de imagen está vacío.' };
  }

  if (bytes.length > maxBytes) {
    return { ok: false, status: 413, error: 'La imagen supera el límite máximo de 2 MB.' };
  }

  const detected = detectImageFormat(bytes);
  if (!detected) {
    return {
      ok: false,
      status: 415,
      error: 'Archivo no válido. Solo se permiten imágenes reales WebP, PNG o JPEG.'
    };
  }

  return { ok: true, ...detected };
}

/**
 * Normaliza un nombre o slug a caracteres seguros URL/archivo.
 */
export function sanitizeMediaSlug(rawName) {
  if (typeof rawName !== 'string' || !rawName.trim()) {
    return 'imagen';
  }
  const withoutExtension = rawName.trim().replace(/\.[a-z0-9]{1,8}$/i, '');
  const slug = withoutExtension
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH);

  return slug || 'imagen';
}

/**
 * Construye nombres y rutas consistentes usando la extensión derivada de magic bytes.
 */
export function buildMediaPaths(rawSlug, extension, timestampMs = Date.now()) {
  const safeSlug = sanitizeMediaSlug(rawSlug);
  const filename = `${safeSlug}-${timestampMs}.${extension}`;
  return {
    filename,
    repoPath: `public/uploads/${filename}`,
    publicPath: `/uploads/${filename}`
  };
}
