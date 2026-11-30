import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { createRequireAmbassador } from '../../middleware/requireAmbassador.js';
import { createFinanceRouter } from '../../routes/finance.js';
import { createFinanceService } from '../../services/finance.js';

const AMB_1 = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'aaaa1111-1111-4111-8111-111111111111',
  full_name: 'Ambassador One',
  email: 'amb1@uni.edu.pk',
  university: 'Uni A',
  referral_code: 'CITE-AMB1',
  status: 'approved',
  deleted_at: null,
};

const AMB_2 = {
  id: '22222222-2222-4222-8222-222222222222',
  user_id: 'aaaa2222-2222-4222-8222-222222222222',
  full_name: 'Ambassador Two',
  email: 'amb2@uni.edu.pk',
  university: 'Uni B',
  referral_code: 'CITE-AMB2',
  status: 'approved',
  deleted_at: null,
};

const ADMIN_USER = {
  id: '99999999-9999-4999-8999-999999999999',
  email: 'admin@cuiatd.edu.pk',
  role: 'admin',
};

const TEAM_1_ID = '33333333-3333-4333-8333-333333333333';
const REV_1_ID = '44444444-4444-4444-8444-444444444444';
const REV_2_ID = '44444444-4444-4444-8444-444444444445';
const REV_3_ID = '44444444-4444-4444-8444-444444444446';
const REV_4_ID = '44444444-4444-4444-8444-444444444447';
const INV_1_ID = '55555555-5555-4555-8555-555555555555';
const INV_2_ID = '55555555-5555-4555-8555-555555555556';
const INV_3_ID = '55555555-5555-4555-8555-555555555557';
const PAY_1_ID = '66666666-6666-4666-8666-666666666666';
const PAY_2_ID = '66666666-6666-4666-8666-666666666667';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02]);

/**
 * Stateful in-memory double simulating PostgreSQL finance RPCs, locking,
 * cumulative balance math, overpayment flagging, and receipt resubmission.
 */
function createStatefulBackendDouble() {
  const state = {
    teamManagementOpen: true,
    team: { id: TEAM_1_ID, reference: 'T-001', ambassadorId: AMB_1.id, eventSlug: 'ai-ml', unitFeePkr: 1500 },
    members: [
      { id: 'm1', status: 'approved', deleted: false, isLeader: true },
      { id: 'm2', status: 'approved', deleted: false, isLeader: false },
      { id: 'm3', status: 'approved', deleted: false, isLeader: false },
    ],
    revisions: [],
    invoices: [],
    payments: [],
    storageFiles: new Map(),
    ackLocks: new Set(),
    invoiceSeq: 0,
    paymentSeq: 0,
  };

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
        select: () => ({
          eq: (col, val) => {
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
                    data: [AMB_1, AMB_2].find((a) => a.user_id === val) || null,
                    error: null,
                  }),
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
            if (table === 'finance_payments') {
              return {
                maybeSingle: async () => ({
                  data: state.payments.find((p) => p.id === val) || null,
                  error: null,
                }),
              };
            }
            return { maybeSingle: async () => ({ data: null, error: null }) };
          },
        }),
        update: (values) => ({
          eq: async () => {
            if (table === 'site_settings' && typeof values.team_management_open === 'boolean') {
              state.teamManagementOpen = values.team_management_open;
            }
            return { error: null };
          },
        }),
      };
    },
    storage: {
      from() {
        return {
          upload: async (path, buf) => {
            state.storageFiles.set(path, buf);
            return { error: null };
          },
          remove: async (paths) => {
            paths.forEach((p) => state.storageFiles.delete(p));
            return { error: null };
          },
          download: async (path) => {
            const buf = state.storageFiles.get(path);
            return buf ? { data: new Blob([buf]), error: null } : { data: null, error: { message: 'Not found' } };
          },
        };
      },
    },
    async rpc(fn, params) {
      if (fn === 'get_ambassador_finance_teams') {
        const owned = state.team.ambassadorId === params.p_ambassador_id ? [state.team] : [];
        return { data: { team_management_open: state.teamManagementOpen, teams: owned }, error: null };
      }

      if (fn === 'ambassador_add_team_member') {
        if (!state.teamManagementOpen) {
          return { data: null, error: { code: '42501', message: 'Team management is currently closed.' } };
        }
        if (state.team.ambassadorId !== params.p_ambassador_id) {
          return { data: null, error: { code: '42501', message: 'That team is not linked to your ambassador account.' } };
        }
        if (state.payments.some((p) => p.team_id === params.p_team_id && p.status === 'pending_review')) {
          return { data: null, error: { code: '22023', message: 'Cannot edit team while a payment receipt is pending admin review.' } };
        }
        const member = { id: `m-${state.members.length + 1}`, status: 'pending', deleted: false, isLeader: false };
        state.members.push(member);
        return { data: member, error: null };
      }

      if (fn === 'ambassador_submit_team_for_finance') {
        if (state.team.ambassadorId !== params.p_ambassador_id) {
          return { data: null, error: { code: '42501', message: 'That team is not linked to your ambassador account.' } };
        }
        if (state.payments.some((p) => p.team_id === params.p_team_id && p.status === 'pending_review')) {
          return { data: null, error: { code: '22023', message: 'Cannot submit while a payment receipt is pending admin review.' } };
        }
        if (state.members.some((m) => !m.deleted && ['pending', 'endorsed'].includes(m.status))) {
          return { data: null, error: { code: '22023', message: 'Pending members must be approved or rejected first.' } };
        }
        const eligibleCount = state.members.filter((m) => !m.deleted && m.status === 'approved').length;
        if (state.revisions.some((r) => r.status === 'submitted' && r.eligible_member_count === eligibleCount)) {
          return { data: null, error: { code: '23505', message: 'This exact team roster has already been submitted.' } };
        }
        const revIds = [REV_1_ID, REV_2_ID, REV_3_ID, REV_4_ID];
        const revId = revIds[state.revisions.length] || `44444444-4444-4444-8444-${String(state.revisions.length + 1).padStart(12, '0')}`;
        const rev = {
          id: revId,
          team_id: TEAM_1_ID,
          revision_number: state.revisions.length + 1,
          eligible_member_count: eligibleCount,
          status: 'submitted',
        };
        state.revisions.push(rev);
        return { data: rev, error: null };
      }

      if (fn === 'admin_acknowledge_team_revision') {
        if (state.ackLocks.has(params.p_revision_id)) {
          return { data: null, error: { code: '23505', message: 'This revision has already been acknowledged.' } };
        }
        state.ackLocks.add(params.p_revision_id);

        const rev = state.revisions.find((r) => r.id === params.p_revision_id);
        if (!rev) return { data: null, error: { code: '22023', message: 'Revision not found.' } };
        if (rev.status !== 'submitted') {
          return { data: null, error: { code: '23505', message: `This revision has already been ${rev.status}.` } };
        }

        const totalLiability = rev.eligible_member_count * state.team.unitFeePkr;
        const approvedPaid = state.payments
          .filter((p) => p.status === 'approved')
          .reduce((sum, p) => sum + p.amount_pkr, 0);
        const delta = totalLiability - approvedPaid;

        // Void unpaid issued invoices on replacement.
        let voidedInvoiceNumber = null;
        for (const inv of state.invoices) {
          if (inv.status === 'issued') {
            inv.status = 'voided';
            voidedInvoiceNumber = inv.invoice_number;
          }
        }

        if (delta > 0) {
          rev.status = 'acknowledged';
          state.invoiceSeq += 1;
          const invIds = [INV_1_ID, INV_2_ID, INV_3_ID];
          const inv = {
            id: invIds[state.invoiceSeq - 1] || `55555555-5555-4555-8555-${String(state.invoiceSeq).padStart(12, '0')}`,
            invoice_number: `INV-2026-000${state.invoiceSeq}`,
            team_id: TEAM_1_ID,
            ambassador_id: AMB_1.id,
            event_title: 'AI ML',
            member_count_snapshot: rev.eligible_member_count,
            unit_fee_pkr_snapshot: state.team.unitFeePkr,
            total_liability_snapshot_pkr: totalLiability,
            prior_approved_paid_pkr: approvedPaid,
            amount_due_pkr: delta,
            status: 'issued',
          };
          state.invoices.push(inv);
          return {
            data: {
              team_id: TEAM_1_ID,
              team_reference: 'T-001',
              revision_number: rev.revision_number,
              revision_status: 'acknowledged',
              finance_status: 'acknowledged',
              total_liability_pkr: totalLiability,
              total_approved_paid_pkr: approvedPaid,
              outstanding_balance_pkr: delta,
              overpaid_credit_pkr: 0,
              voided_invoice_number: voidedInvoiceNumber,
              invoice: inv,
              ambassador: { id: AMB_1.id, full_name: AMB_1.full_name, email: AMB_1.email },
            },
            error: null,
          };
        }

        if (delta < 0) {
          rev.status = 'overpayment_review';
          return {
            data: {
              team_id: TEAM_1_ID,
              team_reference: 'T-001',
              revision_number: rev.revision_number,
              revision_status: 'overpayment_review',
              finance_status: 'overpayment_review',
              total_liability_pkr: totalLiability,
              total_approved_paid_pkr: approvedPaid,
              outstanding_balance_pkr: 0,
              overpaid_credit_pkr: Math.abs(delta),
              invoice: null,
              ambassador: { id: AMB_1.id, full_name: AMB_1.full_name, email: AMB_1.email },
            },
            error: null,
          };
        }

        rev.status = 'acknowledged';
        return {
          data: {
            team_id: TEAM_1_ID,
            team_reference: 'T-001',
            revision_number: rev.revision_number,
            revision_status: 'acknowledged',
            finance_status: 'settled',
            total_liability_pkr: totalLiability,
            total_approved_paid_pkr: approvedPaid,
            outstanding_balance_pkr: 0,
            overpaid_credit_pkr: 0,
            invoice: null,
            ambassador: { id: AMB_1.id, full_name: AMB_1.full_name, email: AMB_1.email },
          },
          error: null,
        };
      }

      if (fn === 'ambassador_submit_invoice_payment') {
        const inv = state.invoices.find((i) => i.id === params.p_invoice_id);
        if (!inv || inv.status !== 'issued') {
          return { data: null, error: { code: '22023', message: 'Invoice cannot accept payment.' } };
        }
        state.paymentSeq += 1;
        const pay = {
          id: state.paymentSeq === 1 ? PAY_1_ID : PAY_2_ID,
          invoice_id: inv.id,
          team_id: inv.team_id,
          ambassador_id: params.p_ambassador_id,
          amount_pkr: inv.amount_due_pkr,
          payment_method: params.p_payment.payment_method,
          transaction_reference: params.p_payment.transaction_reference,
          paid_on: params.p_payment.paid_on,
          receipt_bucket: params.p_payment.receipt_bucket,
          receipt_path: params.p_payment.receipt_path,
          receipt_filename: params.p_payment.receipt_filename,
          receipt_mime_type: params.p_payment.receipt_mime_type,
          status: 'pending_review',
        };
        state.payments.push(pay);
        inv.status = 'payment_submitted';
        return {
          data: {
            payment: pay,
            invoice_number: inv.invoice_number,
            event_title: inv.event_title,
            team_reference: 'T-001',
            ambassador: { id: AMB_1.id, full_name: AMB_1.full_name, email: AMB_1.email },
          },
          error: null,
        };
      }

      if (fn === 'admin_review_finance_payment') {
        const pay = state.payments.find((p) => p.id === params.p_payment_id);
        if (!pay) return { data: null, error: { code: '22023', message: 'Payment not found.' } };
        if (pay.status !== 'pending_review') {
          return { data: null, error: { code: '23505', message: `This payment has already been ${pay.status}.` } };
        }
        const inv = state.invoices.find((i) => i.id === pay.invoice_id);
        if (params.p_decision === 'rejected') {
          if (!params.p_rejection_reason?.trim()) {
            return { data: null, error: { code: '22023', message: 'A rejection reason is required.' } };
          }
          pay.status = 'rejected';
          pay.rejection_reason = params.p_rejection_reason;
          inv.status = 'issued';
        } else {
          pay.status = 'approved';
          inv.status = 'paid';
        }
        return {
          data: {
            payment_id: pay.id,
            decision: pay.status,
            rejection_reason: pay.rejection_reason || null,
            amount_pkr: pay.amount_pkr,
            transaction_reference: pay.transaction_reference,
            invoice_id: inv.id,
            invoice_number: inv.invoice_number,
            event_title: inv.event_title,
            team_id: TEAM_1_ID,
            team_reference: 'T-001',
            total_liability_pkr: inv.total_liability_snapshot_pkr,
            total_approved_paid_pkr: state.payments
              .filter((p) => p.status === 'approved')
              .reduce((s, p) => s + p.amount_pkr, 0),
            outstanding_balance_pkr: pay.status === 'approved' ? 0 : inv.amount_due_pkr,
            ambassador: { id: AMB_1.id, full_name: AMB_1.full_name, email: AMB_1.email },
          },
          error: null,
        };
      }

      if (fn === 'get_admin_finance_overview') {
        return { data: { team_management_open: state.teamManagementOpen, teams: [state.team] }, error: null };
      }

      return { data: null, error: { message: `Unhandled RPC ${fn}` } };
    },
  };

  return { state, adminClient };
}

async function startTestServer() {
  const { state, adminClient } = createStatefulBackendDouble();
  const app = express();

  const requireAdminMiddleware = async (req, res, next) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required.' });
    if (token !== 'tok-admin') return res.status(403).json({ error: 'Admin access required.' });
    req.admin = ADMIN_USER;
    return next();
  };

  const finance = createFinanceService({
    adminClient,
    financeEmails: {
      sendInvoiceIssuedNotification: async () => ({ sent: true }),
      sendReceiptSubmittedNotification: async () => ({ sent: true }),
      sendPaymentDecisionNotification: async () => ({ sent: true }),
      retryFinanceNotification: async () => ({ sent: true }),
    },
    audit: async () => {},
  });

  const router = createFinanceRouter({
    finance,
    adminClient,
    requireAdminMiddleware,
    requireAmbassadorMiddleware: createRequireAmbassador({ adminClient }),
  });

  app.use('/finance', router);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/finance`;

  async function request(path, { method = 'GET', token, body } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data };
  }

  return { server, state, request };
}

test('end-to-end finance routes: authorization, locks, cumulative invoicing, rejection resubmission, and overpayment', async (t) => {
  const { server, state, request } = await startTestServer();
  t.after(() => server.close());

  // 1. Unauthenticated and cross-role authorization checks
  assert.equal((await request('/ambassador/teams')).status, 401);
  assert.equal((await request('/admin/overview', { token: 'tok-amb-1' })).status, 403);
  assert.equal((await request('/ambassador/teams', { token: 'tok-admin' })).status, 403);

  // 2. Ownership enforcement: Ambassador 2 cannot edit or submit Ambassador 1's team
  const crossSubmit = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-2',
  });
  assert.equal(crossSubmit.status, 403);

  // 3. Ambassador 1 submits Revision #1 (3 approved members -> 3 * 1500 = 4500)
  const sub1 = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-1',
  });
  assert.equal(sub1.status, 201);
  assert.equal(sub1.data.eligible_member_count, 3);

  // Duplicate identical submission is rejected with 409
  const dupSub = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-1',
  });
  assert.equal(dupSub.status, 409);

  // 4. Concurrent acknowledgement attempts produce exactly ONE invoice
  const [ackA, ackB] = await Promise.all([
    request(`/admin/revisions/${REV_1_ID}/acknowledge`, { method: 'POST', token: 'tok-admin', body: {} }),
    request(`/admin/revisions/${REV_1_ID}/acknowledge`, { method: 'POST', token: 'tok-admin', body: {} }),
  ]);
  const statuses = [ackA.status, ackB.status].sort();
  assert.deepEqual(statuses, [200, 409]);
  assert.equal(state.invoices.length, 1);
  assert.equal(state.invoices[0].amount_due_pkr, 4500);

  // 5. Ambassador uploads payment receipt -> locks team edits while pending_review
  const pay1 = await request(`/ambassador/invoices/${INV_1_ID}/payments`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: {
      paymentMethod: 'bank_transfer',
      transactionReference: 'REF-100',
      paidOn: '2026-11-30',
      fileName: 'receipt.png',
      mimeType: 'image/png',
      fileBase64: PNG_BYTES.toString('base64'),
    },
  });
  assert.equal(pay1.status, 201);

  const editWhilePending = await request(`/ambassador/teams/${TEAM_1_ID}/members`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: { fullName: 'New Member', email: 'new@uni.edu.pk', phone: '03001234567', cnic: '1234512345671' },
  });
  assert.equal(editWhilePending.status, 400);
  assert.match(editWhilePending.data.error, /pending admin review/i);

  // Private receipt access: owning ambassador + admin allowed, Ambassador 2 forbidden
  assert.equal((await request(`/payments/${PAY_1_ID}/receipt`, { token: 'tok-amb-2' })).status, 403);
  assert.equal((await request(`/payments/${PAY_1_ID}/receipt`, { token: 'tok-amb-1' })).status, 200);
  assert.equal((await request(`/payments/${PAY_1_ID}/receipt`, { token: 'tok-admin' })).status, 200);

  // 6. Admin rejects without reason (400), then rejects with reason (200) -> ambassador resubmits -> admin approves
  const badReject = await request(`/admin/payments/${PAY_1_ID}/review`, {
    method: 'POST',
    token: 'tok-admin',
    body: { decision: 'rejected', rejectionReason: '' },
  });
  assert.equal(badReject.status, 400);

  const reject1 = await request(`/admin/payments/${PAY_1_ID}/review`, {
    method: 'POST',
    token: 'tok-admin',
    body: { decision: 'rejected', rejectionReason: 'Amount cropped out' },
  });
  assert.equal(reject1.status, 200);

  const resubmit = await request(`/ambassador/invoices/${INV_1_ID}/payments`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: {
      paymentMethod: 'bank_transfer',
      transactionReference: 'REF-101',
      paidOn: '2026-11-30',
      fileName: 'clear.png',
      mimeType: 'image/png',
      fileBase64: PNG_BYTES.toString('base64'),
    },
  });
  assert.equal(resubmit.status, 201);

  const approve2 = await request(`/admin/payments/${PAY_2_ID}/review`, {
    method: 'POST',
    token: 'tok-admin',
    body: { decision: 'approved' },
  });
  assert.equal(approve2.status, 200);
  assert.equal(approve2.data.total_approved_paid_pkr, 4500);

  // Duplicate payment review is blocked
  const dupApprove = await request(`/admin/payments/${PAY_2_ID}/review`, {
    method: 'POST',
    token: 'tok-admin',
    body: { decision: 'approved' },
  });
  assert.equal(dupApprove.status, 409);

  // 7. Ambassador adds 2 members (start pending -> cannot submit until approved)
  const add4 = await request(`/ambassador/teams/${TEAM_1_ID}/members`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: { fullName: 'Member Four', email: 'm4@uni.edu.pk', phone: '03001234568', cnic: '1234512345672' },
  });
  assert.equal(add4.status, 201);
  assert.equal(add4.data.status, 'pending');

  const blockedSubmitWithPending = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-1',
  });
  assert.equal(blockedSubmitWithPending.status, 400);

  // Simulate admin approval of member 4 and 5 -> cumulative invoice for delta 7500 - 4500 = 3000
  state.members[3].status = 'approved';
  state.members.push({ id: 'm5', status: 'approved', deleted: false, isLeader: false });

  const sub2 = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-1',
  });
  assert.equal(sub2.status, 201);
  assert.equal(sub2.data.eligible_member_count, 5);

  const ack2 = await request(`/admin/revisions/${REV_2_ID}/acknowledge`, {
    method: 'POST',
    token: 'tok-admin',
    body: {},
  });
  assert.equal(ack2.status, 200);
  assert.equal(ack2.data.total_liability_pkr, 7500);
  assert.equal(ack2.data.total_approved_paid_pkr, 4500);
  assert.equal(ack2.data.outstanding_balance_pkr, 3000);
  assert.equal(ack2.data.invoice.amount_due_pkr, 3000);

  // 8. Overpayment scenario: drop team to 2 approved members after 4500 already paid
  state.members[2].deleted = true;
  state.members[3].deleted = true;
  state.members[4].deleted = true;

  const sub3 = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, {
    method: 'POST',
    token: 'tok-amb-1',
  });
  assert.equal(sub3.status, 201);

  const ack3 = await request(`/admin/revisions/${sub3.data.id}/acknowledge`, {
    method: 'POST',
    token: 'tok-admin',
    body: {},
  });
  assert.equal(ack3.status, 200);
  assert.equal(ack3.data.revision_status, 'overpayment_review');
  assert.equal(ack3.data.overpaid_credit_pkr, 1500);
  assert.equal(ack3.data.invoice, null);
  assert.equal(state.invoices[1].status, 'voided');

  // 8b. Unpaid issued invoice replacement flow: restore 4 approved members -> voids nothing (2 already voided), issues INV-3;
  // then add a 5th approved member before paying INV-3 -> voids INV-3 and issues INV-4
  state.members[2].deleted = false;
  state.members[3].deleted = false;
  const sub4 = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, { method: 'POST', token: 'tok-amb-1' });
  assert.equal(sub4.status, 201);
  const ack4 = await request(`/admin/revisions/${sub4.data.id}/acknowledge`, { method: 'POST', token: 'tok-admin', body: {} });
  assert.equal(ack4.status, 200);
  assert.equal(ack4.data.invoice.amount_due_pkr, 1500); // 4*1500 - 4500 = 1500

  state.members[4].deleted = false;
  const sub5 = await request(`/ambassador/teams/${TEAM_1_ID}/submit`, { method: 'POST', token: 'tok-amb-1' });
  assert.equal(sub5.status, 201);
  const ack5 = await request(`/admin/revisions/${sub5.data.id}/acknowledge`, { method: 'POST', token: 'tok-admin', body: {} });
  assert.equal(ack5.status, 200);
  assert.equal(ack5.data.voided_invoice_number, ack4.data.invoice.invoice_number);
  assert.equal(ack5.data.invoice.amount_due_pkr, 3000); // 5*1500 - 4500 = 3000

  // 9. Closing team_management_open blocks adding members
  const closeWindow = await request('/admin/settings/team-management', {
    method: 'PATCH',
    token: 'tok-admin',
    body: { open: false },
  });
  assert.equal(closeWindow.status, 200);
  assert.equal(closeWindow.data.team_management_open, false);

  const addWhileClosed = await request(`/ambassador/teams/${TEAM_1_ID}/members`, {
    method: 'POST',
    token: 'tok-amb-1',
    body: { fullName: 'Blocked', email: 'b@uni.edu.pk', phone: '03001234569', cnic: '1234512345673' },
  });
  assert.equal(addWhileClosed.status, 403);
});
