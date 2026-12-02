// Minimal in-memory Google Apps Script runtime for tests: SpreadsheetApp, DriveApp, CacheService,
// PropertiesService, LockService, Utilities, UrlFetchApp, ContentService, HtmlService, Logger.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import vm from 'node:vm';

function makeSheet(name) {
  let data = [], maxRows = 1000;
  const width = () => Math.max(0, ...data.map(r => r.length));
  const sheet = {
    getName: () => name, _data: () => data,
    getLastRow: () => { for (let i = data.length - 1; i >= 0; i--) if (data[i].some(v => v !== '' && v !== null && v !== undefined)) return i + 1; return 0; },
    getMaxRows: () => maxRows,
    insertRowsAfter(after, count) { if (after > maxRows || count < 1) throw new Error('Invalid row expansion'); maxRows += count; },
    setFrozenRows() {},
    appendRow(row) { data.splice(sheet.getLastRow(), 0, row.map(v => v)); maxRows = Math.max(maxRows, data.length); },
    deleteRow(r) { data.splice(r - 1, 1); maxRows -= 1; },
    getRange(r, c, nr = 1, nc = 1) {
      if (r < 1 || nr < 1 || r + nr - 1 > maxRows) throw new Error('Range exceeds sheet row capacity');
      return {
        setValues(vals) { for (let i = 0; i < nr; i++) { data[r - 1 + i] ||= []; for (let j = 0; j < nc; j++) data[r - 1 + i][c - 1 + j] = vals[i][j]; } return this; },
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) row.push(data[r - 1 + i]?.[c - 1 + j] ?? ''); out.push(row); } return out; },
        clearContent() { for (let i = 0; i < nr; i++) if (data[r - 1 + i]) for (let j = 0; j < nc; j++) data[r - 1 + i][c - 1 + j] = ''; return this; },
        setNumberFormat() { return this; },
      };
    },
  };
  return sheet;
}

export function createRuntime({ ai, claude } = {}) {
  const sheets = new Map(), props = new Map(), cache = new Map(), files = new Map(), fetches = [];
  const spreadsheet = {
    getSheetByName: n => sheets.get(n) || null,
    insertSheet: n => { const s = makeSheet(n); sheets.set(n, s); return s; },
  };
  const blob = (bytes, type, name) => ({ getBytes: () => [...bytes], getContentType: () => type, getName: () => name });
  const g = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, openById: () => spreadsheet },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, String(v)) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => [...createHash('sha256').update(s, 'utf8').digest()].map(b => (b > 127 ? b - 256 : b)),
      getUuid: () => randomUUID(),
      base64Decode: s => [...Buffer.from(s, 'base64')],
      base64Encode: bytes => Buffer.from(bytes.map(b => b & 255)).toString('base64'),
      newBlob: (bytes, type, name) => blob(bytes, type, name),
    },
    DriveApp: {
      createFolder: () => ({ getId: () => 'folder1', createFile: b => { const id = 'f' + randomUUID().slice(0, 8); files.set(id, b); return { getId: () => id }; } }),
      getFolderById: () => g.DriveApp.createFolder(),
      getFileById: id => { const b = files.get(id); if (!b) throw new Error('no file'); return { getBlob: () => b }; },
    },
    UrlFetchApp: { fetch: (url, opt) => { const body = opt.payload ? JSON.parse(opt.payload) : null; fetches.push({ url, body, headers: opt.headers }); const provider = ai || claude; const r = provider ? provider(body, fetches.length, url) : { status: 500, json: {} };
      return { getResponseCode: () => r.status ?? 200, getContentText: () => JSON.stringify(r.json ?? r) }; } },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ setMimeType: () => ({ text: t }) }) },
    HtmlService: { XFrameOptionsMode: { DEFAULT: 0 }, createHtmlOutputFromFile: () => ({ setTitle() { return this; }, addMetaTag() { return this; }, setXFrameOptionsMode() { return this; } }) },
    Logger: { log() {} },
    console,
  };
  const ctx = vm.createContext(g);
  const dir = new URL('../apps-script/', import.meta.url);
  const order = ['Rules.gs', ...readdirSync(dir).filter(f => f.endsWith('.gs') && f !== 'Rules.gs').sort()];
  // Apps Script shares one global scope across files.
  vm.runInContext(order.map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n;\n') + '\n;globalThis.__api = api; globalThis.__setup = setup; globalThis.__doPost = doPost;', ctx);
  return { ctx, sheets, props, cache, files, fetches, api: (a, p, t) => JSON.parse(JSON.stringify(ctx.__api(a, p, t))), setup: () => ctx.__setup(), sheetRows: n => sheets.get(n)?._data() };
}
