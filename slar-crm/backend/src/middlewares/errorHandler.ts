import { Request, Response, NextFunction } from 'express';
import { logServerError, publicError } from '../utils/server-error';

export const errorHandler = (err: any, req: Request, res: Response, next: NextFunction) => {
  logServerError(err);
  if (res.headersSent) return next(err);

  const { status, code, message } = publicError(err);
  res.status(status).json({ success: false, error: { code, message } });
};
