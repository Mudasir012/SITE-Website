import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFinanceApi,
  escapeHtml,
  filterDelegationRoster,
  financeStatusMeta,
  formatPkr,
  MAX_RECEIPT_BYTES,
  validateMemberInput,
  validateReceiptFileMeta,
} from './financeHelpers.js';

test('validateMemberInput enforces full name, email, Pakistani mobile, and 13-digit CNIC', () => {
  const valid = validateMemberInput({
    fullName: 'Ayesha Khan',
    email: 'ayesha@uni.edu.pk',
    phone: '0300-1234567',
    cnic: '12345-1234567-1',
  });
  assert.deepEqual(valid, {});

  const invalid = validateMemberInput({
    fullName: 'Al1',
    email: 'bad-email',
    phone: '12345',
    cnic: '123',
  });
  assert.ok(invalid.fullName);
  assert.ok(invalid.email);
  assert.ok(invalid.phone);
  assert.ok(invalid.cnic);
});

test('validateReceiptFileMeta enforces 3 MB cap and accepted types', () => {
  assert.equal(validateReceiptFileMeta({ name: 'slip.png', type: 'image/png', size: 1024 }), null);
  assert.equal(validateReceiptFileMeta({ name: 'slip.pdf', type: 'application/pdf', size: MAX_RECEIPT_BYTES }), null);

  assert.match(
    validateReceiptFileMeta({ name: 'huge.jpg', type: 'image/jpeg', size: MAX_RECEIPT_BYTES + 1 }),
    /3 MB/
  );
  assert.match(
    validateReceiptFileMeta({ name: 'doc.docx', type: 'application/msword', size: 500 }),
    /Unsupported/
  );
});

test('createFinanceApi sends Bearer tokens and hits exact backend finance endpoints', async () => {
  const calls = [];
  const api = createFinanceApi({
    getToken: async () => 'jwt-token-123',
    apiBaseUrl: '/cite',
    request: async (path, opts) => {
      calls.push({ path, opts });
      return { ok: true };
    },
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        headers: { get: () => 'image/png' },
        blob: async () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' }),
      };
    },
  });

  await api.getAmbassadorTeams();
  await api.addTeamMember('team-1', { fullName: 'Sara' });
  await api.submitTeamForFinance('team-1');
  await api.submitInvoicePayment('inv-1', { paymentMethod: 'bank_transfer' });
  await api.getAdminOverview();
  await api.setTeamManagementOpen(true);
  await api.acknowledgeRevision('rev-1', 'ok');
  await api.reviewPayment('pay-1', 'rejected', 'Unclear');
  const receipt = await api.fetchReceiptBlob('pay-1');

  assert.equal(calls[0].path, '/api/finance/ambassador/teams');
  assert.equal(calls[0].opts.accessToken, 'jwt-token-123');
  assert.equal(calls[1].path, '/api/finance/ambassador/teams/team-1/members');
  assert.equal(calls[1].opts.method, 'POST');
  assert.equal(calls[2].path, '/api/finance/ambassador/teams/team-1/submit');
  assert.equal(calls[3].path, '/api/finance/ambassador/invoices/inv-1/payments');
  assert.equal(calls[4].path, '/api/finance/admin/overview');
  assert.equal(calls[5].path, '/api/finance/admin/settings/team-management');
  assert.equal(calls[5].opts.method, 'PATCH');
  assert.equal(calls[6].path, '/api/finance/admin/revisions/rev-1/acknowledge');
  assert.equal(calls[7].path, '/api/finance/admin/payments/pay-1/review');
  assert.equal(calls[8].url, '/cite/api/finance/payments/pay-1/receipt');
  assert.equal(calls[8].opts.headers.Authorization, 'Bearer jwt-token-123');
  assert.equal(receipt.mimeType, 'image/png');
});

test('createFinanceApi fails cleanly when session token is missing', async () => {
  const api = createFinanceApi({
    getToken: async () => null,
    request: async () => ({}),
  });

  await assert.rejects(api.getAmbassadorTeams(), /session has expired/i);
  assert.equal(formatPkr(4500), 'PKR 4,500');
  assert.equal(financeStatusMeta('overpayment_review').label, 'Overpayment Review');
});

test('createFinanceApi hits delegation finance endpoints cleanly', async () => {
  const calls = [];
  const api = createFinanceApi({
    getToken: async () => 'jwt-del-1',
    apiBaseUrl: '',
    request: async (path, opts) => {
      calls.push({ path, opts });
      return { ok: true };
    },
  });

  await api.getAmbassadorDelegation();
  await api.submitDelegationForFinance();
  await api.getAdminDelegationOverview();
  await api.getAdminDelegationRevisionDetail('rev-del-1');
  await api.acknowledgeDelegationRevision('rev-del-1', 'Approved batch');
  await api.setPaymentAccounts([
    { payment_type: 'HBL Bank Transfer', account_number: '1234567890', account_name: 'CITE Finance' },
  ]);

  assert.equal(calls[0].path, '/api/finance/ambassador/delegation');
  assert.equal(calls[1].path, '/api/finance/ambassador/delegation/submit');
  assert.equal(calls[1].opts.method, 'POST');
  assert.equal(calls[2].path, '/api/finance/admin/delegations/overview');
  assert.equal(calls[3].path, '/api/finance/admin/delegations/revisions/rev-del-1');
  assert.equal(calls[4].path, '/api/finance/admin/delegations/revisions/rev-del-1/acknowledge');
  assert.equal(calls[4].opts.method, 'POST');
  assert.equal(calls[5].path, '/api/finance/admin/settings/payment-accounts');
  assert.equal(calls[5].opts.method, 'PUT');
  assert.equal(escapeHtml('<script>"test"</script>'), '&lt;script&gt;&quot;test&quot;&lt;/script&gt;');
});

test('filterDelegationRoster filters all roster categories accurately', () => {
  const sample = [
    { id: '1', registration_type: 'team', status: 'approved' },
    { id: '2', registration_type: 'solo', status: 'approved' },
    { id: '3', registration_type: 'solo', status: 'pending' },
    { id: '4', registration_type: 'team', status: 'endorsed' },
    { id: '5', registration_type: 'solo', status: 'rejected' },
    { id: '6', registration_type: 'solo', status: 'waitlisted' },
  ];

  assert.equal(filterDelegationRoster(sample, 'all').length, 6);
  assert.deepEqual(filterDelegationRoster(sample, 'team').map((r) => r.id), ['1', '4']);
  assert.deepEqual(filterDelegationRoster(sample, 'solo').map((r) => r.id), ['2', '3', '5', '6']);
  assert.deepEqual(filterDelegationRoster(sample, 'pending').map((r) => r.id), ['3', '4']);
  assert.deepEqual(filterDelegationRoster(sample, 'approved').map((r) => r.id), ['1', '2']);
  assert.deepEqual(filterDelegationRoster(sample, 'rejected_or_waitlisted').map((r) => r.id), ['5', '6']);
});
