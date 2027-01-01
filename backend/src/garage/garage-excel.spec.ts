import ExcelJS from 'exceljs';
import {
  buildGarageExcel,
  excelText,
  formatClock,
  garageExcelFilename,
  GARAGE_EXCEL_SHEETS,
} from './garage-excel.js';
import { actorFromStaff } from './actor.js';
import { GarageService } from './garage.service.js';
import { DEMO_STAFF } from './seed.js';
import {
  TEST_DRIVERS,
  TEST_FLEET,
  TEST_REQUESTS,
} from './test-fixtures.js';

async function loadWorkbook(buffer: Buffer) {
  const workbook = new ExcelJS.Workbook();
  const bytes = new ArrayBuffer(buffer.byteLength);
  new Uint8Array(bytes).set(buffer);
  await workbook.xlsx.load(bytes);
  return workbook;
}

function sheetValues(sheet: ExcelJS.Worksheet | undefined) {
  if (!sheet) throw new Error('Лист не найден');
  const rows: Array<Array<string | number | undefined>> = [];
  for (const row of sheet.getSheetValues().slice(1)) {
    if (!Array.isArray(row)) continue;
    rows.push(
      row.map((cell) => (typeof cell === 'string' || typeof cell === 'number' ? cell : undefined)),
    );
  }
  return rows;
}

describe('garage Excel export', () => {
  it('formats decimal hours as a clock', () => {
    expect(formatClock(8)).toBe('08:00');
    expect(formatClock(8.5)).toBe('08:30');
    expect(formatClock(8.999)).toBe('09:00');
    expect(formatClock(Number.NaN)).toBe('—');
  });

  it('neutralizes Excel formula prefixes in user text', () => {
    expect(excelText('=1+2')).toBe("'=1+2");
    expect(excelText('+cmd')).toBe("'+cmd");
    expect(excelText('Планировка')).toBe('Планировка');
  });

  it('keeps the download name ASCII-safe', () => {
    expect(garageExcelFilename({ date: '../evil' })).toBe('tyaga-export.xlsx');
  });

  it('builds a workbook with operational sheets and live snapshot data', async () => {
    const service = new GarageService();
    service.loadSeed({
      fleet: TEST_FLEET,
      drivers: TEST_DRIVERS,
      requests: TEST_REQUESTS,
    });
    const employee = DEMO_STAFF.find((item) => item.id === 'u-senior-dispatcher');
    if (!employee) throw new Error('Нет сотрудника');
    const tu = actorFromStaff(employee);
    await service.assignRequest(1049, '05', tu);
    const snapshot = service.getSnapshot(tu);
    const buffer = await buildGarageExcel(snapshot);
    const workbook = await loadWorkbook(buffer);

    expect(garageExcelFilename(snapshot)).toMatch(/^tyaga-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual([
      ...GARAGE_EXCEL_SHEETS,
    ]);

    const fleetRows = sheetValues(workbook.getWorksheet('Парк'));
    expect(fleetRows[0]?.[1]).toBe('Бортовой №');
    expect(fleetRows.some((row) => row[2] === 'Тест Мини')).toBe(true);

    const requestRows = sheetValues(workbook.getWorksheet('Заявки'));
    const assigned = requestRows.find((row) => row[1] === 1049);
    expect(assigned?.[8]).toBe('Назначена');
    expect(assigned?.[10]).toBe('05');
  });

  it('writes user-controlled request text as strings, not formulas', async () => {
    const service = new GarageService();
    const employee = DEMO_STAFF.find((item) => item.id === 'u-dept');
    if (!employee) throw new Error('Нет сотрудника');
    const dept = actorFromStaff(employee);
    const snapshot = await service.createRequest({
      title: '=1+2',
      location: '+HYPERLINK("http://evil")',
      category: 'Экскаватор-погрузчик',
      start: '13:00',
      end: '17:00',
      urgent: false,
    }, dept);
    const createdId = snapshot.requests[0]?.id;

    const workbook = await loadWorkbook(await buildGarageExcel(snapshot));
    const sheet = workbook.getWorksheet('Заявки');
    if (!sheet) throw new Error('Нет листа заявок');
    const row = sheetValues(sheet).find((item) => item[1] === createdId);

    expect(row?.[2]).toBe("'=1+2");
    expect(sheet.getCell('B2').type).not.toBe(ExcelJS.ValueType.Formula);
  });
});
