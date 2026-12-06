/**
 * Redimensionamiento y compresión automática a WebP en el navegador.
 * Máximo 1600 px en el lado mayor, calidad 0.82 y verificación <= 2 MB.
 */

const MAX_DIMENSION = 1600;
const WEBP_QUALITY = 0.82;
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No se pudo leer la imagen seleccionada.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export async function compressImageToWebP(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Selecciona un archivo de imagen válido.');
  }
  if (file.type === 'image/svg+xml') {
    throw new Error('Por seguridad no se permiten archivos SVG. Usa JPG, PNG o WebP.');
  }

  let source;
  let width;
  let height;
  let shouldCloseBitmap = false;

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      source = bitmap;
      width = bitmap.width;
      height = bitmap.height;
      shouldCloseBitmap = true;
    } catch {
      source = await loadImageElement(file);
      width = source.naturalWidth;
      height = source.naturalHeight;
    }
  } else {
    source = await loadImageElement(file);
    width = source.naturalWidth;
    height = source.naturalHeight;
  }

  const maxSide = Math.max(width, height);
  const scale = maxSide > MAX_DIMENSION ? MAX_DIMENSION / maxSide : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    if (shouldCloseBitmap) source.close();
    throw new Error('Tu navegador no permite procesar imágenes en este momento.');
  }

  ctx.drawImage(source, 0, 0, targetWidth, targetHeight);
  if (shouldCloseBitmap) {
    source.close();
  }

  let blob = await canvasToBlob(canvas, 'image/webp', WEBP_QUALITY);
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.84);
  }
  if (!blob) {
    throw new Error('No fue posible comprimir la imagen.');
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    throw new Error('Incluso comprimida, la imagen supera los 2 MB permitidos.');
  }

  return {
    blob,
    width: targetWidth,
    height: targetHeight,
    sizeBytes: blob.size
  };
}
