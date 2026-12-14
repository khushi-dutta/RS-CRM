import { prisma } from '../lib/clients';

/** Marks unpaid invoices past their dueDate as OVERDUE, also those nobody marked as sent. */
export async function markOverdueInvoicesDaily(now: Date = new Date()): Promise<number> {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);

  const result = await prisma.invoice.updateMany({
    where: {
      status: { in: ['DRAFT', 'SENT', 'PARTIAL'] },
      dueDate: { lt: startOfToday },
      dueAmount: { gt: 0 },
    },
    data: { status: 'OVERDUE' },
  });

  return result.count;
}
