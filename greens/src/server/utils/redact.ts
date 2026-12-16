const SECRET_ENV_VARS = [
  'GEMINI_API_KEY',
  'MY_GEMINI_API_KEY',
  'MARKET_DATA_API_KEY',
  'FINNHUB_API_KEY',
  'FMP_API_KEY',
  'TWELVE_DATA_API_KEY',
  'NEWS_API_KEY',
  'FX_API_KEY',
  'SESSION_SECRET',
  'ADMIN_PASSCODE',
  'BOOTSTRAP_SETUP_TOKEN',
  'DATABASE_URL',
  'TEST_DATABASE_URL',
] as const;

export function redactSensitiveText(raw: string, extraSecrets: string[] = []): string {
  let out = raw;

  // Masque les assignations de type .env (liste explicite + motif générique défensif *_API_KEY/_SECRET/_TOKEN/_PASSWORD)
  out = out.replace(
    /(\b(?:GEMINI_API_KEY|MY_GEMINI_API_KEY|MARKET_DATA_API_KEY|FINNHUB_API_KEY|FMP_API_KEY|TWELVE_DATA_API_KEY|NEWS_API_KEY|FX_API_KEY|SESSION_SECRET|ADMIN_PASSCODE|BOOTSTRAP_SETUP_TOKEN|DATABASE_URL|TEST_DATABASE_URL)\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s\r\n]+)/g,
    '$1[REDACTED]'
  );
  out = out.replace(
    /(\b[A-Z][A-Z0-9_]*_(?:API_KEY|SECRET|TOKEN|PASSWORD|PASSCODE)\s*=\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s\r\n]+)/g,
    '$1[REDACTED]'
  );
  // Masque les paramètres de requête contenant des clés ou jetons
  out = out.replace(/([?&](?:apikey|api_key|key|token|access_token|secret|password|passwd)=)[^&\s]+/gi, '$1[REDACTED]');
  // Masque les jetons dans les chemins ExchangeRate-API (/v6/<KEY>/...)
  out = out.replace(/(\/v\d+\/)([a-zA-Z0-9_-]{10,})(\/)/g, '$1[REDACTED]$3');
  // Masque les chaînes de connexion PostgreSQL avec identifiants
  out = out.replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+(@)/gi, '$1[REDACTED]$2');
  // Masque les en-têtes Bearer et x-api-key
  out = out.replace(/(Bearer\s+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]');
  out = out.replace(/(x-api-key['":\s=]+)[A-Za-z0-9\-._~+/]+=*/gi, '$1[REDACTED]');
  // Masque de façon défensive les préfixes courants de clés API tierces et Google
  out = out.replace(/\bsk-ant-[A-Za-z0-9_-]{10,}\b/g, '[REDACTED]');
  out = out.replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bAIza[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');
  out = out.replace(/\bAQ\.[0-9A-Za-z_-]{20,}\b/g, '[REDACTED]');

  const literals = new Set<string>();
  for (const name of SECRET_ENV_VARS) {
    const val = process.env[name]?.trim();
    if (val && val.length >= 6 && val !== 'MY_GEMINI_API_KEY') {
      literals.add(val);
    }
  }
  for (const secret of extraSecrets) {
    if (secret && secret.length >= 4) literals.add(secret);
  }

  for (const secret of literals) {
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]');
    }
  }

  return out;
}

export function sanitizeExternalError(err: unknown, fallbackMessage: string, extraSecrets: string[] = []): Error {
  const rawMessage = err instanceof Error ? err.message : fallbackMessage;
  const sanitized = redactSensitiveText(rawMessage, extraSecrets);
  const out = new Error(sanitized || fallbackMessage);
  if (err && typeof err === 'object' && 'code' in err) {
    (out as Error & { code?: string }).code = String((err as { code?: unknown }).code);
  }
  return out;
}
