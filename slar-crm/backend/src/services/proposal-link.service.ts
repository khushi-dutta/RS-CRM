import crypto from 'crypto';
import { SolarProposal } from '@prisma/client';
import { prisma } from '../lib/clients';

/** Returns the proposal's customer link, keeping a link that was already shared while it is still valid. */
export async function ensurePublicLink(
  proposal: Pick<SolarProposal, 'id' | 'publicToken' | 'publicTokenExpiresAt'>,
  expiryDays = 30,
) {
  let token = proposal.publicToken;
  let expiresAt = proposal.publicTokenExpiresAt;

  if (!token || !expiresAt || expiresAt.getTime() <= Date.now()) {
    token = crypto.randomBytes(32).toString('base64url');
    expiresAt = new Date(Date.now() + expiryDays * 24 * 60 * 60 * 1000);
    await prisma.solarProposal.update({
      where: { id: proposal.id },
      data: { publicToken: token, publicTokenExpiresAt: expiresAt },
    });
  }

  return { publicUrl: `${process.env.FRONTEND_URL || ''}/proposal/view/${token}`, token, expiresAt };
}
