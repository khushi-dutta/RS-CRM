import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { recordRefund as saveRefund, syncCompletion } from '../services/fulfilment.service';
import { HttpError, assertNotCancelled, findCustomerForUser, requireCustomerPermission } from '../utils/access';

// ─── List payments for customer ───────────────────────────────────────────────

export const getCustomerPayments = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    requireCustomerPermission(user, 'viewFinance');
    await findCustomerForUser(user, req.params.customerId);
    const payments = await prisma.payment.findMany({
      where: { customerId: req.params.customerId },
      orderBy: { paymentDate: 'desc' },
      include: { recorder: { select: { name: true } } },
    });
    res.json({ success: true, data: payments });
  } catch (err) { next(err); }
};

// ─── Record a payment ─────────────────────────────────────────────────────────

export const recordPayment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const { customerId, invoiceId, mode, transactionRef, milestone, notes } = req.body;
    const amount = Math.round(Number(req.body.amount) * 100) / 100;
    const paymentDate = req.body.paymentDate ? new Date(req.body.paymentDate) : new Date();

    requireCustomerPermission(user, 'recordPayment');
    const customer = await findCustomerForUser(user, customerId);
    if (paymentDate > new Date()) throw new HttpError(400, 'FUTURE_DATE', 'The payment date cannot be in the future');
    const amountText = `₹${amount.toLocaleString('en-IN')}`;

    const payment = await prisma.$transaction(async (tx) => {
      await assertNotCancelled(customerId, tx);
      // Checking the balance inside the update means two payments sent at once cannot both use the same balance
      const { count } = await tx.invoice.updateMany({
        where: { id: invoiceId, customerId, dueAmount: { gte: amount } },
        data: { paidAmount: { increment: amount }, dueAmount: { decrement: amount } },
      });
      if (!count) {
        const invoice = await tx.invoice.findFirst({ where: { id: invoiceId, customerId } });
        if (!invoice) throw new HttpError(404, 'INVOICE_NOT_FOUND', 'Invoice not found for this customer');
        throw new HttpError(409, 'EXCEEDS_BALANCE', `Only ₹${invoice.dueAmount.toLocaleString('en-IN')} is still due on ${invoice.invoiceNumber}`);
      }
      const invoice = await tx.invoice.findUnique({ where: { id: invoiceId } });
      await tx.invoice.update({
        where: { id: invoiceId },
        data: { status: invoice!.dueAmount < 0.01 ? 'PAID' : 'PARTIAL' },
      });

      const created = await tx.payment.create({
        data: {
          customerId, invoiceId, amount, paymentDate, mode, milestone,
          transactionRef: transactionRef || null,
          recordedBy: user.id,
          notes: notes || null,
        },
      });

      await tx.timelineEvent.create({
        data: {
          customerId,
          eventType: 'PAYMENT_RECEIVED',
          description: `Payment of ${amountText} received via ${mode} (${milestone.replace(/_/g, ' ').toLowerCase()})${transactionRef ? `, ref ${transactionRef}` : ''}`,
          performedBy: user.id,
        },
      });

      const recipients = await tx.user.findMany({
        where: {
          role: { in: ['ACCOUNTANT', 'PROJECT_HEAD', 'ADMIN'] },
          isActive: true,
          id: { not: user.id },
          OR: [{ dealerId: null }, ...(customer.dealerId ? [{ dealerId: customer.dealerId }] : [])],
        },
        select: { id: true },
      });
      if (recipients.length) {
        await tx.notification.createMany({
          data: recipients.map((u) => ({
            userId: u.id,
            type: 'PAYMENT_RECEIVED',
            title: 'Payment Received',
            message: `${amountText} received from ${customer.name} (${customer.customerCode})`,
            entityType: 'CUSTOMER',
            entityId: customerId,
          })),
        });
      }
      await syncCompletion(tx, customerId, user.id);
      return created;
    });

    res.status(201).json({ success: true, data: payment });
  } catch (err) { next(err); }
};

// ─── Pay money back to a cancelled customer ───────────────────────────────────

export const recordRefund = async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await saveRefund((req as any).user, req.body) });
  } catch (err) { next(err); }
};

// ─── Edit a payment (admin / accountant only) ─────────────────────────────────

export const updatePayment = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const user = (req as any).user;
    const { id } = req.params;
    const { mode, transactionRef, notes, milestone } = req.body;

    const found = await prisma.payment.findUnique({ where: { id } });
    if (!found) throw new HttpError(404, 'NOT_FOUND', 'Payment not found');
    await findCustomerForUser(user, found.customerId);
    const amount = req.body.amount === undefined ? undefined : Math.round(Number(req.body.amount) * 100) / 100;
    if (amount !== undefined && !(amount > 0)) throw new HttpError(400, 'VALIDATION_ERROR', 'Amount must be greater than 0');
    if (amount !== undefined && found.amount < 0) throw new HttpError(409, 'IS_REFUND', 'The amount of a refund cannot be changed');

    const updated = await prisma.$transaction(async (tx) => {
      // The invoice is locked first, then the payment is read again, so two corrections at once add up
      if (found.invoiceId) await tx.invoice.update({ where: { id: found.invoiceId }, data: { paidAmount: { increment: 0 } } });
      const existing = (await tx.payment.findUnique({ where: { id } }))!;
      const payment = await tx.payment.update({
        where: { id },
        data: { amount, mode, transactionRef, notes, milestone },
      });

      const diff = payment.amount - existing.amount;
      if (diff && existing.invoiceId) {
        const { count } = await tx.invoice.updateMany({
          where: { id: existing.invoiceId, dueAmount: { gte: diff } },
          data: { paidAmount: { increment: diff }, dueAmount: { decrement: diff } },
        });
        if (!count) throw new HttpError(409, 'EXCEEDS_BALANCE', 'This is more than the balance due on the invoice');
        const invoice = (await tx.invoice.findUnique({ where: { id: existing.invoiceId } }))!;
        await tx.invoice.update({
          where: { id: invoice.id },
          data: { status: invoice.dueAmount < 0.01 ? 'PAID' : invoice.paidAmount < 0.01 ? 'SENT' : 'PARTIAL' },
        });
        await syncCompletion(tx, existing.customerId, user.id);
      }
      return payment;
    });

    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
};
