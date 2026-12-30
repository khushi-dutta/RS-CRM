import { Request, Response, NextFunction } from 'express';
import winston from 'winston';

export const requestLog = winston.createLogger({
  format: winston.format.json(),
  silent: process.env.NODE_ENV === 'test',
  transports: [new winston.transports.Console()],
});

export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const path = req.route?.path;
    requestLog.info('HTTP request', {
      method: req.method,
      route: typeof path === 'string' ? path : 'UNMATCHED',
      status: res.statusCode,
      durationMs: duration,
    });
  });
  next();
};
