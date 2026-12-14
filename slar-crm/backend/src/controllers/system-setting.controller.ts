import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { AuthenticatedRequest } from '../middlewares/auth';

export const getSetting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { key } = req.params;
    if (key.startsWith('USER_SEC_')) {
      return res.status(404).json({ success: false, message: 'Setting not found' });
    }

    const setting = await prisma.systemSetting.findUnique({
      where: { key }
    });

    if (!setting) {
      return res.status(404).json({ success: false, message: 'Setting not found' });
    }

    res.json({ success: true, data: setting });
  } catch (err) {
    next(err);
  }
};

export const updateSetting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { key } = req.params;
    if (key.startsWith('USER_SEC_')) {
      return res.status(403).json({ success: false, message: 'Reserved setting key' });
    }

    const { value } = req.body;
    if (value === undefined || value === null) {
      return res.status(400).json({ success: false, message: 'Setting value is required' });
    }

    const userId = req.user?.id;
    const setting = await prisma.systemSetting.upsert({
      where: { key },
      update: { value: String(value), updatedBy: userId },
      create: { key, value: String(value), updatedBy: userId }
    });

    res.json({ success: true, data: setting });
  } catch (err) {
    next(err);
  }
};

export const getAllSettings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const settings = await prisma.systemSetting.findMany({
      where: {
        key: { not: { startsWith: 'USER_SEC_' } },
      },
    });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
};
