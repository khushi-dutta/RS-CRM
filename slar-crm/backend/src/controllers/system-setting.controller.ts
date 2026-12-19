import { NextFunction, Response } from 'express';
import { prisma } from '../lib/clients';
import { UserRole } from '@slar-crm/shared';
import { AuthenticatedRequest } from '../middlewares/auth';
import { recordAudit } from '../utils/audit';

const PETROL_RATE_KEY = 'PETROL_RATE_PER_KM';
/** Everyone's screens need these. All other settings hold bank details and the like, for the main company's admin only. */
const PUBLIC_KEYS = [PETROL_RATE_KEY];
/** Written by the CRM itself: sign-in state of users and the record of a cancellation. */
const RESERVED_PREFIXES = ['USER_SEC_', 'CANCELLED_CUSTOMER_'];

const isReserved = (key: string) => RESERVED_PREFIXES.some((prefix) => key.startsWith(prefix));
const isMainAdmin = (req: AuthenticatedRequest) => req.user?.role === UserRole.ADMIN && !req.user.dealerId;

export const getSetting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { key } = req.params;
    if (isReserved(key) || !(PUBLIC_KEYS.includes(key) || isMainAdmin(req))) {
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
    if (isReserved(key)) {
      return res.status(403).json({ success: false, message: 'Reserved setting key' });
    }
    // The main company's accountant pays the petrol claims, so that role may also change the rate
    const isMainAccountant = req.user?.role === UserRole.ACCOUNTANT && !req.user.dealerId;
    if (!isMainAdmin(req) && !(isMainAccountant && key === PETROL_RATE_KEY)) {
      return res.status(403).json({ success: false, message: 'Only an admin of the main company can change this setting' });
    }

    const { value } = req.body;
    if (value === undefined || value === null) {
      return res.status(400).json({ success: false, message: 'Setting value is required' });
    }
    if (key === PETROL_RATE_KEY && !(String(value).trim() && Number(value) >= 0 && Number.isFinite(Number(value)))) {
      return res.status(400).json({ success: false, message: 'The petrol rate must be a number of 0 or more' });
    }

    const userId = req.user?.id;
    const setting = await prisma.systemSetting.upsert({
      where: { key },
      update: { value: String(value), updatedBy: userId },
      create: { key, value: String(value), updatedBy: userId }
    });
    await recordAudit(req, 'SETTING_CHANGED', `Setting ${key} changed`, { key });

    res.json({ success: true, data: setting });
  } catch (err) {
    next(err);
  }
};

export const getAllSettings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const settings = await prisma.systemSetting.findMany({
      where: {
        ...(isMainAdmin(req)
          ? { NOT: RESERVED_PREFIXES.map((prefix) => ({ key: { startsWith: prefix } })) }
          : { key: { in: PUBLIC_KEYS } }),
      },
    });
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
};
