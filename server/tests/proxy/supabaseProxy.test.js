import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';

import app from '../../index.js';
import { stripProxyParams } from '../../routes/supabaseProxy.js';
import { resolveRequestUrl } from '../../../api/index.js';

test('stripProxyParams removes the Vercel route parameter', () => {
  assert.equal(
    stripProxyParams('/rest/v1/event_tracks?select=slug&limit=1&route=supabase/rest/v1/event_tracks'),
    '/rest/v1/event_tracks?select=slug&limit=1'
  );

  assert.equal(
    stripProxyParams('/rest/v1/rpc/get_ambassador_account?route=supabase/rest/v1/rpc/get_ambassador_account'),
    '/rest/v1/rpc/get_ambassador_account'
  );

  assert.equal(
    stripProxyParams('/rest/v1/event_tracks?route=supabase/rest/v1/event_tracks&select=slug'),
    '/rest/v1/event_tracks?select=slug'
  );

  assert.equal(stripProxyParams('/rest/v1/event_tracks'), '/rest/v1/event_tracks');

  // Vercel also exposes the capture as `path`, URL-encoded.
  assert.equal(
    stripProxyParams('/rest/v1/event_tracks?select=slug&path=supabase%2Frest%2Fv1%2Fevent_tracks'),
    '/rest/v1/event_tracks?select=slug'
  );
});

test('resolveRequestUrl restores the stripped path and drops route', () => {
  assert.equal(
    resolveRequestUrl({
      url: '/api/index.js?route=supabase/rest/v1/event_tracks&select=slug&limit=1',
      query: { route: 'supabase/rest/v1/event_tracks', select: 'slug', limit: '1' },
    }),
    '/supabase/rest/v1/event_tracks?select=slug&limit=1'
  );

  assert.equal(
    resolveRequestUrl({
      url: '/api/supabase/rest/v1/event_tracks?select=slug',
      query: { route: 'supabase/rest/v1/event_tracks', select: 'slug' },
    }),
    '/supabase/rest/v1/event_tracks?select=slug'
  );

  assert.equal(
    resolveRequestUrl({
      url: '/api/index.js',
      query: { route: 'supabase/rest/v1/rpc/get_ambassador_account' },
    }),
    '/supabase/rest/v1/rpc/get_ambassador_account'
  );

  // Vercel can pass the capture as `path` instead of `route`.
  assert.equal(
    resolveRequestUrl({
      url: '/api/index.js?path=supabase%2Frest%2Fv1%2Fadmin_profiles&select=id&limit=1',
      query: { path: 'supabase/rest/v1/admin_profiles', select: 'id', limit: '1' },
    }),
    '/supabase/rest/v1/admin_profiles?select=id&limit=1'
  );
});

test('resolveRequestUrl keeps query params exposed only on req.query', () => {
  assert.equal(
    resolveRequestUrl({
      url: '/api/index.js',
      query: { route: 'supabase/rest/v1/event_tracks', select: 'slug', limit: '1' },
    }),
    '/supabase/rest/v1/event_tracks?select=slug&limit=1'
  );
});

test('resolveRequestUrl strips /api when no rewrite param is present', () => {
  assert.equal(
    resolveRequestUrl({ url: '/api/supabase/rest/v1/event_tracks?select=slug', query: {} }),
    '/supabase/rest/v1/event_tracks?select=slug'
  );
});

test('the gateway never forwards the Vercel route parameter to Supabase', async () => {
  const captured = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url) => {
    captured.push(String(url));
    return new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));

  try {
    const { port } = server.address();
    await new Promise((resolve, reject) => {
      http
        .get(
          {
            port,
            path: '/supabase/rest/v1/event_tracks?select=slug&limit=1&route=supabase/rest/v1/event_tracks&path=supabase%2Frest%2Fv1%2Fevent_tracks',
            headers: { apikey: 'test', authorization: 'Bearer test' },
          },
          (res) => {
            res.resume();
            res.on('end', resolve);
          }
        )
        .on('error', reject);
    });

    assert.equal(captured.length, 1);
    assert.doesNotMatch(captured[0], /[?&](route|path)=/);
    assert.match(captured[0], /\/rest\/v1\/event_tracks\?select=slug&limit=1$/);
  } finally {
    server.close();
    globalThis.fetch = originalFetch;
  }
});
