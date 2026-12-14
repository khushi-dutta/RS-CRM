import { Response } from 'express';
import { prisma } from '../lib/clients';
import { parsePageParams } from '../utils/access';
import { AuthenticatedRequest } from '../middlewares/auth';
import { HttpError, customerScope, requireCustomerPermission } from '../utils/access';
import { parse } from 'json2csv';

/** Money is owed from the moment the deal is closed, also while the invoice is a draft that was not sent yet. */
const UNPAID = { status: { not: 'PAID' as const }, dueAmount: { gt: 0 } };

// --- ACCOUNTS ENDPOINTS ---

export const getSummary = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};

    const [totalRevRes, monthCollectedRes, overdues, avgDealRes, totalCust] = await Promise.all([
      // totalRevenue
      prisma.payment.aggregate({
        where: { customer: dealerFilter },
        _sum: { amount: true }
      }),
      // thisMonthCollected
      prisma.payment.aggregate({
        where: { 
          customer: dealerFilter,
          paymentDate: { gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } 
        },
        _sum: { amount: true }
      }),
      // overdue (remaining dueAmount, not whole invoice totalAmount)
      prisma.invoice.aggregate({
        where: { status: 'OVERDUE', dueAmount: { gt: 0 }, customer: dealerFilter },
        _sum: { dueAmount: true },
        _count: { id: true }
      }),
      // avgDealValue
      prisma.solarProposal.aggregate({
        where: { status: 'ACCEPTED', customer: dealerFilter },
        _avg: { totalCost: true }
      }),
      // totalCustomers
      prisma.customer.count({
        where: { ...dealerFilter }
      })
    ]);

    // calculate total outstanding using remaining dueAmount
    const pendingInvoices = await prisma.invoice.aggregate({
      where: { ...UNPAID, customer: dealerFilter },
      _sum: { dueAmount: true }
    });

    res.json({
      success: true,
      data: {
        totalRevenue: totalRevRes._sum?.amount || 0,
        thisMonthCollected: monthCollectedRes._sum?.amount || 0,
        totalOutstanding: pendingInvoices._sum?.dueAmount || 0,
        overdueCount: overdues._count.id || 0,
        overdueAmount: overdues._sum.dueAmount || 0,
        avgDealValue: avgDealRes._avg.totalCost || 0,
        totalCustomers: totalCust
      }
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const getReceivables = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};
    
    const invoices = await prisma.invoice.findMany({
      where: { ...UNPAID, customer: dealerFilter },
      include: { customer: true }
    });

    const now = new Date();
    const oneWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const oneMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    // An invoice marked overdue by hand can still have a later due date, so each one goes into the first group that fits
    const groupOf = (i: (typeof invoices)[number]) => {
      if (i.status === 'OVERDUE' || (i.dueDate && i.dueDate < now)) return 'overdue';
      if (!i.dueDate || i.dueDate > oneMonth) return 'future';
      return i.dueDate <= oneWeek ? 'dueThisWeek' : 'dueThisMonth';
    };
    const grouped: Record<ReturnType<typeof groupOf>, typeof invoices> = { overdue: [], dueThisWeek: [], dueThisMonth: [], future: [] };
    for (const invoice of invoices) grouped[groupOf(invoice)].push(invoice);

    res.json({ success: true, data: grouped });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const getMonthlyCollection = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};
    const oneYearAgo = new Date();
    oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

    const payments = await prisma.payment.findMany({
      where: { customer: dealerFilter, paymentDate: { gte: oneYearAgo } },
      select: { amount: true, paymentDate: true }
    });

    const monthlyMap = new Map();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    
    // Initialize exactly last 12 trailing months
    const curr = new Date(oneYearAgo);
    for (let i = 0; i < 12; i++) {
        curr.setMonth(curr.getMonth() + 1);
        const label = `${months[curr.getMonth()]} ${curr.getFullYear().toString().substring(2)}`;
        monthlyMap.set(label, 0);
    }

    for (const p of payments) {
      if (!p.paymentDate) continue;
      const d = new Date(p.paymentDate);
      const label = `${months[d.getMonth()]} ${d.getFullYear().toString().substring(2)}`;
      if (monthlyMap.has(label)) {
        monthlyMap.set(label, monthlyMap.get(label) + Number(p.amount));
      }
    }

    const data = Array.from(monthlyMap, ([month, collection]) => ({ month, collection }));
    res.json({ success: true, data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const getCustomerFinancials = async (req: AuthenticatedRequest, res: Response) => {
  try {
    requireCustomerPermission(req.user!, 'viewFinance');
    const { customerId } = req.params;
    const found = await prisma.customer.findFirst({
      where: { id: customerId, ...customerScope(req.user!) },
      include: {
        payments: { orderBy: { paymentDate: 'desc' } },
        invoices: { orderBy: { createdAt: 'desc' } }
      }
    });
    if (!found) return res.status(404).json({ success: false, error: 'Customer not found' });
    const { aadhaarNumber: _aadhaar, ...customer } = found;
    res.json({ success: true, data: customer });
  } catch (err: any) {
    if (err instanceof HttpError) return res.status(err.statusCode).json({ success: false, error: err.message });
    res.status(500).json({ success: false, error: err.message });
  }
};

// --- INVOICE ENDPOINTS ---

export const getInvoices = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};
    const { page, limit, skip } = parsePageParams(req.query, 100);
    const where = { customer: dealerFilter };
    const [invoices, total] = await Promise.all([
      prisma.invoice.findMany({
        where,
        include: { customer: { select: { id: true, name: true, customerCode: true, phone: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.invoice.count({ where }),
    ]);
    res.json({ success: true, data: invoices, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const updateInvoice = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};

    const existing = await prisma.invoice.findFirst({
      where: { id, customer: dealerFilter },
    });
    if (!existing) return res.status(404).json({ success: false, error: 'Invoice not found' });
    if (existing.status !== 'DRAFT') {
      return res.status(400).json({ success: false, error: 'Only DRAFT invoices can be updated' });
    }

    const { items, subtotal, gst, totalAmount, dueDate } = req.body;
    const allowedData: any = {};

    if (items !== undefined) {
      if (!Array.isArray(items)) {
        return res.status(400).json({ success: false, error: 'items must be an array' });
      }
      allowedData.items = items;
    }

    for (const [key, val] of Object.entries({ subtotal, gst, totalAmount })) {
      if (val !== undefined) {
        const n = Number(val);
        if (!Number.isFinite(n) || n < 0) {
          return res.status(400).json({ success: false, error: `${key} must be a non-negative number` });
        }
        allowedData[key] = n;
      }
    }

    if (allowedData.totalAmount !== undefined) {
      allowedData.dueAmount = Math.max(0, allowedData.totalAmount - existing.paidAmount);
    }

    if (dueDate !== undefined) {
      if (dueDate === null || dueDate === '') {
        allowedData.dueDate = null;
      } else {
        const parsed = new Date(dueDate);
        if (Number.isNaN(parsed.getTime())) {
          return res.status(400).json({ success: false, error: 'Invalid dueDate' });
        }
        allowedData.dueDate = parsed;
      }
    }

    if (Object.keys(allowedData).length === 0) {
      return res.status(400).json({ success: false, error: 'No valid updatable fields provided' });
    }

    const updated = await prisma.invoice.update({
      where: { id },
      data: allowedData,
    });
    res.json({ success: true, data: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const markInvoiceOverdue = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};

    const existing = await prisma.invoice.findFirst({
      where: { id, customer: dealerFilter },
    });
    if (!existing) return res.status(404).json({ success: false, error: 'Invoice not found' });
    if (existing.status === 'PAID') {
      return res.status(400).json({ success: false, error: 'Paid invoices cannot be marked overdue' });
    }

    const updated = await prisma.invoice.update({
      where: { id },
      data: { status: 'OVERDUE' }
    });
    res.json({ success: true, data: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

// --- PAYMENTS ENDPOINTS ---

export const getPaymentsReport = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};
    const { page, limit, skip } = parsePageParams(req.query, 100);
    const where = { customer: dealerFilter };
    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where,
        include: { customer: { select: { id: true, name: true, customerCode: true } } },
        orderBy: { paymentDate: 'desc' },
        skip,
        take: limit,
      }),
      prisma.payment.count({ where }),
    ]);
    res.json({ success: true, data: payments, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};

export const exportPayments = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const dealerFilter = req.user!.dealerId ? { dealerId: req.user!.dealerId } : {};
    const payments = await prisma.payment.findMany({
      where: { customer: dealerFilter },
      include: { customer: { select: { id: true, name: true, customerCode: true } } },
      orderBy: { paymentDate: 'desc' }
    });

    const flatRecords = payments.map(p => ({
      customer_name: p.customer.name,
      amount: p.amount,
      milestone: p.milestone,
      status: p.mode,
      date: p.paymentDate?.toISOString().split('T')[0],
      reference: p.transactionRef
    }));

    if (flatRecords.length === 0) {
      return res.status(400).json({ success: false, error: 'No data to export' });
    }

    const csv = parse(flatRecords);
    
    res.header('Content-Type', 'text/csv');
    res.attachment('payments_export.csv');
    res.send(csv);

  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
};
