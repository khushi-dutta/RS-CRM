import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/clients';

// For work without a signed-in user. Repeats the whole transaction when a concurrent one interfered.
export async function serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      const e = error as { code?: string; meta?: { code?: string } } | null;
      const conflict = e?.code === 'P2034' || e?.code === 'P2002' || (e?.code === 'P2010' && ['40001','40P01'].includes(e.meta?.code ?? ''));
      if (!conflict || attempt === 6) throw error;
      await new Promise(resolve => setTimeout(resolve, attempt * 20 + Math.random() * 40));
    }
  }
}
