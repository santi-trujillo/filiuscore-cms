import { getFile } from './github.js';

const SCHEMA_PUBLIC_URL_PATH = '/schema.json';
const SCHEMA_REPO_PATH = 'public/schema.json';

/**
 * Carga schema.json desde env.ASSETS en Cloudflare Pages Functions,
 * con respaldo a GitHub Contents API cuando ASSETS no está disponible.
 */
export async function loadSchema(request, env = {}, { fetchImpl = fetch } = {}) {
  if (env?.ASSETS && typeof env.ASSETS.fetch === 'function') {
    const assetUrl = new URL(SCHEMA_PUBLIC_URL_PATH, request.url);
    const assetResponse = await env.ASSETS.fetch(assetUrl);
    if (assetResponse.ok) {
      return assetResponse.json();
    }
  }

  const file = await getFile(SCHEMA_REPO_PATH, env, { fetchImpl });
  return JSON.parse(file.text);
}
