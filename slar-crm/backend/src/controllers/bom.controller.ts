import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { findCustomerForUser } from '../utils/access';

export const getBOM = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { customerId } = req.params;
    await findCustomerForUser(req.user!, customerId);
    const items = await prisma.bOMItem.findMany({ where: { customerId }, orderBy: { itemName: 'asc' } });
    const stock = await prisma.stockItem.findMany({ where: { sku: { in: items.map((i) => i.sku) } } });
    const quantities = new Map(stock.map((s) => [s.sku, s.quantity]));
    res.json({ success: true, data: items.map((i) => ({ ...i, availableQty: quantities.get(i.sku) ?? 0 })) });
  } catch (err) { next(err); }
};
