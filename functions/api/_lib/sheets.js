const BRIDGE_TIMEOUT_MS = 8000;

/**
 * Envía el contenido publicado al Web App de Google Apps Script de forma no bloqueante.
 * Apps Script doPost(e) no lee cabeceras HTTP, por lo que `secret` viaja en el JSON HTTPS.
 */
export async function syncContentToSheets(content, schema, env = {}, { fetchImpl = fetch } = {}) {
  const bridgeUrl = env?.SHEETS_BRIDGE_URL;
  const bridgeSecret = env?.BRIDGE_SECRET;

  if (!bridgeUrl || !bridgeSecret) {
    return {
      ok: false,
      skipped: true,
      warning: 'Sincronización con Google Sheets omitida (puente no configurado).'
    };
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(bridgeUrl);
  } catch {
    return {
      ok: false,
      skipped: true,
      warning: 'La URL del puente de Google Sheets no es válida.'
    };
  }

  if (parsedUrl.protocol !== 'https:') {
    return {
      ok: false,
      skipped: true,
      warning: 'SHEETS_BRIDGE_URL debe usar HTTPS.'
    };
  }

  try {
    const response = await fetchImpl(parsedUrl.toString(), {
      method: 'POST',
      redirect: 'follow',
      signal: AbortSignal.timeout(BRIDGE_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({
        secret: bridgeSecret,
        action: 'syncFromAdmin',
        schema,
        content
      })
    });

    const rawText = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(rawText);
    } catch {
      payload = null;
    }

    if (!response.ok || !payload?.ok) {
      return {
        ok: false,
        skipped: false,
        warning: payload?.error || 'Publicado en la web, pero Google Sheets no confirmó la actualización.'
      };
    }

    return { ok: true, skipped: false, warning: null };
  } catch {
    return {
      ok: false,
      skipped: false,
      warning: 'Publicado en la web, pero Google Sheets tardó demasiado en responder.'
    };
  }
}
