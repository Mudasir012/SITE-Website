import app from '../server/index.js';

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

/**
 * Vercel rewrites `/api/:path*` to this single function and passes the matched
 * path as `route`. The Express routers are mounted at the root (Nginx strips
 * `/cite/api/` before proxying), so restore that stripped path here.
 *
 * `route` is transport metadata for this entry point only. It is always removed
 * from the outgoing URL — if it reaches the Supabase gateway, PostgREST parses
 * it as a column filter and fails with PGRST100.
 */
export function resolveRequestUrl(req) {
  const url = new URL(req.url || '/', 'http://localhost');

  // Vercel may expose the captured path as `route` (our destination query) or
  // `path` (the `:path*` capture), depending on the deployment. Accept either,
  // then remove both so they never reach the Express routers.
  let route =
    url.searchParams.get('route') ||
    url.searchParams.get('path') ||
    '';
  const fromQuery = req.query?.route || req.query?.path;
  if (!route && Array.isArray(fromQuery)) route = fromQuery.join('/');
  else if (!route && typeof fromQuery === 'string') route = fromQuery;

  // Some runtimes expose the original query only on req.query, not req.url.
  if (req.query && typeof req.query === 'object') {
    for (const [key, value] of Object.entries(req.query)) {
      if (key === 'route' || key === 'path' || url.searchParams.has(key)) continue;
      if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, String(item)));
      else if (value !== undefined && value !== null) url.searchParams.append(key, String(value));
    }
  }

  url.searchParams.delete('route');
  url.searchParams.delete('path');

  const originalPath = url.pathname;
  let targetPath = route ? `/${route.replace(/^\/+/, '')}` : originalPath;

  // Defensive: a request that reaches the function without the rewrite should
  // still resolve, since the routers live below the /api prefix.
  if (!route && targetPath.startsWith('/api/')) {
    targetPath = targetPath.slice('/api'.length);
  }

  return `${targetPath}${url.search}`;
}

export default function handler(req, res) {
  req.url = resolveRequestUrl(req);
  return app(req, res);
}
