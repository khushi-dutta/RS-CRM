import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import {
  createStockItem as addStockItem, dispatchParts, getPipeline as loadPipeline, recordStockChange, stockScope,
  updateStockItem as changeStockItem,
} from '../services/fulfilment.service';

// ─── Stock ────────────────────────────────────────────────────────────────────

export const getStock = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.stockItem.findMany({ where: stockScope(req.user!), orderBy: { name: 'asc' } });
    res.json({
      success: true,
      data: items.map((item) => ({
        ...item,
        isLowStock: item.quantity <= item.lowStockThreshold,
        isOutOfStock: item.quantity <= 0,
      })),
    });
  } catch (err) { next(err); }
};

export const createStockItem = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.status(201).json({ success: true, data: await addStockItem(req.user!, req.body) });
  } catch (err) { next(err); }
};

export const updateStockItem = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await changeStockItem(req.user!, req.params.id, req.body) });
  } catch (err) { next(err); }
};

export const createTransaction = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await recordStockChange(req.user!, req.params.id, req.body) });
  } catch (err) { next(err); }
};

export const getTransactions = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const transactions = await prisma.stockTransaction.findMany({
      where: { stockItem: stockScope(req.user!) },
      include: {
        stockItem: { select: { name: true, sku: true, unit: true } },
        performer: { select: { name: true } },
        customer: { select: { id: true, name: true, customerCode: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
    res.json({ success: true, data: transactions });
  } catch (err) { next(err); }
};

// ─── Dispatch ─────────────────────────────────────────────────────────────────

export const getPipeline = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await loadPipeline(req.user!) });
  } catch (err) { next(err); }
};

export const dispatchCustomer = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await dispatchParts(req.user!, req.params.customerId) });
  } catch (err) { next(err); }
};

// ─── Alerts ───────────────────────────────────────────────────────────────────

export const getAlerts = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const items = await prisma.stockItem.findMany({ where: stockScope(req.user!) });
    const pipeline = await loadPipeline(req.user!);
    res.json({
      success: true,
      data: {
        belowThreshold: items.filter((i) => i.quantity > 0 && i.quantity <= i.lowStockThreshold),
        zeroStock: items.filter((i) => i.quantity <= 0),
        blockedCustomers: pipeline
          .filter((p) => p.blockedBy.length)
          .map((p) => ({ customer: p.customer, tracking: p.blockedBy.map((b) => ({ sku: b.sku, req: b.required, av: b.available })) })),
      },
    });
  } catch (err) { next(err); }
};
