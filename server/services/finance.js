import { randomUUID } from 'node:crypto';
import { isUuid } from '../lib/validation.js';
import { logger } from '../logger.js';
import { recordAdminAudit } from './audit.js';
import { financeEmailService } from './financeEmails.js';
import { supabaseAdmin } from './supabaseAdmin.js';

export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024; // 3 MB

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function createHttpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function mapRpcError(error, fallbackMessage) {
  const message = error?.message || fallbackMessage || 'Request failed.';
  const code = error?.code || '';

  if (code === '42501') return createHttpError(message, 403);
  if (code === '23505') return createHttpError(message, 409);
  if (code === '22023') return createHttpError(message, 400);

  return createHttpError(message, 400);
}

/**
 * Inspect actual binary file header bytes (magic numbers) to determine the true
 * file format. Never relies on file extensions or browser-supplied MIME alone.
 */
export function detectReceiptSignature(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  // PDF: %PDF-
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return { mimeType: 'application/pdf', ext: 'pdf' };
  }

  return null;
}

export function validateReceiptUpload({ fileName, mimeType, fileBase64 }) {
  const cleanName = String(fileName || 'receipt').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 140) || 'receipt';
  let rawBase64 = String(fileBase64 || '').trim();

  if (!rawBase64) {
    throw createHttpError('A payment receipt file is required.', 400);
  }

  const dataUrlMatch = rawBase64.match(/^data:([^;]+);base64,(.+)$/i);
  let declaredMime = String(mimeType || '').trim().toLowerCase();
  if (dataUrlMatch) {
    if (!declaredMime) declaredMime = dataUrlMatch[1].toLowerCase();
    rawBase64 = dataUrlMatch[2].trim();
  }

  rawBase64 = rawBase64.replace(/\s+/g, '');
  if (rawBase64.length % 4 !== 0 || !BASE64_PATTERN.test(rawBase64)) {
    throw createHttpError('Receipt payload is not valid base64.', 400);
  }

  const buffer = Buffer.from(rawBase64, 'base64');
  if (!buffer.length) {
    throw createHttpError('Receipt file is empty.', 400);
  }

  if (buffer.length > MAX_RECEIPT_BYTES) {
    throw createHttpError('Receipt file must be 3 MB or smaller.', 413);
  }

  const detected = detectReceiptSignature(buffer);
  if (!detected) {
    throw createHttpError(
      'Unsupported receipt file signature. Upload a valid JPEG, PNG, WEBP, or PDF file.',
      400
    );
  }

  if (declaredMime && declaredMime !== detected.mimeType) {
    throw createHttpError(
      `Receipt file content (${detected.mimeType}) does not match declared type (${declaredMime}).`,
      400
    );
  }

  return {
    buffer,
    mimeType: detected.mimeType,
    ext: detected.ext,
    sizeBytes: buffer.length,
    fileName: cleanName.replace(/\.[^.]+$/, '') + `.${detected.ext}`,
  };
}

export function sanitizePaymentAccounts(accounts) {
  if (!Array.isArray(accounts)) {
    throw createHttpError('Payment accounts must be a list.', 400);
  }
  if (accounts.length > 20) {
    throw createHttpError('A maximum of 20 payment accounts can be configured.', 400);
  }

  return accounts.map((entry, idx) => {
    const row = entry && typeof entry === 'object' ? entry : {};
    const paymentType = String(row.payment_type ?? row.paymentType ?? '').trim();
    const accountNumber = String(row.account_number ?? row.accountNumber ?? '').trim();
    const accountName = String(row.account_name ?? row.accountName ?? '').trim();
    const id = String(row.id || '').trim() || randomUUID();

    if (paymentType.length < 2 || paymentType.length > 80) {
      throw createHttpError(`Account #${idx + 1}: enter a valid payment type (2–80 characters).`, 400);
    }
    if (accountNumber.length < 3 || accountNumber.length > 80) {
      throw createHttpError(`Account #${idx + 1}: enter a valid account number / IBAN (3–80 characters).`, 400);
    }
    if (accountName.length < 2 || accountName.length > 120) {
      throw createHttpError(`Account #${idx + 1}: enter a valid account title / name (2–120 characters).`, 400);
    }

    return {
      id,
      payment_type: paymentType,
      account_number: accountNumber,
      account_name: accountName,
    };
  });
}

export function createFinanceService({
  adminClient = supabaseAdmin,
  financeEmails = financeEmailService,
  audit = recordAdminAudit,
  storageBucket = 'payment-receipts',
} = {}) {
  function requireClient() {
    if (!adminClient) {
      throw createHttpError('The backend Supabase admin client is not configured.', 503);
    }
    return adminClient;
  }

  async function callRpc(fnName, params = {}) {
    const client = requireClient();
    const { data, error } = await client.rpc(fnName, params);
    if (error) {
      throw mapRpcError(error);
    }
    return data;
  }

  async function loadPaymentAccounts() {
    try {
      const client = requireClient();
      const query = client.from('site_settings')?.select?.('payment_accounts')?.eq?.('id', 1);
      if (!query?.maybeSingle) return [];
      const { data, error } = await query.maybeSingle();
      if (error || !Array.isArray(data?.payment_accounts)) return [];
      return data.payment_accounts;
    } catch {
      return [];
    }
  }

  // ── Ambassador operations ──────────────────────────────────────────────────

  async function getAmbassadorTeams(ambassadorId) {
    if (!isUuid(ambassadorId)) throw createHttpError('Invalid ambassador id.', 400);
    const [result, paymentAccounts] = await Promise.all([
      callRpc('get_ambassador_finance_teams', { p_ambassador_id: ambassadorId }),
      loadPaymentAccounts(),
    ]);
    return { ...result, payment_accounts: paymentAccounts };
  }

  async function getAmbassadorDelegation(ambassadorId) {
    if (!isUuid(ambassadorId)) throw createHttpError('Invalid ambassador id.', 400);
    const [result, paymentAccounts] = await Promise.all([
      callRpc('get_ambassador_delegation_finance', { p_ambassador_id: ambassadorId }),
      loadPaymentAccounts(),
    ]);
    return { ...result, payment_accounts: paymentAccounts };
  }

  async function submitDelegationForFinance(ambassadorId) {
    if (!isUuid(ambassadorId)) throw createHttpError('Invalid ambassador id.', 400);
    return callRpc('ambassador_submit_delegation_for_finance', { p_ambassador_id: ambassadorId });
  }

  async function addTeamMember({ ambassadorId, teamId, member }) {
    if (!isUuid(teamId)) throw createHttpError('Invalid team id.', 400);
    return callRpc('ambassador_add_team_member', {
      p_ambassador_id: ambassadorId,
      p_team_id: teamId,
      p_member: member || {},
    });
  }

  async function updateTeamMember({ ambassadorId, teamId, memberId, member }) {
    if (!isUuid(teamId) || !isUuid(memberId)) throw createHttpError('Invalid team or member id.', 400);
    return callRpc('ambassador_update_team_member', {
      p_ambassador_id: ambassadorId,
      p_team_id: teamId,
      p_member_id: memberId,
      p_member: member || {},
    });
  }

  async function removeTeamMember({ ambassadorId, teamId, memberId }) {
    if (!isUuid(teamId) || !isUuid(memberId)) throw createHttpError('Invalid team or member id.', 400);
    return callRpc('ambassador_remove_team_member', {
      p_ambassador_id: ambassadorId,
      p_team_id: teamId,
      p_member_id: memberId,
    });
  }

  async function reviewTeamMember({ ambassadorId, teamId, memberId, decision }) {
    if (!isUuid(teamId) || !isUuid(memberId)) throw createHttpError('Invalid team or member id.', 400);
    return callRpc('ambassador_review_team_member', {
      p_ambassador_id: ambassadorId,
      p_team_id: teamId,
      p_member_id: memberId,
      p_decision: decision,
    });
  }

  async function submitTeamForFinance({ ambassadorId, teamId }) {
    if (!isUuid(teamId)) throw createHttpError('Invalid team id.', 400);
    return callRpc('ambassador_submit_team_for_finance', {
      p_ambassador_id: ambassadorId,
      p_team_id: teamId,
    });
  }

  async function submitInvoicePayment({
    ambassadorId,
    invoiceId,
    paymentMethod,
    transactionReference,
    paidOn,
    payerName,
    notes,
    fileName,
    mimeType,
    fileBase64,
  }) {
    if (!isUuid(ambassadorId)) throw createHttpError('Invalid ambassador id.', 400);
    if (!isUuid(invoiceId)) throw createHttpError('Invalid invoice id.', 400);

    const client = requireClient();
    const validatedFile = validateReceiptUpload({ fileName, mimeType, fileBase64 });

    // Pre-check invoice ownership & payable status before uploading bytes to storage.
    const { data: invoice, error: invError } = await client
      .from('finance_invoices')
      .select('id, team_id, ambassador_id, status')
      .eq('id', invoiceId)
      .maybeSingle();

    if (invError) throw createHttpError('Could not load invoice details.', 500);
    if (!invoice) throw createHttpError('Invoice not found.', 404);
    if (invoice.ambassador_id !== ambassadorId) {
      throw createHttpError('You are not authorized to submit a payment for this invoice.', 403);
    }
    if (invoice.status !== 'issued') {
      throw createHttpError(
        `This invoice is currently "${invoice.status}" and cannot accept a receipt.`,
        409
      );
    }

    const storagePath = `${ambassadorId}/${invoice.team_id || 'delegation'}/${invoice.id}/${randomUUID()}.${validatedFile.ext}`;
    const { error: uploadError } = await client.storage
      .from(storageBucket)
      .upload(storagePath, validatedFile.buffer, {
        contentType: validatedFile.mimeType,
        upsert: false,
      });

    if (uploadError) {
      logger.error('Receipt upload to storage failed', { error: uploadError.message, invoiceId });
      throw createHttpError('Could not store the payment receipt file.', 502);
    }

    let rpcResult;
    try {
      rpcResult = await callRpc('ambassador_submit_invoice_payment', {
        p_ambassador_id: ambassadorId,
        p_invoice_id: invoiceId,
        p_payment: {
          payment_method: paymentMethod,
          transaction_reference: transactionReference,
          paid_on: paidOn,
          payer_name: payerName || null,
          notes: notes || null,
          receipt_bucket: storageBucket,
          receipt_path: storagePath,
          receipt_filename: validatedFile.fileName,
          receipt_mime_type: validatedFile.mimeType,
          receipt_size_bytes: validatedFile.sizeBytes,
        },
      });
    } catch (rpcError) {
      // Prevent orphaned files in private storage if the DB transaction rejects.
      await client.storage.from(storageBucket).remove([storagePath]).catch((rmErr) => {
        logger.warn('Failed to roll back uploaded receipt after RPC error', {
          storagePath,
          error: rmErr?.message,
        });
      });
      throw rpcError;
    }

    const emailNotification = await financeEmails.sendReceiptSubmittedNotification(rpcResult);
    return { ...rpcResult, emailNotification };
  }

  // ── Admin operations ───────────────────────────────────────────────────────

  async function getAdminOverview() {
    const [result, paymentAccounts] = await Promise.all([
      callRpc('get_admin_finance_overview'),
      loadPaymentAccounts(),
    ]);
    return { ...result, payment_accounts: paymentAccounts };
  }

  async function getAdminRevisionDetail(revisionId) {
    if (!isUuid(revisionId)) throw createHttpError('Invalid revision id.', 400);
    return callRpc('get_admin_finance_revision_detail', { p_revision_id: revisionId });
  }

  async function getAdminDelegationOverview() {
    const [result, paymentAccounts] = await Promise.all([
      callRpc('get_admin_delegation_finance_overview'),
      loadPaymentAccounts(),
    ]);
    return { ...result, payment_accounts: paymentAccounts };
  }

  async function getAdminDelegationRevisionDetail(revisionId) {
    if (!isUuid(revisionId)) throw createHttpError('Invalid revision id.', 400);
    return callRpc('get_admin_delegation_revision_detail', { p_revision_id: revisionId });
  }

  async function acknowledgeDelegationRevision({ admin, revisionId, notes = null }) {
    if (!isUuid(revisionId)) throw createHttpError('Invalid revision id.', 400);

    const result = await callRpc('admin_acknowledge_delegation_revision', {
      p_admin_id: admin.id,
      p_admin_email: admin.email,
      p_revision_id: revisionId,
      p_notes: notes || null,
    });

    const emailNotification = await financeEmails.sendInvoiceIssuedNotification(result, {
      actorEmail: admin.email,
    });

    return { ...result, emailNotification };
  }

  async function setTeamManagementOpen({ admin, open }) {
    const client = requireClient();
    const nextOpen = Boolean(open);

    const { error } = await client
      .from('site_settings')
      .update({ team_management_open: nextOpen, updated_at: new Date().toISOString() })
      .eq('id', 1);

    if (error) throw createHttpError('Could not update team management setting.', 500);

    await audit({
      actorEmail: admin?.email,
      action: nextOpen ? 'TEAM_MANAGEMENT_OPENED' : 'TEAM_MANAGEMENT_CLOSED',
      entityType: 'site_settings',
      entityId: '1',
      details: { team_management_open: nextOpen },
    });

    return { team_management_open: nextOpen };
  }

  async function setPaymentAccounts({ admin, accounts }) {
    const client = requireClient();
    const cleanAccounts = sanitizePaymentAccounts(accounts);

    const { error } = await client
      .from('site_settings')
      .update({ payment_accounts: cleanAccounts, updated_at: new Date().toISOString() })
      .eq('id', 1);

    if (error) {
      if (error.code === '42703') {
        throw createHttpError(
          'Database column payment_accounts is missing. Run supabase/finance-payment-accounts.sql in Supabase SQL Editor.',
          500
        );
      }
      throw createHttpError('Could not update payment account details.', 500);
    }

    await audit({
      actorEmail: admin?.email,
      action: 'FINANCE_PAYMENT_ACCOUNTS_UPDATED',
      entityType: 'site_settings',
      entityId: '1',
      details: { account_count: cleanAccounts.length },
    });

    return { payment_accounts: cleanAccounts };
  }

  async function acknowledgeRevision({ admin, revisionId, notes = null }) {
    if (!isUuid(revisionId)) throw createHttpError('Invalid revision id.', 400);

    const result = await callRpc('admin_acknowledge_team_revision', {
      p_admin_id: admin.id,
      p_admin_email: admin.email,
      p_revision_id: revisionId,
      p_notes: notes || null,
    });

    const emailNotification = await financeEmails.sendInvoiceIssuedNotification(result, {
      actorEmail: admin.email,
    });

    return { ...result, emailNotification };
  }

  async function reviewPayment({ admin, paymentId, decision, rejectionReason = null }) {
    if (!isUuid(paymentId)) throw createHttpError('Invalid payment id.', 400);

    const result = await callRpc('admin_review_finance_payment', {
      p_admin_id: admin.id,
      p_admin_email: admin.email,
      p_payment_id: paymentId,
      p_decision: decision,
      p_rejection_reason: rejectionReason || null,
    });

    const emailNotification = await financeEmails.sendPaymentDecisionNotification(result, {
      actorEmail: admin.email,
    });

    return { ...result, emailNotification };
  }

  async function retryNotification({ admin, relatedType, relatedId, force = false }) {
    if (!isUuid(relatedId)) throw createHttpError('Invalid entity id.', 400);
    return financeEmails.retryFinanceNotification({
      relatedType,
      relatedId,
      adminEmail: admin?.email || null,
      force: Boolean(force),
    });
  }

  // ── Private receipt download (admin OR owning ambassador) ──────────────────

  async function downloadReceipt({ paymentId, actor }) {
    if (!isUuid(paymentId)) throw createHttpError('Invalid payment id.', 400);
    const client = requireClient();

    const { data: payment, error } = await client
      .from('finance_payments')
      .select('id, ambassador_id, receipt_bucket, receipt_path, receipt_filename, receipt_mime_type')
      .eq('id', paymentId)
      .maybeSingle();

    if (error) throw createHttpError('Could not load receipt metadata.', 500);
    if (!payment) throw createHttpError('Payment receipt not found.', 404);

    const isAuthorized =
      actor?.type === 'admin' ||
      (actor?.type === 'ambassador' && actor.ambassadorId === payment.ambassador_id);

    if (!isAuthorized) {
      throw createHttpError('You are not authorized to access this receipt.', 403);
    }

    const bucket = payment.receipt_bucket || storageBucket;
    const { data: fileBlob, error: downloadError } = await client.storage
      .from(bucket)
      .download(payment.receipt_path);

    if (downloadError || !fileBlob) {
      logger.error('Private receipt download failed', {
        paymentId,
        error: downloadError?.message,
      });
      throw createHttpError('Could not retrieve receipt file from private storage.', 502);
    }

    const arrayBuffer = await fileBlob.arrayBuffer();
    return {
      buffer: Buffer.from(arrayBuffer),
      mimeType: payment.receipt_mime_type,
      filename: payment.receipt_filename || 'receipt',
    };
  }

  return {
    getAmbassadorTeams,
    getAmbassadorDelegation,
    addTeamMember,
    updateTeamMember,
    removeTeamMember,
    reviewTeamMember,
    submitTeamForFinance,
    submitDelegationForFinance,
    submitInvoicePayment,
    getAdminOverview,
    getAdminRevisionDetail,
    getAdminDelegationOverview,
    getAdminDelegationRevisionDetail,
    setTeamManagementOpen,
    setPaymentAccounts,
    acknowledgeRevision,
    acknowledgeDelegationRevision,
    reviewPayment,
    retryNotification,
    downloadReceipt,
  };
}

export const financeService = createFinanceService();
