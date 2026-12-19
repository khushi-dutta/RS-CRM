import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/clients';
import { HttpError, assertNotCancelled, customerScope, findCustomerForUser, requireCustomerPermission } from '../utils/access';
import { closeDeal, previewDeal } from '../services/deal.service';
import { generateInvoicePDF, InvoiceLineItem } from '../services/invoice.service';
import { requireCompanyProfile } from '../services/settings.service';

/** Throws unless the user may see money and the invoice belongs to one of their customers. */
async function assertInvoiceAccess(user: any, id: string) {
  requireCustomerPermission(user, 'viewFinance');
  const invoice = await prisma.invoice.findFirst({ where: { id, customer: customerScope(user) }, select: { id: true } });
  if (!invoice) throw new HttpError(404, 'NOT_FOUND', 'Invoice not found');
}

// ─── Generate invoice for existing customer ───────────────────────────────────

export const generateInvoice = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { customerId } = req.params;
    const userId = (req as any).user.id;

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) return res.status(404).json({ success: false, error: { message: 'Customer not found' } });

    // Look up the most recent accepted proposal for this customer
    const existingInvoice = await prisma.invoice.findFirst({ where: { customerId }, orderBy: { createdAt: 'desc' } });
    if (existingInvoice) {
      return res.json({ success: true, data: existingInvoice });
    }

    return res.status(400).json({ success: false, error: { message: 'No invoice on record. Use the deal-close endpoint.' } });
  } catch (err) { next(err); }
};

// ─── Close deal (master endpoint) ─────────────────────────────────────────────

export const handleCloseDeal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { leadId, proposalId } = req.body;
    if (!leadId || !proposalId) {
      return res.status(400).json({ success: false, error: { message: 'leadId and proposalId required' } });
    }

    const result = await closeDeal((req as any).user, leadId, proposalId);
    res.status(201).json({ success: true, data: result });
  } catch (err) { next(err); }
};

// The exact invoice that closing the deal would create, without creating anything
export const handlePreviewDeal = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { leadId, proposalId } = req.body;
    if (!leadId || !proposalId) {
      return res.status(400).json({ success: false, error: { message: 'leadId and proposalId required' } });
    }
    res.json({ success: true, data: await previewDeal((req as any).user, leadId, proposalId) });
  } catch (err) { next(err); }
};

// ─── Get invoice ──────────────────────────────────────────────────────────────

export const getInvoice = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertInvoiceAccess((req as any).user, req.params.id);
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: { customer: { select: { id: true, name: true, phone: true, customerCode: true } } },
    });
    if (!invoice) return res.status(404).json({ success: false, error: { message: 'Invoice not found' } });
    res.json({ success: true, data: invoice });
  } catch (err) { next(err); }
};

// ─── Get all invoices for customer ────────────────────────────────────────────

export const getCustomerInvoices = async (req: Request, res: Response, next: NextFunction) => {
  try {
    requireCustomerPermission((req as any).user, 'viewFinance');
    await findCustomerForUser((req as any).user, req.params.customerId);
    const invoices = await prisma.invoice.findMany({
      where: { customerId: req.params.customerId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ success: true, data: invoices });
  } catch (err) { next(err); }
};

// ─── Send invoice (resend) ────────────────────────────────────────────────────

export const sendInvoice = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertInvoiceAccess((req as any).user, req.params.id);
    const invoice = await prisma.invoice.findUnique({
      where: { id: req.params.id },
      include: { customer: true },
    });
    if (!invoice) return res.status(404).json({ success: false, error: { message: 'Invoice not found' } });

    await assertNotCancelled(invoice.customerId);

    // Only a draft becomes SENT: an invoice that is paid, part-paid or overdue keeps that status
    await prisma.invoice.updateMany({ where: { id: invoice.id, status: 'DRAFT' }, data: { status: 'SENT' } });
    await prisma.invoice.update({ where: { id: invoice.id }, data: { sentAt: new Date() } });

    await prisma.timelineEvent.create({
      data: {
        customerId: invoice.customerId,
        eventType: 'INVOICE_SENT',
        description: `Invoice ${invoice.invoiceNumber} marked as sent (manual delivery — automated Email/WhatsApp delivery is coming soon)`,
        performedBy: (req as any).user.id,
      },
    });

    res.json({
      success: true,
      deliveryStatus: 'COMING_SOON',
      message: 'Invoice marked as sent. Automated email and WhatsApp delivery is coming soon — please download and share the PDF manually.',
    });
  } catch (err) { next(err); }
};

// ─── Download invoice PDF (stream) ────────────────────────────────────────────

export const downloadInvoicePDF = async (req: Request, res: Response, next: NextFunction) => {
  try {
    await assertInvoiceAccess((req as any).user, req.params.id);
    const [invoice, company] = await Promise.all([
      prisma.invoice.findUnique({
        where: { id: req.params.id },
        include: { customer: true },
      }),
      requireCompanyProfile(),
    ]);
    if (!invoice) return res.status(404).json({ success: false, error: { message: 'Invoice not found' } });

    const lineItems = (invoice.items as any[]).map((item: any) => ({
      description: item.description,
      hsn: item.hsn,
      qty: item.qty,
      unit: item.unit,
      rate: item.rate,
      gstPct: item.gstPct,
      amount: item.amount,
      gstAmount: item.gstAmount,
      total: item.total,
      isDeduction: item.isDeduction,
    })) as InvoiceLineItem[];

    const buffer = await generateInvoicePDF({
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.createdAt,
      companyName: company.name,
      companyAddress: company.address,
      companyGSTIN: company.gstin,
      companyPAN: company.pan,
      companyPhone: company.phone,
      companyEmail: company.email,
      upiId: company.upiId,
      bankName: company.bankName,
      accountNo: company.accountNo,
      ifsc: company.ifsc,
      customerName: invoice.customer.name,
      customerAddress: invoice.customer.address,
      customerPhone: invoice.customer.phone,
      customerEmail: invoice.customer.email || '',
      lineItems,
      subtotal: invoice.subtotal,
      totalGST: invoice.gst,
      subsidyDeduction: Math.max(0, invoice.subtotal + invoice.gst - invoice.totalAmount),
      netPayable: invoice.totalAmount,
    });

    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${invoice.invoiceNumber}.pdf"`,
      'Content-Length': buffer.length,
    }).send(buffer);
  } catch (err) { next(err); }
};
