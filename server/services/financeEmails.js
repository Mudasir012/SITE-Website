import { config } from '../config.js';
import { logger } from '../logger.js';
import {
  buildInvoiceIssuedEmail,
  buildPaymentApprovedEmail,
  buildPaymentRejectedEmail,
  buildReceiptSubmittedEmail,
} from '../templates/financeEmails.js';
import { recordAdminAudit } from './audit.js';
import { emailService } from './email.js';
import { supabaseAdmin } from './supabaseAdmin.js';

/**
 * Finance email orchestration.
 *
 * All functions assume the underlying database mutation has ALREADY committed.
 * Email failures are caught, logged via emailService (into public.email_deliveries),
 * and surfaced as metadata so a mail outage never rolls back committed finance state.
 */
export function createFinanceEmailService({
  adminClient = supabaseAdmin,
  mailService = emailService,
  audit = recordAdminAudit,
  appUrl = config.appUrl,
  financeAdminEmail = config.financeAdminEmail,
} = {}) {
  const ambassadorPortalUrl = `${String(appUrl || '').replace(/\/+$/, '')}/ambassador`;
  const adminPortalUrl = `${String(appUrl || '').replace(/\/+$/, '')}/admin`;

  async function safeSend({ to, template, relatedType, relatedId, createdBy }) {
    if (!to) {
      return { sent: false, deliveryId: null, error: 'Recipient email is missing.' };
    }

    try {
      const result = await mailService.send({
        to,
        subject: template.subject,
        html: template.html,
        text: template.text,
        relatedType,
        relatedId: relatedId ? String(relatedId) : null,
        createdBy: createdBy || null,
      });

      return {
        sent: true,
        deliveryId: result?.deliveryId || null,
        provider: result?.provider || null,
        mock: Boolean(result?.mock),
      };
    } catch (error) {
      logger.warn('Finance notification email failed after DB commit', {
        relatedType,
        relatedId,
        recipient: to,
        error: error?.message,
      });

      return {
        sent: false,
        deliveryId: null,
        error: error?.message || 'Email delivery failed.',
      };
    }
  }

  async function sendInvoiceIssuedNotification(ackResult, { actorEmail = null } = {}) {
    if (!ackResult?.invoice) {
      return { sent: false, skipped: true, reason: 'No invoice was issued for this acknowledgement.' };
    }

    const inv = ackResult.invoice;
    const scope = ackResult.scope || inv.scope || 'team';
    const teamReference =
      ackResult.team_reference ||
      (scope === 'delegation' ? `${ackResult.university || ackResult.ambassador?.university || 'Campus'} Delegation` : '');
    const template = buildInvoiceIssuedEmail({
      ambassadorName: ackResult.ambassador?.full_name,
      scope,
      teamReference,
      eventTitle: inv.event_title,
      invoiceNumber: inv.invoice_number,
      revisionNumber: ackResult.revision_number,
      memberCount: inv.member_count_snapshot,
      unitFeePkr: inv.unit_fee_pkr_snapshot,
      feeBreakdown: inv.fee_breakdown_snapshot || null,
      totalLiabilityPkr: inv.total_liability_snapshot_pkr,
      priorPaidPkr: inv.prior_approved_paid_pkr,
      amountDuePkr: inv.amount_due_pkr,
      voidedInvoiceNumber: ackResult.voided_invoice_number || null,
      portalUrl: ambassadorPortalUrl,
    });

    return safeSend({
      to: ackResult.ambassador?.email,
      template,
      relatedType: 'finance_invoice',
      relatedId: inv.id,
      createdBy: actorEmail,
    });
  }

  async function sendReceiptSubmittedNotification(paymentResult) {
    const pay = paymentResult?.payment;
    if (!pay) {
      return { sent: false, skipped: true, reason: 'Missing payment payload.' };
    }

    const template = buildReceiptSubmittedEmail({
      ambassadorName: paymentResult.ambassador?.full_name,
      ambassadorEmail: paymentResult.ambassador?.email,
      university: paymentResult.ambassador?.university,
      teamReference: paymentResult.team_reference,
      eventTitle: paymentResult.event_title,
      invoiceNumber: paymentResult.invoice_number,
      amountPkr: pay.amount_pkr,
      paymentMethod: pay.payment_method,
      transactionReference: pay.transaction_reference,
      paidOn: pay.paid_on,
      adminUrl: adminPortalUrl,
    });

    return safeSend({
      to: financeAdminEmail,
      template,
      relatedType: 'finance_payment_submitted',
      relatedId: pay.id,
      createdBy: paymentResult.ambassador?.email || null,
    });
  }

  async function sendPaymentDecisionNotification(reviewResult, { actorEmail = null } = {}) {
    if (!reviewResult?.payment_id) {
      return { sent: false, skipped: true, reason: 'Missing payment review payload.' };
    }

    const isApproved = reviewResult.decision === 'approved';
    const template = isApproved
      ? buildPaymentApprovedEmail({
          ambassadorName: reviewResult.ambassador?.full_name,
          teamReference: reviewResult.team_reference,
          eventTitle: reviewResult.event_title,
          invoiceNumber: reviewResult.invoice_number,
          amountPkr: reviewResult.amount_pkr,
          transactionReference: reviewResult.transaction_reference,
          totalLiabilityPkr: reviewResult.total_liability_pkr,
          totalApprovedPaidPkr: reviewResult.total_approved_paid_pkr,
          outstandingBalancePkr: reviewResult.outstanding_balance_pkr,
          portalUrl: ambassadorPortalUrl,
        })
      : buildPaymentRejectedEmail({
          ambassadorName: reviewResult.ambassador?.full_name,
          teamReference: reviewResult.team_reference,
          eventTitle: reviewResult.event_title,
          invoiceNumber: reviewResult.invoice_number,
          amountPkr: reviewResult.amount_pkr,
          transactionReference: reviewResult.transaction_reference,
          rejectionReason: reviewResult.rejection_reason,
          portalUrl: ambassadorPortalUrl,
        });

    return safeSend({
      to: reviewResult.ambassador?.email,
      template,
      relatedType: isApproved ? 'finance_payment_approved' : 'finance_payment_rejected',
      relatedId: reviewResult.payment_id,
      createdBy: actorEmail,
    });
  }

  async function retryFinanceNotification({ relatedType, relatedId, adminEmail = null, force = false }) {
    if (!adminClient) {
      throw new Error('The backend Supabase admin client is not configured.');
    }

    const allowedTypes = new Set([
      'finance_invoice',
      'finance_payment_submitted',
      'finance_payment_approved',
      'finance_payment_rejected',
    ]);

    if (!allowedTypes.has(relatedType)) {
      const err = new Error('Unsupported finance notification type.');
      err.status = 400;
      throw err;
    }

    if (!force) {
      const { data: existing } = await adminClient
        .from('email_deliveries')
        .select('id, status')
        .eq('related_type', relatedType)
        .eq('related_id', String(relatedId))
        .in('status', ['sent', 'submitted', 'captured'])
        .limit(1)
        .maybeSingle();

      if (existing) {
        return {
          sent: true,
          alreadySent: true,
          deliveryId: existing.id,
        };
      }
    }

    let outcome;

    if (relatedType === 'finance_invoice') {
      const { data: invoice } = await adminClient
        .from('finance_invoices')
        .select('*')
        .eq('id', relatedId)
        .maybeSingle();

      if (!invoice) {
        const err = new Error('Invoice not found.');
        err.status = 404;
        throw err;
      }

      const isDelegation = invoice.scope === 'delegation';
      const [{ data: team }, { data: teamRev }, { data: delRev }, { data: amb }] = await Promise.all([
        invoice.team_id
          ? adminClient.from('teams').select('id, reference').eq('id', invoice.team_id).maybeSingle()
          : Promise.resolve({ data: null }),
        invoice.revision_id
          ? adminClient.from('team_revisions').select('id, revision_number').eq('id', invoice.revision_id).maybeSingle()
          : Promise.resolve({ data: null }),
        invoice.delegation_revision_id
          ? adminClient.from('delegation_revisions').select('id, revision_number').eq('id', invoice.delegation_revision_id).maybeSingle()
          : Promise.resolve({ data: null }),
        adminClient.from('ambassadors').select('id, full_name, email, university').eq('id', invoice.ambassador_id).maybeSingle(),
      ]);

      outcome = await sendInvoiceIssuedNotification(
        {
          scope: invoice.scope || 'team',
          university: amb?.university || '',
          team_reference: team?.reference || (isDelegation ? `${amb?.university || 'Campus'} Delegation` : ''),
          revision_number: (isDelegation ? delRev?.revision_number : teamRev?.revision_number) || 1,
          invoice,
          ambassador: amb,
        },
        { actorEmail: adminEmail }
      );
    } else {
      const { data: payment } = await adminClient
        .from('finance_payments')
        .select('*')
        .eq('id', relatedId)
        .maybeSingle();

      if (!payment) {
        const err = new Error('Payment not found.');
        err.status = 404;
        throw err;
      }

      const { data: invoice } = await adminClient
        .from('finance_invoices')
        .select('*')
        .eq('id', payment.invoice_id)
        .maybeSingle();

      const isDelegation = invoice?.scope === 'delegation' || !payment.team_id;
      const [{ data: team }, { data: amb }, { data: teamAccount }, { data: delAccount }] = await Promise.all([
        payment.team_id
          ? adminClient.from('teams').select('id, reference').eq('id', payment.team_id).maybeSingle()
          : Promise.resolve({ data: null }),
        adminClient.from('ambassadors').select('id, full_name, email, university').eq('id', payment.ambassador_id).maybeSingle(),
        payment.team_id
          ? adminClient.from('team_finance_accounts').select('*').eq('team_id', payment.team_id).maybeSingle()
          : Promise.resolve({ data: null }),
        isDelegation
          ? adminClient.from('delegation_finance_accounts').select('*').eq('ambassador_id', payment.ambassador_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ]);

      const resolvedReference = team?.reference || (isDelegation ? `${amb?.university || 'Campus'} Delegation` : '');
      const account = isDelegation ? delAccount : teamAccount;

      if (relatedType === 'finance_payment_submitted') {
        outcome = await sendReceiptSubmittedNotification({
          payment,
          invoice_number: invoice?.invoice_number,
          event_title: invoice?.event_title,
          team_reference: resolvedReference,
          ambassador: amb,
        });
      } else {
        const expectedDecision = relatedType === 'finance_payment_approved' ? 'approved' : 'rejected';
        if (payment.status !== expectedDecision) {
          const err = new Error(`Payment status is "${payment.status}", not "${expectedDecision}".`);
          err.status = 409;
          throw err;
        }

        outcome = await sendPaymentDecisionNotification(
          {
            payment_id: payment.id,
            decision: payment.status,
            rejection_reason: payment.rejection_reason,
            amount_pkr: payment.amount_pkr,
            transaction_reference: payment.transaction_reference,
            invoice_id: invoice?.id,
            invoice_number: invoice?.invoice_number,
            event_title: invoice?.event_title,
            team_id: team?.id || null,
            team_reference: resolvedReference,
            total_liability_pkr: account?.current_liability_pkr || 0,
            total_approved_paid_pkr: account?.total_approved_paid_pkr || 0,
            outstanding_balance_pkr: account?.outstanding_balance_pkr || 0,
            ambassador: amb,
          },
          { actorEmail: adminEmail }
        );
      }
    }

    await audit({
      actorEmail: adminEmail,
      action: 'RETRY_FINANCE_EMAIL',
      entityType: 'finance_email',
      entityId: String(relatedId),
      details: { relatedType, sent: Boolean(outcome?.sent), deliveryId: outcome?.deliveryId || null },
    });

    return outcome;
  }

  return {
    sendInvoiceIssuedNotification,
    sendReceiptSubmittedNotification,
    sendPaymentDecisionNotification,
    retryFinanceNotification,
  };
}

export const financeEmailService = createFinanceEmailService();
