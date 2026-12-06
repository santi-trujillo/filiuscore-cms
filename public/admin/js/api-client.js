/**
 * Cliente HTTP same-origin para los endpoints /api/* de FiliusCore CMS.
 */

export class ApiError extends Error {
  constructor(message, status, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    credentials: 'same-origin',
    ...options
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const message = payload?.error || 'Ocurrió un error al comunicarse con el servidor.';
    throw new ApiError(message, response.status, payload?.details || null);
  }

  return payload;
}

export function fetchSchema() {
  return requestJson('/schema.json', {
    method: 'GET',
    cache: 'no-store'
  });
}

export function login(password) {
  return requestJson('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password })
  });
}

export function logout() {
  return requestJson('/api/auth/logout', {
    method: 'POST'
  });
}

export function getContent() {
  return requestJson('/api/content', {
    method: 'GET',
    cache: 'no-store'
  });
}

export function uploadMedia(blob, slug) {
  const formData = new FormData();
  const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/jpeg' ? 'jpg' : 'webp';
  formData.append('file', blob, `${slug || 'imagen'}.${ext}`);
  if (slug) {
    formData.append('slug', slug);
  }

  return requestJson('/api/media', {
    method: 'POST',
    body: formData
  });
}

export function publishContent(baseSha, content) {
  return requestJson('/api/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseSha, content })
  });
}
