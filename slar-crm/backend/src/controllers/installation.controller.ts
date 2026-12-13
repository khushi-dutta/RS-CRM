import { NextFunction, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/auth';
import { completeInstallation as finish, getInstallerCustomers, getInstallerRoute } from '../services/fulfilment.service';

export const getMyCustomers = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getInstallerCustomers(req.user!) });
  } catch (err) { next(err); }
};

export const getMyRoute = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await getInstallerRoute(req.user!) });
  } catch (err) { next(err); }
};

export const completeInstallation = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({ success: true, data: await finish(req.user!, req.params.customerId, req.body) });
  } catch (err) { next(err); }
};
