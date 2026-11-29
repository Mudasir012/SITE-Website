import { createClient } from '@supabase/supabase-js';
import { WebSocket } from 'ws';
import { config, isSupabaseAdminConfigured } from '../config.js';

// supabase-js requires a global WebSocket constructor at client creation time.
// Node.js only ships one natively from v22, and the deployment host runs v20.
// The backend never opens a realtime channel, but the client refuses to be
// constructed without the constructor, so install it before createClient runs.
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

export const supabaseAdmin = isSupabaseAdminConfigured
  ? createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    })
  : null;

export function requireSupabaseAdmin() {
  if (!supabaseAdmin) {
    throw new Error(
      'The backend Supabase admin client is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  return supabaseAdmin;
}
