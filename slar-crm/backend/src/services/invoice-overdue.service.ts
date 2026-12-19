import { prisma } from '../lib/clients';
import { cancelledCustomerIds } from '../utils/access';
import { startOfIndiaDay } from '../utils/india-time';

/** Marks unpaid invoices past their dueDate as OVERDUE, also those nobody marked as sent. */
export async function markOverdueInvoicesDaily(now: Date = new Date()): Promise<number> {
  // An invoice is late from the India day after its due date
  const startOfToday = startOfIndiaDay(now);

  const result = await prisma.invoice.updateMany({
    where: {
      status: { in: ['DRAFT', 'SENT', 'PARTIAL'] },
      dueDate: { lt: startOfToday },
      dueAmount: { gt: 0 },
      customerId: { notIn: await cancelledCustomerIds() },
    },
    data: { status: 'OVERDUE' },
  });

  return result.count;
}
