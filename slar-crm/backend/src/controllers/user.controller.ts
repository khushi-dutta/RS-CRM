import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';
import { parsePageParams } from '../utils/access';

export const listUsers = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { role } = req.query;
    const { page, limit, skip } = parsePageParams(req.query, 200);
    const where: any = { isActive: true };
    const actor = req.user!;
    const leader = ['ADMIN', 'PROJECT_HEAD', 'DEALER_ADMIN', 'CALLING_STAFF'].includes(actor.role);

    if (role) where.role = role;
    // A dealer's people see their own company; the main company's staff see theirs, the admin sees all
    if (actor.dealerId) where.dealerId = actor.dealerId;
    else if (actor.role !== 'ADMIN' && actor.role !== 'PROJECT_HEAD') where.dealerId = null;

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          name: true,
          email: leader,
          phone: leader,
          role: true,
          dealerId: true,
          zoneId: true,
        },
        orderBy: { name: 'asc' },
        skip,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    res.json({ success: true, data: users, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (err: any) {
    next(err);
  }
};


export const updateUserPreferences = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { language } = req.body;
    const userId = req.user!.id;

    // Validate language
    if (language && !['en', 'hi'].includes(language)) {
      return res.status(400).json({
        success: false,
        error: { code: 'INVALID_LANGUAGE', message: 'Language must be either "en" or "hi"' },
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { language },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        language: true,
      },
    });

    res.json({ success: true, data: updatedUser });
  } catch (err: any) {
    next(err);
  }
};

export const getUserPreferences = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        language: true,
      },
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: { code: 'USER_NOT_FOUND', message: 'User not found' },
      });
    }

    res.json({ success: true, data: user });
  } catch (err: any) {
    next(err);
  }
};
