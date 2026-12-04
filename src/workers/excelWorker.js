import * as XLSX from 'xlsx';
import { classifyColumnCategory, formatExcelSerialDate, normalizeHeaderKey } from '../utils/categories.js';

const PREFERRED_RAW_SHEET_NAMES = ['raw data', 'raw_data', 'data', 'notifications'];

function cleanCellValue(val, headerLower, formattedText) {
  if (val === null || val === undefined) return null;

  const isDateHeader = /(notif\.?\s*date|completn\s*date|completion\s*date|date\s*today)/.test(headerLower);
  if (isDateHeader) {
    if (typeof val === 'number' && Number.isFinite(val) && val > 20000 && val < 80000) {
      const converted = formatExcelSerialDate(val);
      if (converted) return converted;
    }
    if (formattedText && /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(formattedText.trim())) {
      return formattedText.trim();
    }
  }

  if (/^due\s*date$/.test(headerLower)) {
    if (formattedText && formattedText.trim() !== '') return formattedText.trim();
    const s = String(val).trim();
    if (s === '0') return '00000000';
    return s || null;
  }

  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return null;
    return Number.isInteger(val) ? val : Number(val.toFixed(2));
  }

  const str = String(val).trim();
  return str === '' ? null : str;
}

self.onmessage = (event) => {
  try {
    const { buffer, fileName } = event.data;
    self.postMessage({ type: 'progress', percent: 15, message: `Reading ${fileName}...` });

    const workbook = XLSX.read(buffer, {
      type: 'array',
      cellDates: false,
      raw: true,
    });

    if (!workbook.SheetNames || workbook.SheetNames.length === 0) {
      throw new Error('The uploaded workbook contains no sheets.');
    }

    let chosenSheetName = workbook.SheetNames[0];
    for (const candidate of workbook.SheetNames) {
      if (PREFERRED_RAW_SHEET_NAMES.includes(candidate.trim().toLowerCase())) {
        chosenSheetName = candidate;
        break;
      }
    }
    if (chosenSheetName === workbook.SheetNames[0] && workbook.SheetNames.length > 1) {
      let maxRows = 0;
      for (const name of workbook.SheetNames) {
        const ws = workbook.Sheets[name];
        const ref = ws?.['!ref'];
        if (ref) {
          const r = XLSX.utils.decode_range(ref);
          const count = r.e.r - r.s.r;
          if (count > maxRows) {
            maxRows = count;
            chosenSheetName = name;
          }
        }
      }
    }

    self.postMessage({ type: 'progress', percent: 40, message: `Parsing sheet "${chosenSheetName}"...` });

    const worksheet = workbook.Sheets[chosenSheetName];
    const ref = worksheet['!ref'];
    if (!ref) {
      throw new Error(`Sheet "${chosenSheetName}" is empty.`);
    }

    const range = XLSX.utils.decode_range(ref);
    if (range.e.r - range.s.r < 1) {
      throw new Error(`Sheet "${chosenSheetName}" must contain a header row and at least one data row.`);
    }

    let headerRowIdx = range.s.r;
    for (let r = range.s.r; r <= Math.min(range.s.r + 10, range.e.r); r++) {
      let nonEmpty = 0;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
        if (cell && cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== '') {
          nonEmpty++;
        }
      }
      if (nonEmpty >= 2) {
        headerRowIdx = r;
        break;
      }
    }

    let lastCol = range.e.c;
    while (lastCol > range.s.c) {
      const cell = worksheet[XLSX.utils.encode_cell({ r: headerRowIdx, c: lastCol })];
      if (cell && cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== '') break;
      lastCol--;
    }

    const rawHeaders = [];
    const usedKeys = new Set();
    const keys = [];

    for (let c = range.s.c; c <= lastCol; c++) {
      const cell = worksheet[XLSX.utils.encode_cell({ r: headerRowIdx, c })];
      const label =
        cell && cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== ''
          ? String(cell.v).trim()
          : `Column ${c - range.s.c + 1}`;
      rawHeaders.push(label);

      let key = normalizeHeaderKey(label, c - range.s.c);
      if (usedKeys.has(key)) {
        let suffix = 2;
        while (usedKeys.has(`${key}_${suffix}`)) suffix++;
        key = `${key}_${suffix}`;
      }
      usedKeys.add(key);
      keys.push(key);
    }

    const headerLowers = rawHeaders.map((h) => h.toLowerCase());
    const totalDataRows = Math.max(1, range.e.r - headerRowIdx);
    const rows = [];

    for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
      const cells = {};
      let hasAnyValue = false;

      for (let c = range.s.c; c <= lastCol; c++) {
        const colIdx = c - range.s.c;
        const cell = worksheet[XLSX.utils.encode_cell({ r, c })];
        const cleaned = cell ? cleanCellValue(cell.v, headerLowers[colIdx], cell.w) : null;
        cells[keys[colIdx]] = cleaned;
        if (cleaned !== null) hasAnyValue = true;
      }

      if (hasAnyValue) {
        rows.push({ rowIndex: rows.length + 1, cells });
      }

      if ((r - headerRowIdx) % 10000 === 0) {
        const pct = Math.min(82, 42 + Math.round(((r - headerRowIdx) / totalDataRows) * 40));
        self.postMessage({
          type: 'progress',
          percent: pct,
          message: `Processed ${rows.length.toLocaleString()} rows from "${chosenSheetName}"...`,
        });
      }
    }

    if (rows.length === 0) {
      throw new Error(`No populated data rows were found in sheet "${chosenSheetName}".`);
    }

    self.postMessage({
      type: 'progress',
      percent: 88,
      message: `Categorizing ${keys.length} columns across ${rows.length.toLocaleString()} rows...`,
    });

    const columns = keys.map((key, idx) => {
      const label = rawHeaders[idx];
      const sampleValues = [];
      let nonEmptyCount = 0;
      const uniqueSet = new Set();

      for (let i = 0; i < rows.length; i++) {
        const val = rows[i].cells[key];
        if (val !== null && val !== undefined && String(val).trim() !== '') {
          nonEmptyCount++;
          if (uniqueSet.size < 5000) uniqueSet.add(String(val));
          if (sampleValues.length < 200) sampleValues.push(val);
        }
      }

      const classified = classifyColumnCategory(label, sampleValues);
      return {
        key,
        label,
        category: classified.category,
        categoryLabel: classified.categoryLabel,
        isNumeric: classified.isNumeric,
        isDate: classified.isDate,
        nonEmptyCount,
        uniqueCount: uniqueSet.size,
      };
    });

    const batch = {
      id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      fileName,
      sheetName: chosenSheetName,
      uploadedAt: new Date().toISOString(),
      rowCount: rows.length,
      columnCount: columns.length,
      columns,
      rows,
    };

    self.postMessage({ type: 'done', batch });
  } catch (err) {
    self.postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : 'Unable to parse spreadsheet file.',
    });
  }
};
