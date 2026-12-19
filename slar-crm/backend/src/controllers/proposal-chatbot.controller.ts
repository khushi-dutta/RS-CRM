import { NotificationType } from '@slar-crm/shared';
import { HttpError, assertNotCustomer, findProposalForUser } from '../utils/access';
import { splitAddress } from '../utils/lead';
import { markAccepted } from './proposal.controller';
import { getProposalTemplate } from './solar-config.controller';
import { getCompanyProfile } from '../services/settings.service';
import { sendNotification } from '../services/notification.service';
import { generateProposalPDF } from '../services/proposal-pdf.service';
import { ensurePublicLink } from '../services/proposal-link.service';
import { Request, Response, NextFunction } from 'express';
import { 
  handleChatbotMessage, 
  transcribeAudio 
} from '../services/proposal-chatbot.service';
import { prisma } from '../lib/clients';

// ─── Send Message ────────────────────────────────────────────────────────────

export async function sendChatbotMessage(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { proposalId, token, message, language, conversationHistory } = req.body;

    // Validate token
    const proposal = await prisma.solarProposal.findFirst({
      where: {
        id: proposalId,
        publicToken: token,
        publicTokenExpiresAt: {
          gte: new Date(),
        },
      },
    });

    if (!proposal) {
      return res.status(404).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Invalid or expired proposal link' },
      });
    }

    // Handle message
    const response = await handleChatbotMessage({
      proposalId,
      message,
      language: language || 'en',
      conversationHistory: conversationHistory || [],
    });

    // Log conversation for analytics
    await prisma.chatbotConversation.create({
      data: {
        proposalId,
        userMessage: message,
        botResponse: response.text,
        language,
        wasOutOfScope: response.suggestCallSalesperson,
      },
    });

    res.json({
      success: true,
      data: response,
    });
  } catch (error) {
    next(error);
  }
}

// ─── Transcribe Audio ────────────────────────────────────────────────────────

export async function transcribeAudioMessage(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { token, language } = req.body;
    const audioFile = req.file;

    if (!audioFile) {
      return res.status(400).json({
        success: false,
        error: { code: 'NO_AUDIO', message: 'No audio file provided' },
      });
    }

    // Validate token
    const proposal = await prisma.solarProposal.findFirst({
      where: {
        publicToken: token,
        publicTokenExpiresAt: {
          gte: new Date(),
        },
      },
    });

    if (!proposal) {
      return res.status(404).json({
        success: false,
        error: { code: 'INVALID_TOKEN', message: 'Invalid or expired proposal link' },
      });
    }

    // Transcribe audio
    const text = await transcribeAudio(audioFile.buffer, language || 'en');

    res.json({
      success: true,
      data: { text },
    });
  } catch (error) {
    next(error);
  }
}

// ─── Generate Public Link ────────────────────────────────────────────────────

export async function generatePublicLink(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const days = Number(req.body.expiryDays ?? 30);
    if (!Number.isInteger(days) || days < 1 || days > 365) {
      throw new HttpError(400, 'VALIDATION_ERROR', 'expiryDays must be between 1 and 365');
    }
    const proposal = await findProposalForUser((req as any).user, req.params.id);
    res.json({ success: true, data: await ensurePublicLink(proposal, days) });
  } catch (error) {
    next(error);
  }
}

// ─── Get Public Proposal ─────────────────────────────────────────────────────

const DAY = 24 * 60 * 60 * 1000;
const person = { select: { name: true, address: true, city: true, phone: true } };

/** The proposal behind a customer's link, with the date its price ends. */
async function findByToken(token: string) {
  const [proposal, template] = await Promise.all([
    prisma.solarProposal.findFirst({
      where: { publicToken: token, publicTokenExpiresAt: { gte: new Date() } },
      include: {
        customer: person,
        lead: { select: { ...person.select, leadCode: true, assignedSalesperson: true } },
        creator: { select: { name: true, phone: true, email: true } },
      },
    }),
    getProposalTemplate(),
  ]);
  if (!proposal) throw new HttpError(404, 'NOT_FOUND', 'Proposal not found or expired');
  const validUntil = new Date((proposal.sentAt ?? proposal.createdAt).getTime() + template.validityDays * DAY);
  return { proposal, template, validUntil };
}

/** Why the customer cannot accept this proposal now, or null when they can. */
function acceptProblem(proposal: { status: string; customer: unknown }, validUntil: Date): string | null {
  if (proposal.status === 'SUPERSEDED') return 'This proposal was replaced by a newer version';
  if (proposal.status === 'ACCEPTED') return 'This proposal is already accepted';
  if (proposal.customer || proposal.status !== 'SENT') return 'This proposal can no longer be accepted online. Please contact your solar consultant';
  if (validUntil < new Date()) return 'The price in this proposal has expired. Please ask your solar consultant for a new one';
  return null;
}

export async function getPublicProposal(req: Request, res: Response, next: NextFunction) {
  try {
    const { proposal, template, validUntil } = await findByToken(req.params.token);

    const [company, newer] = await Promise.all([
      getCompanyProfile(),
      proposal.status === 'SUPERSEDED'
        ? prisma.solarProposal.findFirst({
            where: { leadId: proposal.leadId, status: { in: ['SENT', 'ACCEPTED'] }, publicTokenExpiresAt: { gte: new Date() } },
            orderBy: { versionNumber: 'desc' },
            select: { publicToken: true },
          })
        : null,
      prisma.solarProposal.update({
        where: { id: proposal.id },
        data: { viewCount: { increment: 1 }, lastViewedAt: new Date() },
      }),
    ]);

    res.json({
      success: true,
      data: {
        ...proposal,
        company: { name: company.name, phone: company.phone, email: company.email, logoDataUrl: company.logoDataUrl },
        tagline: template.companyTagline,
        warranty: template.warrantyText.split(/[|\n]/).map((line) => line.trim()).filter(Boolean),
        terms: template.termsText,
        footerText: template.footerText,
        validUntil,
        canAccept: !acceptProblem(proposal, validUntil),
        newerToken: newer?.publicToken ?? null,
      },
    });
  } catch (error) {
    next(error);
  }
}

// ─── Accept or download from the customer's link ─────────────────────────────

export async function acceptPublicProposal(req: Request, res: Response, next: NextFunction) {
  try {
    const { proposal, validUntil } = await findByToken(req.params.token);
    const problem = acceptProblem(proposal, validUntil);
    if (problem) throw new HttpError(409, 'NOT_ACCEPTABLE', problem);
    await assertNotCustomer(proposal.leadId);

    await markAccepted(proposal, proposal.createdBy, `Customer accepted proposal v${proposal.versionNumber} on the proposal page. Ready to close the deal`);
    await sendNotification({
      userId: proposal.lead.assignedSalesperson,
      type: NotificationType.PROPOSAL_ACCEPTED,
      title: 'Proposal accepted',
      message: `${proposal.lead.name} (${proposal.lead.leadCode}) accepted proposal v${proposal.versionNumber} online. You can close the deal.`,
      entityType: 'LEAD',
      entityId: proposal.leadId,
      channels: ['IN_APP'],
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
}

export async function downloadPublicProposal(req: Request, res: Response, next: NextFunction) {
  try {
    const { proposal } = await findByToken(req.params.token);
    const place = [splitAddress(proposal.lead.address).address, proposal.lead.city].filter(Boolean).join(', ');
    const buffer = await generateProposalPDF(proposal, await getCompanyProfile(), place);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Proposal-${proposal.lead.leadCode}-v${proposal.versionNumber}.pdf"`,
      'Content-Length': buffer.length,
    }).send(buffer);
  } catch (error) {
    next(error);
  }
}

// ─── Get Chatbot Analytics ───────────────────────────────────────────────────

export async function getChatbotAnalytics(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const { id: proposalId } = await findProposalForUser((req as any).user, req.params.id);

    const conversations = await prisma.chatbotConversation.findMany({
      where: { proposalId },
      orderBy: { createdAt: 'desc' },
    });

    const totalMessages = conversations.length;
    const outOfScopeCount = conversations.filter(c => c.wasOutOfScope).length;
    const languages = [...new Set(conversations.map(c => c.language))];

    res.json({
      success: true,
      data: {
        totalMessages,
        outOfScopeCount,
        outOfScopePercentage: totalMessages > 0 ? (outOfScopeCount / totalMessages) * 100 : 0,
        languages,
        conversations: conversations.slice(0, 50), // Last 50 conversations
      },
    });
  } catch (error) {
    next(error);
  }
}

