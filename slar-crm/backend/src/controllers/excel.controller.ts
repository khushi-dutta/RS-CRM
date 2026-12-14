import { Request, Response, NextFunction } from 'express';
import { parseSpreadsheetBuffer } from '../utils/spreadsheet';

export const parseExcel = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'No file uploaded' } });
    }

    const { headers, rows } = await parseSpreadsheetBuffer(req.file.buffer, req.file.originalname);

    if (headers.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'BAD_REQUEST', message: 'File appears to be empty' } });
    }

    const previewRows = rows.slice(0, 5);
    res.json({ success: true, data: { headers, previewRows, totalRows: rows.length, parsedData: rows } });
  } catch (err) {
    next(err);
  }
};
