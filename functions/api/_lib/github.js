import { base64ToBytes, bytesToBase64 } from './crypto.js';

const GITHUB_API_BASE = 'https://api.github.com';
const REPO_PATTERN = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/;
const BRANCH_PATTERN = /^[a-zA-Z0-9._/-]+$/;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export class GitHubApiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.name = 'GitHubApiError';
    this.status = status;
  }
}

export function utf8ToBase64(text) {
  return bytesToBase64(textEncoder.encode(text));
}

export function base64ToUtf8(base64) {
  return textDecoder.decode(base64ToBytes(base64));
}

function getRepoConfig(env) {
  const token = env?.GITHUB_TOKEN;
  const repo = env?.GITHUB_REPO;
  const branch = env?.GITHUB_BRANCH || 'main';

  if (!token || !repo) {
    throw new GitHubApiError('Configuración de GitHub incompleta en el servidor.', 500);
  }
  if (!REPO_PATTERN.test(repo)) {
    throw new GitHubApiError('El formato de GITHUB_REPO no es válido.', 500);
  }
  if (!BRANCH_PATTERN.test(branch) || branch.includes('..')) {
    throw new GitHubApiError('El nombre de la rama GITHUB_BRANCH no es válido.', 500);
  }

  return { token, repo, branch };
}

function encodeRepoPath(filePath) {
  if (typeof filePath !== 'string' || !filePath || filePath.startsWith('/') || filePath.includes('..')) {
    throw new GitHubApiError('Ruta de archivo no permitida.', 400);
  }
  return filePath.split('/').map(encodeURIComponent).join('/');
}

function buildGitHubHeaders(token, hasBody = false) {
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'FiliusCore-CMS/1.0'
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json; charset=utf-8';
  }
  return headers;
}

/**
 * Obtiene un archivo del repositorio de GitHub y decodifica su contenido UTF-8.
 */
export async function getFile(filePath, env, { fetchImpl = fetch } = {}) {
  const { token, repo, branch } = getRepoConfig(env);
  const encodedPath = encodeRepoPath(filePath);
  const url = `${GITHUB_API_BASE}/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;

  const response = await fetchImpl(url, {
    method: 'GET',
    headers: buildGitHubHeaders(token, false)
  });

  if (response.status === 404) {
    throw new GitHubApiError('El archivo solicitado no existe en el repositorio.', 404);
  }
  if (!response.ok) {
    throw new GitHubApiError('No se pudo leer el contenido desde GitHub.', 502);
  }

  const payload = await response.json();
  if (!payload || typeof payload.content !== 'string' || typeof payload.sha !== 'string') {
    throw new GitHubApiError('Respuesta inesperada de la API de GitHub.', 502);
  }

  try {
    const text = base64ToUtf8(payload.content);
    return { path: payload.path || filePath, sha: payload.sha, text };
  } catch {
    throw new GitHubApiError('No se pudo decodificar el archivo obtenido desde GitHub.', 502);
  }
}

/**
 * Crea o actualiza un archivo en GitHub verificando control de concurrencia (baseSha).
 */
export async function putFile(
  filePath,
  content,
  { message, sha = undefined, isBinary = false } = {},
  env,
  { fetchImpl = fetch } = {}
) {
  const { token, repo, branch } = getRepoConfig(env);
  const encodedPath = encodeRepoPath(filePath);
  const url = `${GITHUB_API_BASE}/repos/${repo}/contents/${encodedPath}`;

  let encodedContent;
  if (isBinary) {
    if (!(content instanceof Uint8Array)) {
      throw new GitHubApiError('El contenido binario debe ser Uint8Array.', 400);
    }
    encodedContent = bytesToBase64(content);
  } else {
    encodedContent = utf8ToBase64(String(content));
  }

  const body = {
    message: message || `Actualiza ${filePath} desde FiliusCore CMS`,
    content: encodedContent,
    branch
  };
  if (sha) {
    body.sha = sha;
  }

  const response = await fetchImpl(url, {
    method: 'PUT',
    headers: buildGitHubHeaders(token, true),
    body: JSON.stringify(body)
  });

  if (response.status === 409 || response.status === 422) {
    const errText = await response.text().catch(() => '');
    const isConflict = response.status === 409 || /sha|does not match|wasn't supplied/i.test(errText);
    if (isConflict) {
      throw new GitHubApiError(
        'El contenido fue modificado desde otra fuente (como Google Sheets). Recarga antes de publicar.',
        409
      );
    }
    throw new GitHubApiError('GitHub rechazó los datos enviados.', 422);
  }

  if (!response.ok) {
    throw new GitHubApiError('No se pudo guardar el archivo en GitHub.', 502);
  }

  const result = await response.json();
  return {
    path: result?.content?.path || filePath,
    sha: result?.content?.sha || null,
    commitSha: result?.commit?.sha || null
  };
}
