import { logger } from '../logger.js';
import { supabaseAdmin } from '../services/supabaseAdmin.js';

function unauthorized(res, message = 'Authentication required.') {
  return res.status(401).json({ error: message });
}

export function createRequireAmbassador({ adminClient = supabaseAdmin } = {}) {
  return async function requireAmbassador(req, res, next) {
    if (!adminClient) {
      return res.status(503).json({ error: 'The backend Supabase admin client is not configured.' });
    }

    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';

    if (!token) return unauthorized(res);

    try {
      const {
        data: { user },
        error,
      } = await adminClient.auth.getUser(token);

      if (error || !user) return unauthorized(res, 'Your session is invalid or has expired.');

      const { data: ambassador, error: ambError } = await adminClient
        .from('ambassadors')
        .select('id, user_id, full_name, email, university, referral_code, status, deleted_at')
        .eq('user_id', user.id)
        .is('deleted_at', null)
        .maybeSingle();

      if (ambError) {
        logger.error('Ambassador profile lookup failed', { error: ambError.message });
        return res.status(500).json({ error: 'Could not verify your ambassador account.' });
      }

      if (!ambassador || ambassador.status !== 'approved') {
        return res.status(403).json({ error: 'An approved ambassador account is required.' });
      }

      req.ambassador = ambassador;
      return next();
    } catch (error) {
      logger.error('Ambassador authentication failed', { error: error?.message });
      return res.status(500).json({ error: 'Could not verify your ambassador session.' });
    }
  };
}

export const requireAmbassador = createRequireAmbassador();
