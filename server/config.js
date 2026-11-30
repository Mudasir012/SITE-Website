import 'dotenv/config';
import path from 'node:path';
import { logger } from './logger.js';
import { citeEvent } from '../shared/citeEvent.js';

const asBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
};

const GUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENCRYPTION_KEY_BYTES = 32;

export const DEFAULT_GRAPH_SCOPE = 'https://graph.microsoft.com/Mail.Send offline_access';

function resolveAppUrl() {
  const explicit = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (explicit) return explicit;

  // Vercel exposes the shortest production custom domain. Derive the public
  // origin from it so invite/reset redirects keep working when APP_URL is not
  // set explicitly. Local development falls back to the Vite dev server.
  const productionDomain = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (productionDomain) return `https://${productionDomain.replace(/^https?:\/\//, '')}`;

  const deploymentDomain = String(process.env.VERCEL_URL || '').trim();
  if (deploymentDomain) return `https://${deploymentDomain.replace(/^https?:\/\//, '')}`;

  return 'http://localhost:5173';
}

const appUrl = resolveAppUrl();

// Public address used in outbound email. Deliberately separate from APP_URL:
// preview/staging deployments must still link participants to the official
// site, not to their own host.
function resolvePublicSiteUrl() {
  const explicit = String(process.env.PUBLIC_SITE_URL || '').trim().replace(/\/+$/, '');
  return explicit || citeEvent.officialUrl.replace(/\/+$/, '');
}

const publicSiteUrl = resolvePublicSiteUrl();
const emailProvider = (process.env.EMAIL_PROVIDER || 'mock').toLowerCase();

/**
 * Deployment platforms such as Vercel store environment values literally and do
 * not strip surrounding quotes the way dotenv does. A scope pasted as
 * "https://graph.microsoft.com/Mail.Send offline_access" therefore arrives with
 * quote characters and Microsoft rejects it with AADSTS70011 invalid_scope.
 * Strip wrapping quotes so both forms work.
 */
export function normalizeGraphScope(value) {
  let scope = String(value || '').trim();
  if (
    scope.length >= 2 &&
    ((scope.startsWith('"') && scope.endsWith('"')) ||
      (scope.startsWith("'") && scope.endsWith("'")))
  ) {
    scope = scope.slice(1, -1).trim();
  }
  return scope;
}

export const config = {
  nodeEnv: process.env.NODE_ENV || 'development',
  isProduction: (process.env.NODE_ENV || 'development') === 'production',
  port: Number(process.env.PORT || 3001),
  host: (process.env.HOST || '127.0.0.1').trim(),
  appUrl,
  publicSiteUrl,

  supabaseUrl: process.env.SUPABASE_URL || '',
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',

  // Microsoft Graph delegated integration. These values are server-only. The
  // refresh token lives in Supabase, never in a local file or the frontend.
  msGraphTenantId: (process.env.MS_GRAPH_TENANT_ID || '').trim(),
  msGraphClientId: (process.env.MS_GRAPH_CLIENT_ID || '').trim(),
  msGraphSenderEmail: (process.env.MS_GRAPH_SENDER_EMAIL || 'cite@cuiatd.edu.pk').trim(),
  financeAdminEmail: (
    process.env.FINANCE_ADMIN_EMAIL ||
    process.env.MS_GRAPH_SENDER_EMAIL ||
    'cite@cuiatd.edu.pk'
  ).trim(),
  msGraphScope: normalizeGraphScope(process.env.MS_GRAPH_SCOPE || DEFAULT_GRAPH_SCOPE),
  msGraphTokenEncryptionKey: (process.env.MS_GRAPH_TOKEN_ENCRYPTION_KEY || '').trim(),

  emailProvider: ['mock', 'graph'].includes(emailProvider) ? emailProvider : 'mock',
  allowMockInProduction: asBool(process.env.ALLOW_MOCK_EMAIL_IN_PRODUCTION, false),

  mockOutboxDir: path.resolve(process.cwd(), process.env.MOCK_EMAIL_OUTBOX_DIR || 'server/.mail-outbox'),
};

export const isSupabaseAdminConfigured = Boolean(
  config.supabaseUrl && config.supabaseServiceRoleKey
);

export const isGraphConfigured = Boolean(
  config.msGraphTenantId &&
    config.msGraphClientId &&
    config.msGraphSenderEmail &&
    config.msGraphScope &&
    config.msGraphTokenEncryptionKey &&
    isSupabaseAdminConfigured
);

/**
 * Validate delegated Graph configuration without reading or returning secrets.
 * The refresh token is stored encrypted in Supabase; the bootstrap secret and
 * encryption key are handled by the token store at runtime.
 */
export function getGraphConfigError(source = config) {
  if (!source.msGraphTenantId) return 'MS_GRAPH_TENANT_ID is missing.';
  if (!source.msGraphClientId) return 'MS_GRAPH_CLIENT_ID is missing.';
  if (!GUID_PATTERN.test(source.msGraphTenantId)) return 'MS_GRAPH_TENANT_ID is not a valid GUID.';
  if (!GUID_PATTERN.test(source.msGraphClientId)) return 'MS_GRAPH_CLIENT_ID is not a valid GUID.';
  if (!source.msGraphSenderEmail) return 'MS_GRAPH_SENDER_EMAIL is missing.';
  if (!source.msGraphScope) return 'MS_GRAPH_SCOPE is missing.';
  if (!source.supabaseUrl) return 'SUPABASE_URL is missing.';
  if (!source.supabaseServiceRoleKey) return 'SUPABASE_SERVICE_ROLE_KEY is missing.';
  if (!source.msGraphTokenEncryptionKey) return 'MS_GRAPH_TOKEN_ENCRYPTION_KEY is missing.';

  try {
    if (Buffer.from(source.msGraphTokenEncryptionKey, 'base64').length !== ENCRYPTION_KEY_BYTES) {
      return 'MS_GRAPH_TOKEN_ENCRYPTION_KEY must decode to 32 bytes.';
    }
  } catch {
    return 'MS_GRAPH_TOKEN_ENCRYPTION_KEY must be valid base64.';
  }

  return null;
}

export function assertBackendConfiguration() {
  if (!isSupabaseAdminConfigured) {
    logger.warn(
      'SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is missing. Ambassador invitations and the Microsoft Graph token store will return 503 until it is configured.'
    );
  }

  if (config.emailProvider === 'graph') {
    const graphError = getGraphConfigError();
    if (graphError) {
      throw new Error(`EMAIL_PROVIDER=graph is not configured correctly: ${graphError}`);
    }
  }

  if (config.emailProvider === 'mock' && config.isProduction && !config.allowMockInProduction) {
    logger.warn(
      'EMAIL_PROVIDER=mock is active in production. The mock provider refuses to send or expose links; set EMAIL_PROVIDER=graph for real delivery.'
    );
  }
}
