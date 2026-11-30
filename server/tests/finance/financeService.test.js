import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createFinanceService,
  detectReceiptSignature,
  MAX_RECEIPT_BYTES,
  validateReceiptUpload,
} from '../../services/finance.js';
import { createFinanceEmailService } from '../../services/financeEmails.js';

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_BYTES = Buffer.from([
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
]);
const PDF_BYTES = Buffer.from('%PDF-1.7\n%receipt\n', 'ascii');

const AMB_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_AMB_ID = '22222222-2222-4222-8222-222222222222';
const TEAM_ID = '33333333-3333-4333-8333-333333333333';
const REV_ID = '44444444-4444-4444-8444-444444444444';
const INV_ID = '55555555-5555-4555-8555-555555555555';
const PAY_ID = '66666666-6666-4666-8666-666666666666';
const ADMIN_ID = '77777777-7777-4777-8777-777777777777';

test('detectReceiptSignature identifies JPEG, PNG, WEBP, and PDF magic bytes only', () => {
  assert.deepEqual(detectReceiptSignature(JPEG_BYTES), { mimeType: 'image/jpeg', ext: 'jpg' });
  assert.deepEqual(detectReceiptSignature(PNG_BYTES), { mimeType: 'image/png', ext: 'png' });
  assert.deepEqual(detectReceiptSignature(WEBP_BYTES), { mimeType: 'image/webp', ext: 'webp' });
  assert.deepEqual(detectReceiptSignature(PDF_BYTES), { mimeType: 'application/pdf', ext: 'pdf' });

  assert.equal(detectReceiptSignature(Buffer.from('<html>not a pdf</html>')), null);
  assert.equal(detectReceiptSignature(Buffer.from([0x4d, 0x5a, 0x90, 0x00])), null);
});

test('validateReceiptUpload rejects oversized files, spoofed MIME types, and invalid signatures', () => {
  assert.throws(
    () =>
      validateReceiptUpload({
        fileName: 'receipt.png',
        mimeType: 'image/png',
        fileBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
      }),
    (err) => err.status === 400 && /signature/i.test(err.message)
  );

  assert.throws(
    () =>
      validateReceiptUpload({
        fileName: 'receipt.pdf',
        mimeType: 'application/pdf',
        fileBase64: PNG_BYTES.toString('base64'),
      }),
    (err) => err.status === 400 && /does not match/i.test(err.message)
  );

  const oversized = Buffer.alloc(MAX_RECEIPT_BYTES + 1, 0x00);
  JPEG_BYTES.copy(oversized, 0);
  assert.throws(
    () =>
      validateReceiptUpload({
        fileName: 'huge.jpg',
        mimeType: 'image/jpeg',
        fileBase64: oversized.toString('base64'),
      }),
    (err) => err.status === 413 && /3 MB/i.test(err.message)
  );

  const valid = validateReceiptUpload({
    fileName: 'my slip.wrongext',
    mimeType: 'image/png',
    fileBase64: `data:image/png;base64,${PNG_BYTES.toString('base64')}`,
  });
  assert.equal(valid.mimeType, 'image/png');
  assert.equal(valid.ext, 'png');
  assert.equal(valid.fileName, 'my-slip.png');
  assert.equal(valid.sizeBytes, PNG_BYTES.length);
});

test('submitInvoicePayment rolls back private storage upload if DB RPC fails (e.g. pending edit lock)', async () => {
  const removed = [];
  const uploaded = [];

  const adminClient = {
    from(table) {
      assert.equal(table, 'finance_invoices');
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: INV_ID, team_id: TEAM_ID, ambassador_id: AMB_ID, status: 'issued' },
              error: null,
            }),
          }),
        }),
      };
    },
    storage: {
      from() {
        return {
          upload: async (path) => {
            uploaded.push(path);
            return { error: null };
          },
          remove: async (paths) => {
            removed.push(...paths);
            return { error: null };
          },
        };
      },
    },
    rpc: async () => ({
      data: null,
      error: { code: '22023', message: 'The team was modified after this invoice was issued.' },
    }),
  };

  const service = createFinanceService({ adminClient });

  await assert.rejects(
    service.submitInvoicePayment({
      ambassadorId: AMB_ID,
      invoiceId: INV_ID,
      paymentMethod: 'bank_transfer',
      transactionReference: 'TX-9001',
      paidOn: '2026-11-30',
      fileName: 'slip.pdf',
      mimeType: 'application/pdf',
      fileBase64: PDF_BYTES.toString('base64'),
    }),
    (err) => err.status === 400 && /modified/i.test(err.message)
  );

  assert.equal(uploaded.length, 1);
  assert.deepEqual(removed, uploaded);
});

test('acknowledgeRevision & reviewPayment isolate email failures without rolling back financial commits', async () => {
  const rpcCalls = [];
  const adminClient = {
    rpc: async (fn, params) => {
      rpcCalls.push({ fn, params });
      if (fn === 'admin_acknowledge_team_revision') {
        return {
          data: {
            team_id: TEAM_ID,
            team_reference: 'T-001',
            revision_id: REV_ID,
            revision_number: 2,
            eligible_member_count: 5,
            unit_fee_pkr: 1500,
            total_liability_pkr: 7500,
            total_approved_paid_pkr: 4500,
            outstanding_balance_pkr: 3000,
            overpaid_credit_pkr: 0,
            voided_invoice_number: null,
            invoice: {
              id: INV_ID,
              invoice_number: 'INV-2026-0002',
              event_title: 'AI ML',
              member_count_snapshot: 5,
              unit_fee_pkr_snapshot: 1500,
              total_liability_snapshot_pkr: 7500,
              prior_approved_paid_pkr: 4500,
              amount_due_pkr: 3000,
            },
            ambassador: {
              id: AMB_ID,
              full_name: 'Ali',
              email: 'ali@example.edu.pk',
            },
          },
          error: null,
        };
      }
      if (fn === 'admin_review_finance_payment') {
        return {
          data: {
            payment_id: PAY_ID,
            decision: 'rejected',
            rejection_reason: 'Blurry screenshot',
            amount_pkr: 3000,
            transaction_reference: 'TX-123',
            invoice_id: INV_ID,
            invoice_number: 'INV-2026-0002',
            event_title: 'AI ML',
            team_id: TEAM_ID,
            team_reference: 'T-001',
            ambassador: { id: AMB_ID, full_name: 'Ali', email: 'ali@example.edu.pk' },
          },
          error: null,
        };
      }
      throw new Error(`Unexpected RPC ${fn}`);
    },
  };

  const brokenMailService = {
    send: async () => {
      throw new Error('Microsoft Graph temporarily unavailable');
    },
  };

  const financeEmails = createFinanceEmailService({
    adminClient,
    mailService: brokenMailService,
    audit: async () => {},
    appUrl: 'https://cite.example.edu.pk',
    financeAdminEmail: 'finance@cuiatd.edu.pk',
  });

  const service = createFinanceService({ adminClient, financeEmails });

  const ackResult = await service.acknowledgeRevision({
    admin: { id: ADMIN_ID, email: 'admin@cuiatd.edu.pk' },
    revisionId: REV_ID,
  });
  assert.equal(ackResult.outstanding_balance_pkr, 3000);
  assert.equal(ackResult.invoice.amount_due_pkr, 3000);
  assert.equal(ackResult.emailNotification.sent, false);
  assert.match(ackResult.emailNotification.error, /temporarily unavailable/);

  const rejectResult = await service.reviewPayment({
    admin: { id: ADMIN_ID, email: 'admin@cuiatd.edu.pk' },
    paymentId: PAY_ID,
    decision: 'rejected',
    rejectionReason: 'Blurry screenshot',
  });
  assert.equal(rejectResult.decision, 'rejected');
  assert.equal(rejectResult.emailNotification.sent, false);
});

test('downloadReceipt allows owning ambassador and admin, blocks other ambassadors', async () => {
  const adminClient = {
    from() {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: {
                id: PAY_ID,
                ambassador_id: AMB_ID,
                receipt_bucket: 'payment-receipts',
                receipt_path: `${AMB_ID}/${TEAM_ID}/${INV_ID}/file.png`,
                receipt_filename: 'slip.png',
                receipt_mime_type: 'image/png',
              },
              error: null,
            }),
          }),
        }),
      };
    },
    storage: {
      from() {
        return {
          download: async () => ({
            data: new Blob([PNG_BYTES]),
            error: null,
          }),
        };
      },
    },
  };

  const service = createFinanceService({ adminClient });

  await assert.rejects(
    service.downloadReceipt({
      paymentId: PAY_ID,
      actor: { type: 'ambassador', ambassadorId: OTHER_AMB_ID },
    }),
    (err) => err.status === 403
  );

  const ownerRes = await service.downloadReceipt({
    paymentId: PAY_ID,
    actor: { type: 'ambassador', ambassadorId: AMB_ID },
  });
  assert.equal(ownerRes.mimeType, 'image/png');
  assert.deepEqual(ownerRes.buffer, PNG_BYTES);

  const adminRes = await service.downloadReceipt({
    paymentId: PAY_ID,
    actor: { type: 'admin', adminId: ADMIN_ID },
  });
  assert.equal(adminRes.filename, 'slip.png');
});

test('retryFinanceNotification enforces idempotency unless force=true', async () => {
  let sentCount = 0;
  let existingDelivery = { id: 'del-1', status: 'sent' };

  const adminClient = {
    from(table) {
      if (table === 'email_deliveries') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({ data: existingDelivery, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'finance_invoices') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: INV_ID,
                  team_id: TEAM_ID,
                  revision_id: REV_ID,
                  ambassador_id: AMB_ID,
                  invoice_number: 'INV-2026-0001',
                  event_title: 'AI ML',
                  member_count_snapshot: 3,
                  unit_fee_pkr_snapshot: 1500,
                  total_liability_snapshot_pkr: 4500,
                  prior_approved_paid_pkr: 0,
                  amount_due_pkr: 4500,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: { id: AMB_ID, reference: 'T-001', revision_number: 1, full_name: 'Ali', email: 'ali@example.edu.pk' },
              error: null,
            }),
          }),
        }),
      };
    },
  };

  const financeEmails = createFinanceEmailService({
    adminClient,
    mailService: {
      send: async () => {
        sentCount += 1;
        return { deliveryId: `del-${sentCount + 1}`, provider: 'mock', mock: true };
      },
    },
    audit: async () => {},
  });

  const first = await financeEmails.retryFinanceNotification({
    relatedType: 'finance_invoice',
    relatedId: INV_ID,
    adminEmail: 'admin@cuiatd.edu.pk',
    force: false,
  });
  assert.equal(first.alreadySent, true);
  assert.equal(sentCount, 0);

  existingDelivery = null;
  const second = await financeEmails.retryFinanceNotification({
    relatedType: 'finance_invoice',
    relatedId: INV_ID,
    adminEmail: 'admin@cuiatd.edu.pk',
    force: false,
  });
  assert.equal(second.sent, true);
  assert.equal(sentCount, 1);
});
