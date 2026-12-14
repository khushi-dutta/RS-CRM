import { prisma } from '../lib/clients';
import { notifyOncePerDay } from './notification-generator.service';

export async function checkAndNotifyLowStock() {
  try {
    // Find items where current quantity is at or below threshold
    const lowStockItems = await prisma.$queryRaw<Array<{
      id: string;
      name: string;
      sku: string;
      quantity: number;
      unit: string;
      lowStockThreshold: number;
      dealerId: string | null;
    }>>`
      SELECT id, name, sku, quantity, unit, "lowStockThreshold", "dealerId"
      FROM "StockItem"
      WHERE quantity <= "lowStockThreshold"
    `;

    if (lowStockItems.length === 0) return;

    const byDealer = new Map<string, typeof lowStockItems>();
    for (const item of lowStockItems) {
      const key = item.dealerId ?? '__COMPANY__';
      const list = byDealer.get(key) || [];
      list.push(item);
      byDealer.set(key, list);
    }

    for (const [key, items] of byDealer.entries()) {
      const dealerId = key === '__COMPANY__' ? null : key;

      const warehouseStaff = await prisma.user.findMany({
        where: { role: 'WAREHOUSE', isActive: true, dealerId },
        select: { id: true },
      });

      const admins = await prisma.user.findMany({
        where: {
          role: dealerId ? { in: ['ADMIN', 'DEALER_ADMIN'] } : 'ADMIN',
          isActive: true,
          dealerId,
        },
        select: { id: true },
      });

      for (const staff of warehouseStaff) {
        for (const item of items) {
          await notifyOncePerDay({
            userId: staff.id,
            type: 'LOW_STOCK',
            title: 'Low Stock Alert',
            message: `Stock item "${item.name}" (SKU: ${item.sku}) is running low. Current: ${item.quantity} ${item.unit}, Threshold: ${item.lowStockThreshold} ${item.unit}`,
            entityType: 'STOCK_ITEM',
            entityId: item.id
          });
        }
      }

      for (const admin of admins) {
        await notifyOncePerDay({
          userId: admin.id,
          type: 'LOW_STOCK_SUMMARY',
          title: 'Low Stock Summary',
          message: `${items.length} item(s) are running low on stock. Please review inventory levels.`,
          entityType: 'STOCK',
          entityId: dealerId ?? 'summary'
        });
      }
    }

    console.log(`Sent low stock notifications for ${lowStockItems.length} items`);
  } catch (error) {
    console.error('Error checking low stock:', error);
  }
}
