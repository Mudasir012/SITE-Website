import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAdmin } from '../middleware/requireAdmin.js';
import { createRequireAmbassador } from '../middleware/requireAmbassador.js';
import { financeService } from '../services/finance.js';
import { supabaseAdmin } from '../services/supabaseAdmin.js';

function handleRouteError(res, error, fallback) {
  const status = Number(error?.status) || 500;
  return res.status(status).json({ error: error?.message || fallback });
}

export function createFinanceRouter({
  finance = financeService,
  adminClient = supabaseAdmin,
  requireAdminMiddleware = requireAdmin,
  requireAmbassadorMiddleware = createRequireAmbassador({ adminClient }),
} = {}) {
  const router = express.Router();
  const jsonStandard = express.json({ limit: '1mb' });
  const jsonReceiptUpload = express.json({ limit: '4600kb' });

  const mutationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many finance requests. Please wait a moment and try again.' },
  });

  // ── Ambassador routes ──────────────────────────────────────────────────────

  router.get('/ambassador/teams', requireAmbassadorMiddleware, async (req, res) => {
    try {
      const result = await finance.getAmbassadorTeams(req.ambassador.id);
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load team finance details.');
    }
  });

  router.get('/ambassador/delegation', requireAmbassadorMiddleware, async (req, res) => {
    try {
      const result = await finance.getAmbassadorDelegation(req.ambassador.id);
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load delegation finance details.');
    }
  });

  router.post(
    '/ambassador/delegation/submit',
    mutationLimiter,
    jsonStandard,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.submitDelegationForFinance(req.ambassador.id);
        return res.status(201).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not submit campus delegation for finance review.');
      }
    }
  );

  router.post(
    '/ambassador/teams/:teamId/members',
    mutationLimiter,
    jsonStandard,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.addTeamMember({
          ambassadorId: req.ambassador.id,
          teamId: req.params.teamId,
          member: req.body,
        });
        return res.status(201).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not add team member.');
      }
    }
  );

  router.patch(
    '/ambassador/teams/:teamId/members/:memberId',
    mutationLimiter,
    jsonStandard,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.updateTeamMember({
          ambassadorId: req.ambassador.id,
          teamId: req.params.teamId,
          memberId: req.params.memberId,
          member: req.body,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not update team member.');
      }
    }
  );

  router.delete(
    '/ambassador/teams/:teamId/members/:memberId',
    mutationLimiter,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.removeTeamMember({
          ambassadorId: req.ambassador.id,
          teamId: req.params.teamId,
          memberId: req.params.memberId,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not remove team member.');
      }
    }
  );

  router.post(
    '/ambassador/teams/:teamId/members/:memberId/review',
    mutationLimiter,
    jsonStandard,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.reviewTeamMember({
          ambassadorId: req.ambassador.id,
          teamId: req.params.teamId,
          memberId: req.params.memberId,
          decision: req.body?.decision,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not review team member.');
      }
    }
  );

  router.post(
    '/ambassador/teams/:teamId/submit',
    mutationLimiter,
    jsonStandard,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.submitTeamForFinance({
          ambassadorId: req.ambassador.id,
          teamId: req.params.teamId,
        });
        return res.status(201).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not submit team for finance review.');
      }
    }
  );

  router.post(
    '/ambassador/invoices/:invoiceId/payments',
    mutationLimiter,
    jsonReceiptUpload,
    requireAmbassadorMiddleware,
    async (req, res) => {
      try {
        const result = await finance.submitInvoicePayment({
          ambassadorId: req.ambassador.id,
          invoiceId: req.params.invoiceId,
          paymentMethod: req.body?.paymentMethod,
          transactionReference: req.body?.transactionReference,
          paidOn: req.body?.paidOn,
          payerName: req.body?.payerName,
          notes: req.body?.notes,
          fileName: req.body?.fileName,
          mimeType: req.body?.mimeType,
          fileBase64: req.body?.fileBase64,
        });
        return res.status(201).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not submit payment receipt.');
      }
    }
  );

  // ── Admin routes ───────────────────────────────────────────────────────────

  router.get('/admin/overview', requireAdminMiddleware, async (req, res) => {
    try {
      const result = await finance.getAdminOverview();
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load finance overview.');
    }
  });

  router.get('/admin/revisions/:revisionId', requireAdminMiddleware, async (req, res) => {
    try {
      const result = await finance.getAdminRevisionDetail(req.params.revisionId);
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load revision details.');
    }
  });

  router.get('/admin/delegations/overview', requireAdminMiddleware, async (req, res) => {
    try {
      const result = await finance.getAdminDelegationOverview();
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load delegation finance overview.');
    }
  });

  router.get('/admin/delegations/revisions/:revisionId', requireAdminMiddleware, async (req, res) => {
    try {
      const result = await finance.getAdminDelegationRevisionDetail(req.params.revisionId);
      return res.status(200).json(result);
    } catch (error) {
      return handleRouteError(res, error, 'Could not load delegation revision details.');
    }
  });

  router.patch(
    '/admin/settings/team-management',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        if (typeof req.body?.open !== 'boolean') {
          return res.status(400).json({ error: 'Boolean "open" flag is required.' });
        }
        const result = await finance.setTeamManagementOpen({
          admin: req.admin,
          open: req.body.open,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not update team management setting.');
      }
    }
  );

  router.put(
    '/admin/settings/payment-accounts',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await finance.setPaymentAccounts({
          admin: req.admin,
          accounts: req.body?.accounts,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not update payment account details.');
      }
    }
  );

  router.post(
    '/admin/revisions/:revisionId/acknowledge',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await finance.acknowledgeRevision({
          admin: req.admin,
          revisionId: req.params.revisionId,
          notes: req.body?.notes,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not acknowledge team revision.');
      }
    }
  );

  router.post(
    '/admin/delegations/revisions/:revisionId/acknowledge',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await finance.acknowledgeDelegationRevision({
          admin: req.admin,
          revisionId: req.params.revisionId,
          notes: req.body?.notes,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not acknowledge delegation revision.');
      }
    }
  );

  router.post(
    '/admin/payments/:paymentId/review',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await finance.reviewPayment({
          admin: req.admin,
          paymentId: req.params.paymentId,
          decision: req.body?.decision,
          rejectionReason: req.body?.rejectionReason,
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not review payment.');
      }
    }
  );

  router.post(
    '/admin/notifications/:relatedType/:relatedId/retry',
    mutationLimiter,
    jsonStandard,
    requireAdminMiddleware,
    async (req, res) => {
      try {
        const result = await finance.retryNotification({
          admin: req.admin,
          relatedType: req.params.relatedType,
          relatedId: req.params.relatedId,
          force: Boolean(req.body?.force),
        });
        return res.status(200).json(result);
      } catch (error) {
        return handleRouteError(res, error, 'Could not retry finance notification.');
      }
    }
  );

  // ── Authenticated private receipt streaming (admin OR owning ambassador) ───

  router.get('/payments/:paymentId/receipt', async (req, res) => {
    if (!adminClient) {
      return res.status(503).json({ error: 'The backend Supabase admin client is not configured.' });
    }

    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return res.status(401).json({ error: 'Authentication required.' });

    let actor;
    try {
      const {
        data: { user },
        error: userError,
      } = await adminClient.auth.getUser(token);

      if (userError || !user) {
        return res.status(401).json({ error: 'Your session is invalid or has expired.' });
      }

      const { data: adminProfile } = await adminClient
        .from('admin_profiles')
        .select('id, email')
        .eq('id', user.id)
        .maybeSingle();

      if (adminProfile) {
        actor = { type: 'admin', adminId: adminProfile.id };
      } else {
        const { data: amb } = await adminClient
          .from('ambassadors')
          .select('id, status')
          .eq('user_id', user.id)
          .is('deleted_at', null)
          .maybeSingle();

        if (amb?.status === 'approved') {
          actor = { type: 'ambassador', ambassadorId: amb.id };
        }
      }
    } catch (error) {
      return handleRouteError(res, error, 'Could not verify session.');
    }

    if (!actor) {
      return res.status(403).json({ error: 'You are not authorized to access this receipt.' });
    }

    try {
      const { buffer, mimeType, filename } = await finance.downloadReceipt({
        paymentId: req.params.paymentId,
        actor,
      });

      const safeFilename = String(filename || 'receipt').replace(/["\r\n]/g, '_');
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${safeFilename}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      return res.status(200).send(buffer);
    } catch (error) {
      return handleRouteError(res, error, 'Could not download receipt.');
    }
  });

  return router;
}

export const financeRouter = createFinanceRouter();
export default financeRouter;
