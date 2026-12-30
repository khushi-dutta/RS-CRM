import { Readable } from 'node:stream';
import { dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import ExcelJS from 'exceljs';
import { parseSpreadsheetBuffer } from '../utils/spreadsheet';

async function fixtureWorkbook() {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Synthetic fixture');
  sheet.addRow(['Item', 'Quantity']);
  sheet.addRow(['Synthetic panel', 10]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

test('ExcelJS loads the approved patched extractor', () => {
  const excelPath = require.resolve('exceljs/package.json');
  const extractor = require.resolve('unzipper/package.json', { paths: [dirname(excelPath)] });
  expect(JSON.parse(readFileSync(extractor, 'utf8')).version).toBe('0.12.5');
});

test('round-trips an XLSX through the existing in-memory CRM importer', async () => {
  const data = await fixtureWorkbook();
  await expect(parseSpreadsheetBuffer(data, 'synthetic.xlsx')).resolves.toEqual({
    headers: ['Item', 'Quantity'],
    rows: [{ Item: 'Synthetic panel', Quantity: 10 }],
  });
});

test('the scoped unzipper resolution preserves ExcelJS streaming input', async () => {
  const workbook = new ExcelJS.stream.xlsx.WorkbookReader(Readable.from([await fixtureWorkbook()]), {
    worksheets: 'emit', sharedStrings: 'cache',
  });
  const rows: unknown[] = [];
  for await (const worksheet of workbook) {
    for await (const row of worksheet) rows.push([row.getCell(1).value, row.getCell(2).value]);
  }
  expect(rows).toEqual([['Item', 'Quantity'], ['Synthetic panel', 10]]);
});
