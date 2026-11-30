import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createRequireAmbassador } from '../../middleware/requireAmbassador.js';
import { createFinanceRouter } from '../../routes/finance.js';
import { createFinanceService } from '../../services/finance.js';
import { createFinanceEmailService } from '../../services/financeEmails.js';

const AMB_1 = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'aaaa1111-1111-4111-8111-111111111111',
  full_name: 'Ambassador One',
  email: 'amb1@uni.edu.pk',
  university: 'Campus Alpha',
  referral_code: 'CITE-ALPHA',
  status: 'approved',
  deleted_at: null,
};

const AMB_2 = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: 'aaaa2222-2222-4222-8222-222222222222',
  full_name: 'Ambassador Two',
  email: 'amb2@uni.edu.pk',
  university: 'Campus Beta',
  referral_code: 'CITE-BETA',
  status: 'approved',
  deleted_at: null,
};

const ADMIN_USER = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'admin@cuiatd.edu.pk',
  role: 'admin',
};

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

/**
 * In-memory simulation of the Supabase delegation schema & PostgreSQL RPCs
 * in supabase/finance-delegation.sql for verifying all 12 delegation test scenarios.
 */
function createDelegationDouble() {
  const state = {
    teamManagementOpen: true,
    paymentAccounts: [],
    ambassadors: [AMB_1, AMB_2],
    tracks: new Map([
      ['ai-ml', { slug: 'ai-ml', title: 'AI & ML', kind: 'competition', is_billable: true, fee_amount_pkr: 1500, fee_resolution_status: 'resolved' }],
      ['web-dev', { slug: 'web-dev', title: 'Web Dev', kind: 'competition', is_billable: true, fee_amount_pkr: 1000, fee_resolution_status: 'resolved' }],
      ['cyber', { slug: 'cyber', title: 'Cyber Security', kind: 'competition', is_billable: true, fee_amount_pkr: 2000, fee_resolution_status: 'resolved' }],
      ['stall-food', { slug: 'stall-food', title: 'Food Stall', kind: 'stall', is_billable: false, fee_amount_pkr: null, fee_resolution_status: 'resolved' }],
      ['tbd-track', { slug: 'tbd-track', title: 'TBD Track', kind: 'competition', is_billable: true, fee_amount_pkr: null, fee_resolution_status: 'unresolved' }],
    ]),
    teams: [
      { id: 't-a', reference: 'T-101', referral_code: 'CITE-ALPHA', deleted_at: null, event_slug: 'ai-ml' },
      { id: 't-b', reference: 'T-102', referral_code: 'CITE-ALPHA', deleted_at: null, event_slug: 'web-dev' },
      { id: 't-c', reference: 'T-103', referral_code: 'CITE-ALPHA', deleted_at: null, event_slug: 'cyber' },
      { id: 't-deleted', reference: 'T-999', referral_code: 'CITE-ALPHA', deleted_at: '2026-01-01T00:00:00Z', event_slug: 'ai-ml' },
      { id: 't-beta', reference: 'T-201', referral_code: 'CITE-BETA', deleted_at: null, event_slug: 'ai-ml' },
    ],
    registrations: [],
    delegationAccounts: new Map(),
    delegationRevisions: [],
    invoices: [
      // Historical paid team invoice + payment for AMB_1 (PKR 4,500)
      {
        id: '77777777-7777-4777-8777-777777777701',
        scope: 'team',
        team_id: 't-a',
        ambassador_id: AMB_1.id,
        invoice_number: 'INV-2026-0001',
        event_title: 'AI & ML',
        member_count_snapshot: 3,
        unit_fee_pkr_snapshot: 1500,
        total_liability_snapshot_pkr: 4500,
        prior_approved_paid_pkr: 0,
        amount_due_pkr: 4500,
        status: 'paid',
        issued_at: '2026-04-01T10:00:00Z',
      },
    ],
    payments: [
      {
        id: '88888888-8888-4888-8888-888888888801',
        invoice_id: '77777777-7777-4777-8777-777777777701',
        team_id: 't-a',
        ambassador_id: AMB_1.id,
        amount_pkr: 4500,
        payment_method: 'bank_transfer',
        transaction_reference: 'HIST-TEAM-001',
        paid_on: '2026-04-01',
        status: 'approved',
        submitted_at: '2026-04-01T11:00:00Z',
      },
    ],
    storageFiles: new Map(),
    revSeq: 0,
    invSeq: 1,
    paySeq: 1,
  };

  function getAmb(ambassadorId) {
    const amb = state.ambassadors.find((a) => a.id === ambassadorId && a.status === 'approved' && !a.deleted_at);
    if (!amb) {
      const err = new Error('Approved ambassador profile not found.');
      err.code = '42501';
      throw err;
    }
    return amb;
  }

  function buildSnapshot(ambassadorId) {
    const amb = getAmb(ambassadorId);
    const activeTeamsById = new Map(state.teams.filter((t) => !t.deleted_at).map((t) => [t.id, t]));

    // Exact mutual-exclusion predicate from _build_delegation_snapshot SQL:
    const owned = state.registrations.filter((r) => {
      if (r.deleted_at) return false;
      if (r.team_id == null) {
        return String(r.referral_code || '').toUpperCase() === amb.referral_code.toUpperCase();
      }
      const team = activeTeamsById.get(r.team_id);
      return Boolean(team && String(team.referral_code || '').toUpperCase() === amb.referral_code.toUpperCase());
    });

    const roster = owned.map((r) => {
      const cfg = state.tracks.get(r.event_slug);
      const isBillable =
        r.status === 'approved' &&
        (cfg?.kind || 'competition') === 'competition' &&
        Boolean(cfg?.is_billable ?? true);
      return {
        ...r,
        registration_type: r.team_id ? 'team' : 'solo',
        team_reference: r.team_id ? activeTeamsById.get(r.team_id)?.reference || null : null,
        event_title: cfg?.title || r.event_slug,
        track_kind: cfg?.kind || 'competition',
        unit_fee_pkr: cfg?.fee_resolution_status === 'resolved' && cfg?.is_billable ? cfg.fee_amount_pkr : null,
        fee_resolution_status: cfg?.fee_resolution_status || 'unresolved',
        is_billable: isBillable,
        billable_amount_pkr: !isBillable ? 0 : cfg?.fee_resolution_status === 'resolved' ? cfg.fee_amount_pkr : null,
      };
    });

    const billableRoster = roster.filter((r) => r.is_billable);
    const unresolvedTracksMap = new Map();
    const breakdownMap = new Map();

    for (const r of billableRoster) {
      if (r.fee_resolution_status !== 'resolved' || r.unit_fee_pkr == null) {
        unresolvedTracksMap.set(r.event_slug, { event_slug: r.event_slug, event_title: r.event_title });
      }
      const cur = breakdownMap.get(r.event_slug) || {
        event_slug: r.event_slug,
        event_title: r.event_title,
        unit_fee_pkr: r.unit_fee_pkr,
        team_members: 0,
        solo_members: 0,
        approved_count: 0,
        subtotal_pkr: 0,
      };
      if (r.registration_type === 'team') cur.team_members += 1;
      else cur.solo_members += 1;
      cur.approved_count += 1;
      cur.subtotal_pkr = cur.unit_fee_pkr != null ? cur.approved_count * cur.unit_fee_pkr : null;
      breakdownMap.set(r.event_slug, cur);
    }

    const unresolvedTracks = Array.from(unresolvedTracksMap.values());
    const hasUnresolvedFees = unresolvedTracks.length > 0;
    const feeBreakdown = Array.from(breakdownMap.values());
    const liveLiability = hasUnresolvedFees
      ? null
      : feeBreakdown.reduce((sum, item) => sum + Number(item.subtotal_pkr || 0), 0);

    return {
      roster,
      billable_roster: billableRoster,
      counts: {
        team_count: new Set(roster.filter((r) => r.team_id).map((r) => r.team_id)).size,
        solo_registrations: roster.filter((r) => !r.team_id).length,
        approved_team_members: billableRoster.filter((r) => r.registration_type === 'team').length,
        approved_solos: billableRoster.filter((r) => r.registration_type === 'solo').length,
        approved_billable_total: billableRoster.length,
        total_endorsed: roster.filter((r) => r.status === 'endorsed' || r.status === 'approved').length,
        pending_approval: roster.filter((r) => r.status === 'pending' || r.status === 'endorsed').length,
        rejected_or_waitlisted: roster.filter((r) => r.status === 'rejected' || r.status === 'waitlisted').length,
      },
      fee_breakdown: feeBreakdown,
      unresolved_tracks: unresolvedTracks,
      has_unresolved_fees: hasUnresolvedFees,
      live_billable_liability_pkr: liveLiability,
    };
  }

  function getDelegationFinance(ambassadorId) {
    const amb = getAmb(ambassadorId);
    const snap = buildSnapshot(ambassadorId);
    const acc = state.delegationAccounts.get(ambassadorId) || {
      ambassador_id: ambassadorId,
      university: amb.university,
      current_revision_id: null,
      acknowledged_revision_id: null,
      finance_status: 'draft',
      current_liability_pkr: 0,
    };

    const approvedPaid = state.payments
      .filter((p) => p.ambassador_id === ambassadorId && p.status === 'approved')
      .reduce((s, p) => s + p.amount_pkr, 0);
    const outstanding = Math.max(acc.current_liability_pkr - approvedPaid, 0);
    const overpaid = Math.max(approvedPaid - acc.current_liability_pkr, 0);
    const ackRev = state.delegationRevisions.find((r) => r.id === acc.acknowledged_revision_id);

    return {
      team_management_open: state.teamManagementOpen,
      ambassador: amb,
      delegation: {
        university: amb.university,
        counts: snap.counts,
        roster: snap.roster,
        fee_breakdown: snap.fee_breakdown,
        unresolved_tracks: snap.unresolved_tracks,
        has_unresolved_fees: snap.has_unresolved_fees,
        live_billable_liability_pkr: snap.live_billable_liability_pkr,
        finance_account: {
          ...acc,
          total_approved_paid_pkr: approvedPaid,
          outstanding_balance_pkr: outstanding,
          overpaid_credit_pkr: overpaid,
          projected_outstanding_pkr:
            snap.live_billable_liability_pkr != null
              ? Math.max(snap.live_billable_liability_pkr - approvedPaid, 0)
              : null,
          has_unacknowledged_changes:
            !ackRev
              ? snap.billable_roster.length > 0
              : JSON.stringify(ackRev.roster_snapshot) !== JSON.stringify(snap.billable_roster),
        },
        revisions: state.delegationRevisions.filter((r) => r.ambassador_id === ambassadorId),
        invoices: state.invoices.filter((i) => i.ambassador_id === ambassadorId),
        payments: state.payments.filter((p) => p.ambassador_id === ambassadorId),
      },
      teams: [],
    };
  }

  function submitDelegation(ambassadorId) {
    const amb = getAmb(ambassadorId);
    if (state.payments.some((p) => p.ambassador_id === ambassadorId && p.status === 'pending_review')) {
      const err = new Error('Cannot submit delegation while a payment receipt is pending admin review.');
      err.code = '22023';
      throw err;
    }
    const snap = buildSnapshot(ambassadorId);
    if (snap.has_unresolved_fees) {
      const err = new Error('One or more tracks in your approved delegation have unresolved fees.');
      err.code = '22023';
      throw err;
    }
    if (snap.counts.approved_billable_total <= 0) {
      const err = new Error('No admin-approved billable students are in your delegation yet.');
      err.code = '22023';
      throw err;
    }
    const existingSubmitted = state.delegationRevisions.find(
      (r) =>
        r.ambassador_id === ambassadorId &&
        r.status === 'submitted' &&
        JSON.stringify(r.roster_snapshot) === JSON.stringify(snap.billable_roster)
    );
    if (existingSubmitted) {
      const err = new Error('This exact delegation roster has already been submitted and is awaiting admin acknowledgement.');
      err.code = '23505';
      throw err;
    }

    state.delegationRevisions.forEach((r) => {
      if (r.ambassador_id === ambassadorId && r.status === 'submitted') r.status = 'superseded';
    });

    state.revSeq += 1;
    const rev = {
      id: `44444444-4444-4444-8444-44444444440${state.revSeq}`,
      ambassador_id: ambassadorId,
      revision_number: state.delegationRevisions.filter((r) => r.ambassador_id === ambassadorId).length + 1,
      university: amb.university,
      team_count: snap.counts.team_count,
      eligible_team_member_count: snap.counts.approved_team_members,
      eligible_solo_count: snap.counts.approved_solos,
      eligible_member_count: snap.counts.approved_billable_total,
      roster_snapshot: snap.billable_roster,
      fee_breakdown_snapshot: snap.fee_breakdown,
      status: 'submitted',
    };
    state.delegationRevisions.push(rev);
    return {
      revision_id: rev.id,
      revision_number: rev.revision_number,
      ambassador_id: ambassadorId,
      university: amb.university,
      eligible_team_member_count: rev.eligible_team_member_count,
      eligible_solo_count: rev.eligible_solo_count,
      eligible_member_count: rev.eligible_member_count,
      status: 'submitted',
    };
  }

  function acknowledgeDelegationRevision(revisionId) {
    const rev = state.delegationRevisions.find((r) => r.id === revisionId);
    if (!rev) {
      const err = new Error('Delegation revision not found.');
      err.code = '22023';
      throw err;
    }
    if (rev.status !== 'submitted') {
      const err = new Error(`Delegation revision #${rev.revision_number} is already "${rev.status}".`);
      err.code = '22023';
      throw err;
    }

    const amb = getAmb(rev.ambassador_id);
    const snap = buildSnapshot(amb.id);
    if (snap.has_unresolved_fees) {
      const err = new Error('Cannot calculate delegation liability while track fees are unresolved.');
      err.code = '22023';
      throw err;
    }
    if (JSON.stringify(rev.roster_snapshot) !== JSON.stringify(snap.billable_roster)) {
      const err = new Error('Delegation roster changed after submission.');
      err.code = '40001';
      throw err;
    }

    const totalLiability = snap.live_billable_liability_pkr;
    const approvedPaid = state.payments
      .filter((p) => p.ambassador_id === amb.id && p.status === 'approved')
      .reduce((s, p) => s + p.amount_pkr, 0);
    const delta = totalLiability - approvedPaid;

    let voidedNumber = null;
    for (const inv of state.invoices) {
      if (inv.ambassador_id === amb.id && inv.status === 'issued') {
        inv.status = 'voided';
        voidedNumber = inv.invoice_number;
      }
    }

    let issuedInvoice = null;
    if (delta > 0) {
      state.invSeq += 1;
      issuedInvoice = {
        id: `77777777-7777-4777-8777-77777777770${state.invSeq}`,
        scope: 'delegation',
        team_id: null,
        delegation_revision_id: rev.id,
        ambassador_id: amb.id,
        invoice_number: `INV-2026-000${state.invSeq}`,
        event_title: `Campus Delegation (${amb.university})`,
        member_count_snapshot: rev.eligible_member_count,
        unit_fee_pkr_snapshot: null,
        fee_breakdown_snapshot: snap.fee_breakdown,
        total_liability_snapshot_pkr: totalLiability,
        prior_approved_paid_pkr: approvedPaid,
        amount_due_pkr: delta,
        status: 'issued',
        issued_at: new Date().toISOString(),
      };
      state.invoices.push(issuedInvoice);
      rev.status = 'acknowledged';
    } else if (delta === 0) {
      rev.status = 'acknowledged';
    } else {
      rev.status = 'overpayment_review';
    }

    state.delegationAccounts.set(amb.id, {
      ambassador_id: amb.id,
      university: amb.university,
      current_revision_id: rev.id,
      acknowledged_revision_id: rev.id,
      finance_status: delta > 0 ? 'acknowledged' : delta === 0 ? 'settled' : 'overpayment_review',
      current_liability_pkr: totalLiability,
    });

    return {
      scope: 'delegation',
      ambassador_id: amb.id,
      university: amb.university,
      team_reference: `${amb.university} Delegation`,
      revision_id: rev.id,
      revision_number: rev.revision_number,
      revision_status: rev.status,
      finance_status: delta > 0 ? 'acknowledged' : delta === 0 ? 'settled' : 'overpayment_review',
      eligible_member_count: rev.eligible_member_count,
      total_liability_pkr: totalLiability,
      total_approved_paid_pkr: approvedPaid,
      outstanding_balance_pkr: Math.max(delta, 0),
      overpaid_credit_pkr: Math.max(-delta, 0),
      voided_invoice_number: voidedNumber,
      invoice: issuedInvoice,
      ambassador: amb,
    };
  }

  const tokens = {
    'tok-amb-1': { id: AMB_1.user_id, email: AMB_1.email },
    'tok-amb-2': { id: AMB_2.user_id, email: AMB_2.email },
    'tok-admin': { id: ADMIN_USER.id, email: ADMIN_USER.email },
  };

  const adminClient = {
    auth: {
      getUser: async (token) => {
        const user = tokens[token] || null;
        return user ? { data: { user }, error: null } : { data: { user: null }, error: { message: 'Invalid' } };
      },
    },
    from(table) {
      return {
        update: (patch) => ({
          eq: async () => {
            if (table === 'site_settings') {
              if (Array.isArray(patch.payment_accounts)) {
                state.paymentAccounts = patch.payment_accounts;
              }
              return { error: null };
            }
            return { error: null };
          },
        }),
        select: () => ({
          eq: (col, val) => {
            if (table === 'site_settings') {
              return {
                maybeSingle: async () => ({
                  data: { payment_accounts: state.paymentAccounts },
                  error: null,
                }),
              };
            }
            if (table === 'admin_profiles') {
              return {
                maybeSingle: async () => ({
                  data: val === ADMIN_USER.id ? ADMIN_USER : null,
                  error: null,
                }),
              };
            }
            if (table === 'ambassadors') {
              return {
                is: () => ({
                  maybeSingle: async () => ({
                    data: state.ambassadors.find((a) => a[col] === val && !a.deleted_at) || null,
                    error: null,
                  }),
                }),
                maybeSingle: async () => ({
                  data: state.ambassadors.find((a) => a[col] === val) || null,
                  error: null,
                }),
              };
            }
            if (table === 'finance_invoices') {
              return {
                maybeSingle: async () => ({
                  data: state.invoices.find((i) => i.id === val) || null,
                  error: null,
                }),
              };
            }
            if (table === 'delegation_revisions') {
              return {
                maybeSingle: async () => ({
                  data: state.delegationRevisions.find((r) => r.id === val) || null,
                  error: null,
                }),
              };
            }
            return {
              maybeSingle: async () => ({ data: null, error: null }),
            };
          },
        }),
      };
    },
    storage: {
      from: () => ({
        upload: async (path, buf) => {
          state.storageFiles.set(path, buf);
          return { data: { path }, error: null };
        },
        remove: async (paths) => {
          for (const p of paths) state.storageFiles.delete(p);
          return { data: null, error: null };
        },
      }),
    },
    rpc: async (fnName, args) => {
      try {
        if (fnName === 'get_ambassador_delegation_finance') {
          return { data: getDelegationFinance(args.p_ambassador_id), error: null };
        }
        if (fnName === 'ambassador_submit_delegation_for_finance') {
          return { data: submitDelegation(args.p_ambassador_id), error: null };
        }
        if (fnName === 'admin_acknowledge_delegation_revision') {
          return { data: acknowledgeDelegationRevision(args.p_revision_id), error: null };
        }
        if (fnName === 'get_admin_delegation_finance_overview') {
          return {
            data: {
              team_management_open: state.teamManagementOpen,
              unresolved_tracks: [],
              summary: {},
              delegations: state.ambassadors.map((a) => {
                const full = getDelegationFinance(a.id);
                return { ambassador: full.ambassador, delegation: full.delegation };
              }),
              email_deliveries: [],
            },
            error: null,
          };
        }
        if (fnName === 'get_admin_delegation_revision_detail') {
          const rev = state.delegationRevisions.find((r) => r.id === args.p_revision_id);
          if (!rev) return { data: null, error: { code: '22023', message: 'Delegation revision not found.' } };
          const full = getDelegationFinance(rev.ambassador_id);
          return {
            data: {
              revision: rev,
              ambassador: full.ambassador,
              live_delegation: full.delegation,
              finance_account: full.delegation.finance_account,
              approved_paid_pkr: full.delegation.finance_account.total_approved_paid_pkr,
              projected_liability_pkr: full.delegation.live_billable_liability_pkr,
              projected_delta_pkr:
                full.delegation.live_billable_liability_pkr -
                full.delegation.finance_account.total_approved_paid_pkr,
            },
            error: null,
          };
        }
        if (fnName === 'ambassador_submit_invoice_payment') {
          const inv = state.invoices.find((i) => i.id === args.p_invoice_id);
          if (!inv || inv.ambassador_id !== args.p_ambassador_id || inv.status !== 'issued') {
            return { data: null, error: { code: '22023', message: 'Invoice cannot accept payment.' } };
          }
          state.paySeq += 1;
          const pay = {
            id: `88888888-8888-4888-8888-88888888880${state.paySeq}`,
            invoice_id: inv.id,
            team_id: inv.team_id,
            ambassador_id: inv.ambassador_id,
            amount_pkr: inv.amount_due_pkr,
            receipt_path: args.p_payment.receipt_path,
            transaction_reference: args.p_payment.transaction_reference,
            status: 'pending_review',
          };
          inv.status = 'payment_submitted';
          state.payments.push(pay);
          return {
            data: {
              payment: pay,
              invoice_number: inv.invoice_number,
              event_title: inv.event_title,
              team_reference: inv.team_id ? 'T-101' : `${AMB_1.university} Delegation`,
              ambassador: getAmb(inv.ambassador_id),
            },
            error: null,
          };
        }
        return { data: null, error: { message: `Unhandled RPC ${fnName}` } };
      } catch (err) {
        return { data: null, error: { code: err.code || '22023', message: err.message } };
      }
    },
  };

  return { state, adminClient };
}

test('Delegation Finance: handles multi-team + solo, filtering, cross-ambassador isolation, multi-track pricing, prior payment deduction, historical preservation, and no double counting', async (t) => {
  const { state, adminClient } = createDelegationDouble();
  const sentEmails = [];
  const financeEmails = createFinanceEmailService({
    adminClient,
    mailService: {
      send: async (msg) => {
        sentEmails.push(msg);
        return { deliveryId: `em-${sentEmails.length}`, provider: 'mock', mock: true };
      },
    },
    audit: async () => {},
  });
  const finance = createFinanceService({ adminClient, financeEmails, audit: async () => {} });

  const app = express();
  app.use(
    '/api/finance',
    createFinanceRouter({
      finance,
      adminClient,
      requireAdminMiddleware: (req, res, next) => {
        if (req.headers.authorization !== 'Bearer tok-admin') {
          return res.status(403).json({ error: 'Admin only.' });
        }
        req.admin = ADMIN_USER;
        return next();
      },
      requireAmbassadorMiddleware: createRequireAmbassador({ adminClient }),
    })
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}/api/finance`;

  async function req(path, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }

  // Populate Campus Alpha delegation:
  // Team A (ai-ml @ 1500): 5 approved
  for (let i = 1; i <= 5; i += 1) {
    state.registrations.push({
      id: `ra-${i}`, reference: `REG-A${i}`, full_name: `Alpha A${i}`, user_email: `a${i}@alpha.edu`,
      phone: '03001111111', cnic: '1234512345671', event_slug: 'ai-ml', team_id: 't-a',
      referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null,
    });
  }
  // Team B (web-dev @ 1000): 4 approved
  for (let i = 1; i <= 4; i += 1) {
    state.registrations.push({
      id: `rb-${i}`, reference: `REG-B${i}`, full_name: `Alpha B${i}`, user_email: `b${i}@alpha.edu`,
      phone: '03001111112', cnic: '1234512345672', event_slug: 'web-dev', team_id: 't-b',
      referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null,
    });
  }
  // Team C (cyber @ 2000): 3 approved
  for (let i = 1; i <= 3; i += 1) {
    state.registrations.push({
      id: `rc-${i}`, reference: `REG-C${i}`, full_name: `Alpha C${i}`, user_email: `c${i}@alpha.edu`,
      phone: '03001111113', cnic: '1234512345673', event_slug: 'cyber', team_id: 't-c',
      referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null,
    });
  }
  // Solos for Alpha: 8 approved (web-dev @ 1000) + pending + endorsed + rejected + waitlisted + deleted + stall
  for (let i = 1; i <= 8; i += 1) {
    state.registrations.push({
      id: `rs-${i}`, reference: `SOLO-${i}`, full_name: `Solo S${i}`, user_email: `s${i}@alpha.edu`,
      phone: '03002222222', cnic: '1234512345674', event_slug: 'web-dev', team_id: null,
      referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null,
    });
  }
  state.registrations.push(
    { id: 'rs-pending', reference: 'SOLO-P', full_name: 'Pending Solo', user_email: 'p@alpha.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-ALPHA', status: 'pending', deleted_at: null },
    { id: 'rs-endorsed', reference: 'SOLO-E', full_name: 'Endorsed Solo', user_email: 'e@alpha.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-ALPHA', status: 'endorsed', deleted_at: null },
    { id: 'rs-rejected', reference: 'SOLO-R', full_name: 'Rejected Solo', user_email: 'r@alpha.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-ALPHA', status: 'rejected', deleted_at: null },
    { id: 'rs-waitlisted', reference: 'SOLO-W', full_name: 'Waitlisted Solo', user_email: 'w@alpha.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-ALPHA', status: 'waitlisted', deleted_at: null },
    { id: 'rs-deleted', reference: 'SOLO-DEL', full_name: 'Deleted Solo', user_email: 'd@alpha.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: '2026-04-02T00:00:00Z' },
    { id: 'rs-stall', reference: 'STALL-1', full_name: 'Food Stall Owner', user_email: 'stall@alpha.edu', event_slug: 'stall-food', team_id: null, referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null },
    // Ghost member on soft-deleted team must NOT be counted
    { id: 'r-ghost', reference: 'GHOST-1', full_name: 'Ghost Member', user_email: 'g@alpha.edu', event_slug: 'ai-ml', team_id: 't-deleted', referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null },
    // Cross-ambassador Campus Beta student (must remain isolated!)
    { id: 'r-beta-1', reference: 'BETA-1', full_name: 'Beta Solo', user_email: 'b1@beta.edu', event_slug: 'ai-ml', team_id: null, referral_code: 'CITE-BETA', status: 'approved', deleted_at: null },
    { id: 'r-beta-2', reference: 'BETA-2', full_name: 'Beta Team', user_email: 'b2@beta.edu', event_slug: 'ai-ml', team_id: 't-beta', referral_code: 'CITE-BETA', status: 'approved', deleted_at: null }
  );

  // 1 & 2 & 3 & 4 & 5 & 6 & 7 & 8 & 9: Check Ambassador Alpha Delegation View
  const alphaView = await req('/ambassador/delegation', { token: 'tok-amb-1' });
  assert.equal(alphaView.status, 200);
  const del = alphaView.data.delegation;

  // Team A(5) + B(4) + C(3) = 12 team members; 8 approved solos => 20 total billable students!
  assert.equal(del.counts.team_count, 3);
  assert.equal(del.counts.approved_team_members, 12);
  assert.equal(del.counts.approved_solos, 8);
  assert.equal(del.counts.approved_billable_total, 20);
  assert.equal(del.counts.pending_approval, 2); // pending + endorsed excluded from billing
  assert.equal(del.counts.rejected_or_waitlisted, 2); // rejected + waitlisted excluded from billing
  // Historical payment of 4500 preserved & credited
  assert.equal(del.finance_account.total_approved_paid_pkr, 4500);
  assert.equal(del.invoices.length, 1); // Historical team invoice INV-2026-0001 still visible!
  // Multi-track total = 5*1500 (7500) + (4+8)*1000 (12000) + 3*2000 (6000) = 25,500 PKR!
  assert.equal(del.live_billable_liability_pkr, 25500);
  // Cross-ambassador isolation: Beta IDs absent
  const alphaRosterIds = new Set(del.roster.map((r) => r.id));
  assert.equal(alphaRosterIds.has('r-beta-1'), false);
  assert.equal(alphaRosterIds.has('r-beta-2'), false);
  assert.equal(alphaRosterIds.has('r-ghost'), false);
  assert.equal(alphaRosterIds.has('rs-deleted'), false);
  // Approved team members appear exactly once (no double counting)
  assert.equal(del.roster.filter((r) => r.id === 'ra-1').length, 1);

  // Solo-only Campus Beta isolation check (note Beta has 1 solo + 1 team = 2; also verify solo isolation)
  const betaView = await req('/ambassador/delegation', { token: 'tok-amb-2' });
  assert.equal(betaView.status, 200);
  assert.equal(betaView.data.delegation.counts.approved_billable_total, 2);
  assert.equal(betaView.data.delegation.live_billable_liability_pkr, 3000);

  // Unresolved track fee blocks delegation submission instead of treating fee as 0
  state.registrations.push({
    id: 'rs-unresolved', reference: 'SOLO-U', full_name: 'Unresolved Track', user_email: 'u@alpha.edu',
    event_slug: 'tbd-track', team_id: null, referral_code: 'CITE-ALPHA', status: 'approved', deleted_at: null,
  });
  const unresolvedView = await req('/ambassador/delegation', { token: 'tok-amb-1' });
  assert.equal(unresolvedView.data.delegation.has_unresolved_fees, true);
  assert.equal(unresolvedView.data.delegation.live_billable_liability_pkr, null);
  const blockedSubmit = await req('/ambassador/delegation/submit', { method: 'POST', token: 'tok-amb-1' });
  assert.equal(blockedSubmit.status, 400);
  // Remove unresolved student to continue normal flow
  state.registrations.pop();

  // 10 & 12: Submit Alpha delegation & verify no duplicate identical submission
  const sub1 = await req('/ambassador/delegation/submit', { method: 'POST', token: 'tok-amb-1' });
  assert.equal(sub1.status, 201);
  assert.equal(sub1.data.eligible_team_member_count, 12);
  assert.equal(sub1.data.eligible_solo_count, 8);
  assert.equal(sub1.data.eligible_member_count, 20);

  const dupSub = await req('/ambassador/delegation/submit', { method: 'POST', token: 'tok-amb-1' });
  assert.equal(dupSub.status, 409);

  // Admin overview & revision detail
  const adminOverview = await req('/admin/delegations/overview', { token: 'tok-admin' });
  assert.equal(adminOverview.status, 200);
  assert.equal(adminOverview.data.delegations.length, 2);

  const revDetail = await req(`/admin/delegations/revisions/${sub1.data.revision_id}`, { token: 'tok-admin' });
  assert.equal(revDetail.status, 200);
  assert.equal(revDetail.data.projected_liability_pkr, 25500);
  assert.equal(revDetail.data.approved_paid_pkr, 4500);
  assert.equal(revDetail.data.projected_delta_pkr, 21000);

  // Admin acknowledges -> cumulative invoice issued for 25,500 - 4,500 = 21,000 PKR; email sent!
  const ack1 = await req(`/admin/delegations/revisions/${sub1.data.revision_id}/acknowledge`, {
    method: 'POST',
    token: 'tok-admin',
    body: { notes: 'Verified complete campus roster' },
  });
  assert.equal(ack1.status, 200);
  assert.equal(ack1.data.total_liability_pkr, 25500);
  assert.equal(ack1.data.total_approved_paid_pkr, 4500);
  assert.equal(ack1.data.outstanding_balance_pkr, 21000);
  assert.equal(ack1.data.invoice.scope, 'delegation');
  assert.equal(ack1.data.invoice.amount_due_pkr, 21000);
  assert.equal(sentEmails.length, 1);
  assert.match(sentEmails[0].subject, /Campus Alpha Delegation/);
  assert.match(sentEmails[0].text, /21,000/);

  // Upload receipt against delegation invoice (team_id IS NULL -> storage path uses 'delegation' instead of 'null')
  const payRes = await req(`/ambassador/invoices/${ack1.data.invoice.id}/payments`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: {
      paymentMethod: 'bank_transfer',
      transactionReference: 'DEL-TXN-100',
      paidOn: '2026-04-05',
      fileName: 'receipt.png',
      mimeType: 'image/png',
      fileBase64: PNG_BYTES.toString('base64'),
    },
  });
  assert.equal(payRes.status, 201);
  const uploadedKey = Array.from(state.storageFiles.keys())[0];
  assert.match(uploadedKey, new RegExp(`^${AMB_1.id}/delegation/${ack1.data.invoice.id}/`));

  // Retry notification handles scope='delegation' invoice without failing on null team_id / revision_id
  const retryResult = await financeEmails.retryFinanceNotification({
    relatedType: 'finance_invoice',
    relatedId: ack1.data.invoice.id,
    adminEmail: ADMIN_USER.email,
    force: true,
  });
  assert.equal(retryResult.sent, true);
  assert.equal(sentEmails.length, 3); // 1 ack invoice email + 1 receipt alert email + 1 retried delegation invoice email

  // Admin can configure multiple bank/payment accounts and ambassadors see them when paying bills
  const invalidAccountsRes = await req('/admin/settings/payment-accounts', {
    method: 'PUT',
    token: 'tok-admin',
    body: { accounts: [{ payment_type: 'X', account_number: '12', account_name: '' }] },
  });
  assert.equal(invalidAccountsRes.status, 400);

  const saveAccountsRes = await req('/admin/settings/payment-accounts', {
    method: 'PUT',
    token: 'tok-admin',
    body: {
      accounts: [
        { payment_type: 'Meezan Bank', account_number: 'PK36MEZN000123456789', account_name: 'CITE COMSATS' },
        { payment_type: 'JazzCash', account_number: '03001234567', account_name: 'CITE Treasurer' },
      ],
    },
  });
  assert.equal(saveAccountsRes.status, 200);
  assert.equal(saveAccountsRes.data.payment_accounts.length, 2);

  const ambWithAccounts = await req('/ambassador/delegation', { token: 'tok-amb-1' });
  assert.equal(ambWithAccounts.status, 200);
  assert.equal(ambWithAccounts.data.payment_accounts.length, 2);
  assert.equal(ambWithAccounts.data.payment_accounts[0].payment_type, 'Meezan Bank');
  assert.equal(ambWithAccounts.data.payment_accounts[1].account_number, '03001234567');
});
