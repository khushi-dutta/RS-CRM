import { Response } from 'express';

/**
 * What a caller may be told about an error. Unexpected error details are private.
 */
export function publicError(err: any): { status: number; code: string; message: string } {
  const status = Number(err?.statusCode || err?.status);
  if (status >= 400 && status < 600 && status !== 500) {
    return { status, code: err.code || 'ERROR', message: err.message };
  }
  if (err?.code === 'P2002') {
    return { status: 409, code: 'ALREADY_EXISTS', message: 'Another record already uses this value' };
  }
  if (err?.code === 'P2025') {
    return { status: 404, code: 'NOT_FOUND', message: 'This record was not found' };
  }
  if (err?.code === 'P2003') {
    return { status: 409, code: 'IN_USE', message: 'This record is linked to another one that is missing or still needs it' };
  }
  if (err?.name === 'PrismaClientValidationError' || err?.code === 'P2023') {
    return { status: 400, code: 'VALIDATION_ERROR', message: 'Some of the values sent are not valid' };
  }
  return { status: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on the server. Please try again later.' };
}

/** Keep operational counts without logging exceptions that may carry provider secrets or customer data. */
export function logServerError(err: any) {
  if (!err?.statusCode || err.statusCode >= 500) {
    const { status } = publicError(err);
    console.error('Request failed', { status });
  }
}

/** For controllers that answer with a plain error text. */
export function sendServerError(res: Response, err: any) {
  logServerError(err);
  const { status, message } = publicError(err);
  return res.status(status).json({ success: false, error: message });
}
