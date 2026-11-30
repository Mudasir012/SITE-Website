import { config } from '../config.js';
import { logger } from '../logger.js';

const ALLOWED_PREFIXES = ['/auth/v1', '/rest/v1'];

const REQUEST_HEADERS_TO_DROP = new Set([
  'host',
  'connection',
  'content-length',
  'accept-encoding',
  'transfer-encoding',
  'upgrade',
]);

const RESPONSE_HEADERS_TO_DROP = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'keep-alive',
]);

const MAX_BODY_BYTES = 1_000_000;

// Vercel's `/api/:path*` rewrite adds transport metadata to the function query:
// `route` (from our destination) and `path` (from the `:path*` capture). Neither
// may reach Supabase — PostgREST treats unknown keys as column filters and fails
// with PGRST100. Remove them at the last hop so they cannot leak.
const PROXY_TRANSPORT_PARAMS = new Set(['route', 'route[]', 'path', 'path[]']);

export function stripProxyParams(rawUrl) {
  const [pathname, query = ''] = String(rawUrl || '/').split('?');
  if (!query) return pathname;

  const kept = query
    .split('&')
    .filter(Boolean)
    .filter((pair) => !PROXY_TRANSPORT_PARAMS.has(pair.split('=')[0]));

  return kept.length ? `${pathname}?${kept.join('&')}` : pathname;
}

/**
 * Same-origin Supabase gateway.
 *
 * The deployment's Content-Security-Policy restricts `connect-src` to 'self', so
 * the browser cannot call the Supabase host directly. Nginx forwards
 * /cite/api/* here with that prefix removed, so this handler exposes the Supabase
 * Auth and REST APIs under /supabase/*. Requests and responses pass through
 * unchanged; the anonymous key and the caller's own access token stay in the
 * browser's headers, and Supabase RLS remains the access boundary.
 */
export async function supabaseProxy(req, res) {
  if (!config.supabaseUrl) {
    return res.status(503).json({ error: 'Supabase is not configured.' });
  }

  const path = stripProxyParams(req.url || '/');
  if (!ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix))) {
    return res.status(404).json({ error: 'Not found.' });
  }

  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      return res.status(413).json({ error: 'Request body is too large.' });
    }
    chunks.push(chunk);
  }

  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (!REQUEST_HEADERS_TO_DROP.has(key)) headers[key] = value;
  }

  const target = `${config.supabaseUrl.replace(/\/+$/, '')}${path}`;

  let upstream;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    logger.warn('Supabase gateway request failed', { path, error: error?.message });
    return res.status(502).json({ error: 'The database service is temporarily unavailable.' });
  }

  res.status(upstream.status);

  for (const [key, value] of upstream.headers) {
    if (!RESPONSE_HEADERS_TO_DROP.has(key) && key !== 'set-cookie') {
      res.setHeader(key, value);
    }
  }

  // Cloudflare (in front of Supabase) sets __cf_bm scoped to *.supabase.co.
  // Forwarding it to our own domain makes the browser reject the cookie and log
  // a console warning, so drop those bot-management cookies. Supabase Auth in
  // this app stores its session in localStorage, not cookies.
  const cookies = (upstream.headers.getSetCookie?.() || []).filter(
    (cookie) => !/^(__cf_bm|_cfuvid|cf_clearance)=/i.test(String(cookie).trim())
  );
  if (cookies.length) res.setHeader('Set-Cookie', cookies);

  res.send(Buffer.from(await upstream.arrayBuffer()));
}
