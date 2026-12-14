import fs from 'fs';
import { Readable } from 'stream';
import ExcelJS from 'exceljs';

export interface ParsedSpreadsheet {
  headers: string[];
  rows: Record<string, any>[];
}

function cellToPrimitive(value: any): any {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('text' in value) return value.text;
    if ('result' in value) return value.result;
    if (Array.isArray(value.richText)) return value.richText.map((r: any) => r.text).join('');
    if (value instanceof Date) return value.toISOString();
  }
  return value;
}

function worksheetToRows(worksheet: ExcelJS.Worksheet | undefined): ParsedSpreadsheet {
  if (!worksheet) return { headers: [], rows: [] };
  const headers: string[] = [];
  const rows: Record<string, any>[] = [];

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const values = (row.values as any[]).slice(1).map(cellToPrimitive);
    if (rowNumber === 1) {
      values.forEach((h, idx) => headers.push(String(h || `Column${idx + 1}`).trim()));
      return;
    }
    const record: Record<string, any> = {};
    let hasAnyValue = false;
    headers.forEach((header, idx) => {
      const val = values[idx] ?? '';
      if (val !== '') hasAnyValue = true;
      record[header] = val;
    });
    if (hasAnyValue) rows.push(record);
  });

  return { headers, rows };
}

function isCsvBuffer(buffer: Buffer, originalName?: string): boolean {
  if (originalName && /\.csv$/i.test(originalName)) return true;
  // XLSX files start with PK zip signature (0x50, 0x4B)
  return !(buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b);
}

/** Parses an uploaded .xlsx or .csv buffer into header names and row objects without SheetJS. */
export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  originalName?: string
): Promise<ParsedSpreadsheet> {
  const workbook = new ExcelJS.Workbook();
  if (isCsvBuffer(buffer, originalName)) {
    const worksheet = await workbook.csv.read(Readable.from(buffer));
    return worksheetToRows(worksheet);
  }
  await workbook.xlsx.load(buffer as any);
  return worksheetToRows(workbook.worksheets[0]);
}

/** Parses an .xlsx or .csv file on disk into row objects. */
export async function parseSpreadsheetFile(filePath: string): Promise<ParsedSpreadsheet> {
  const buffer = await fs.promises.readFile(filePath);
  return parseSpreadsheetBuffer(buffer, filePath);
}
