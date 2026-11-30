// Read the account columns of a Sepidar Excel 97–2003 or UTF-8 CSV export.
const FREE = 0xffffffff;
const END = 0xfffffffe;
const asView = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const latin = new TextDecoder('iso-8859-1');
const unicode = new TextDecoder('utf-16le');
const invalid = () => { throw new Error('فایل خوانده نشد. خروجی Excel 97–2003، XML یا CSV با ستون‌های کدینگ سپیدار را بارگذاری کنید.'); };

function compoundWorkbook(bytes) {
  const h = asView(bytes);
  if (h.getUint32(0, false) !== 0xd0cf11e0 || h.getUint32(4, false) !== 0xa1b11ae1) invalid();
  const shift = h.getUint16(30, true);
  if (shift !== 9 && shift !== 12) invalid();
  const size = 2 ** shift;
  const smallSize = 64;
  const words = size / 4;
  const limit = Math.floor(bytes.length / size) - 1;
  const sector = id => {
    if (id >= limit) invalid();
    return bytes.subarray((id + 1) * size, (id + 2) * size);
  };
  const fatIds = [];
  for (let i = 76; i < 512; i += 4) {
    const id = h.getUint32(i, true);
    if (id !== FREE) fatIds.push(id);
  }
  let d = h.getUint32(68, true);
  const difatCount = h.getUint32(72, true);
  if (difatCount > limit) invalid();
  for (let n = 0; n < difatCount; n++) {
    const block = asView(sector(d));
    for (let i = 0; i < words - 1; i++) {
      const id = block.getUint32(i * 4, true);
      if (id !== FREE) fatIds.push(id);
    }
    d = block.getUint32(size - 4, true);
  }
  const fatCount = h.getUint32(44, true);
  if (fatCount > limit || fatIds.length < fatCount) invalid();
  const fat = fatIds.slice(0, fatCount).map(i => asView(sector(i)));
  const next = id => fat[Math.floor(id / words)]?.getUint32((id % words) * 4, true) ?? FREE;
  function chain(first, block, following, count, length) {
    const chunks = [];
    for (let id = first; id !== END; id = following(id)) {
      if (id >= count || chunks.length >= count) invalid();
      chunks.push(block(id));
    }
    const available = chunks.reduce((total, chunk) => total + chunk.length, 0);
    if (length > available) invalid();
    const out = new Uint8Array(length ?? available);
    let offset = 0;
    for (const chunk of chunks) {
      if (offset >= out.length) break;
      const portion = chunk.subarray(0, out.length - offset);
      out.set(portion, offset);
      offset += portion.length;
    }
    return out;
  }

  const directory = chain(h.getUint32(48, true), sector, next, limit);
  const directoryView = asView(directory);
  let root;
  let workbook;
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    const nameLength = directoryView.getUint16(offset + 64, true);
    const kind = directory[offset + 66];
    if (nameLength < 2 || nameLength > 64 || (kind !== 2 && kind !== 5)) continue;
    const name = unicode.decode(directory.subarray(offset, offset + nameLength - 2));
    const entry = { sector: directoryView.getUint32(offset + 116, true), length: directoryView.getUint32(offset + 120, true) };
    if (kind === 5) root = entry;
    if (kind === 2 && (name === 'Workbook' || name === 'Book')) workbook = entry;
  }
  if (!workbook || workbook.length < 4 || workbook.length > bytes.length) invalid();
  if (workbook.length >= 4096) return chain(workbook.sector, sector, next, limit, workbook.length);
  if (!root || root.length > bytes.length) invalid();
  const mini = chain(root.sector, sector, next, limit, root.length);
  const miniFat = asView(chain(h.getUint32(60, true), sector, next, limit, h.getUint32(64, true) * size));
  return chain(workbook.sector, id => mini.subarray(id * smallSize, (id + 1) * smallSize),
    id => miniFat.getUint32(id * 4, true), Math.floor(mini.length / smallSize), workbook.length);
}

function* biffRecords(bytes, start = 0) {
  const view = asView(bytes);
  for (let cursor = start; cursor + 4 <= bytes.length;) {
    const id = view.getUint16(cursor, true);
    const end = cursor + 4 + view.getUint16(cursor + 2, true);
    if (end > bytes.length) invalid();
    yield { id, data: bytes.subarray(cursor + 4, end) };
    if (id === 0x000a) return;
    cursor = end;
  }
}

function sst(parts) {
  const count = asView(parts[0]).getUint32(4, true);
  if (count > 600000) invalid();
  let part = 0;
  let cursor = 8;
  const advance = () => {
    if (!parts[++part]) invalid();
    cursor = 0;
  };
  const byte = () => {
    if (cursor === parts[part].length) advance();
    return parts[part][cursor++];
  };
  const word = () => byte() + byte() * 256;
  const dword = () => word() + word() * 65536;
  const skip = length => {
    while (length > 0) {
      if (cursor === parts[part].length) advance();
      const chunk = Math.min(length, parts[part].length - cursor);
      cursor += chunk;
      length -= chunk;
    }
  };
  const strings = [];
  for (let i = 0; i < count; i++) {
    let remaining = word();
    const options = byte();
    const rich = options & 8 ? word() : 0;
    const ext = options & 4 ? dword() : 0;
    let width = (options & 1) + 1;
    let value = '';
    while (remaining) {
      if (cursor === parts[part].length) {
        advance();
        width = (byte() & 1) + 1;
      }
      const length = Math.min(remaining, Math.floor((parts[part].length - cursor) / width));
      if (!length) invalid();
      const end = cursor + length * width;
      value += (width === 2 ? unicode : latin).decode(parts[part].subarray(cursor, end));
      cursor = end;
      remaining -= length;
    }
    skip(rich * 4 + ext);
    strings.push(value);
  }
  return strings;
}

function numberFromRk(value) {
  if (value & 2) return (value >> 2) / (value & 1 ? 100 : 1);
  const view = new DataView(new ArrayBuffer(8));
  view.setInt32(4, value & ~3, true);
  return view.getFloat64(0, true) / (value & 1 ? 100 : 1);
}

function* sheetRows(bytes, offset, shared) {
  let index = -1;
  let row = [];
  for (const { id, data } of biffRecords(bytes, offset)) {
    if (![0x00fd, 0x0203, 0x027e, 0x00bd].includes(id)) continue;
    const view = asView(data);
    const number = view.getUint16(0, true);
    if (number !== index) {
      if (index >= 0) yield row;
      index = number;
      row = [];
    }
    const column = view.getUint16(2, true);
    if (id === 0x00fd) row[column] = shared[view.getUint32(6, true)] ?? '';
    if (id === 0x0203) row[column] = view.getFloat64(6, true);
    if (id === 0x027e) row[column] = numberFromRk(view.getInt32(6, true));
    if (id === 0x00bd) {
      for (let i = 6, c = column; i + 4 <= data.length - 2; i += 6, c++) row[c] = numberFromRk(view.getInt32(i, true));
    }
  }
  if (index >= 0) yield row;
}

function excelRows(buffer) {
  const bytes = compoundWorkbook(new Uint8Array(buffer));
  const sheets = [];
  const parts = [];
  let readingStrings = false;
  for (const { id, data } of biffRecords(bytes)) {
    if (id === 0x0085 && data[5] === 0) sheets.push(asView(data).getUint32(0, true));
    if (id === 0x002f) invalid();
    if (id === 0x00fc || (readingStrings && id === 0x003c)) {
      readingStrings = true;
      parts.push(data);
    } else readingStrings = false;
  }
  const shared = parts.length ? sst(parts) : [];
  return sheets.map(offset => sheetRows(bytes, offset, shared));
}

function* csvRows(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const delimiter = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const char = text[i] ?? '\n';
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += char; i++; }
      else quoted = !quoted;
    } else if (!quoted && (char === '\n' || char === delimiter)) {
      row.push(cell.trim());
      cell = '';
      if (char === '\n') { yield row; row = []; }
    } else cell += char;
  }
  if (quoted) invalid();
}

const spreadsheetNamespace = 'urn:schemas-microsoft-com:office:spreadsheet';

function xmlRows(buffer) {
  const content = new TextDecoder().decode(buffer);
  if (/<!DOCTYPE/i.test(content)) invalid();
  const doc = new DOMParser().parseFromString(content, 'application/xml');
  if (doc.documentElement.localName !== 'Workbook' || doc.documentElement.namespaceURI !== spreadsheetNamespace) invalid();
  const sheets = doc.getElementsByTagNameNS(spreadsheetNamespace, 'Table');
  return Array.from(sheets, table => Array.from(table.getElementsByTagNameNS(spreadsheetNamespace, 'Row'), row => {
    let column = 0;
    const cells = [];
    for (const cell of row.getElementsByTagNameNS(spreadsheetNamespace, 'Cell')) {
      const position = cell.getAttributeNS(spreadsheetNamespace, 'Index');
      if (position) column = Number(position) - 1;
      if (!Number.isInteger(column) || column < 0 || column >= 256) invalid();
      cells[column++] = cell.getElementsByTagNameNS(spreadsheetNamespace, 'Data')[0]?.textContent ?? '';
    }
    return cells;
  }));
}

const aliases = {
  general: [['glcode', 'کدکل'], ['gltitle', 'عنوانکل', 'نامکل']],
  subsidiary: [['slcode', 'کدمعین', 'کدحساب', 'کد'], ['sltitle', 'عنوانمعین', 'ناممعین', 'عنوانحساب', 'معین']],
  detail: [['dlcode', 'کدتفصیلی'], ['dltitle', 'عنوانتفصیلی', 'نامتفصیلی']],
};
const header = value => String(value ?? '').toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/[\s_.ـ\u200c]+/g, '');
const valueText = value => String(value ?? '').trim().replace(/[۰-۹٠-٩]/g, d => String(d.charCodeAt(0) & 15));

export async function readCatalog(file) {
  if (!file?.size || file.size > 24 * 1024 * 1024) throw new Error('حجم فایل کدینگ باید کمتر از ۲۴ مگابایت باشد.');
  let matrix;
  if (/\.(csv|tsv)$/i.test(file.name)) matrix = [csvRows(await file.text())];
  else {
    const buffer = await file.arrayBuffer();
    const start = new TextDecoder().decode(buffer.slice(0, 120)).trimStart();
    matrix = start.startsWith('<') ? xmlRows(buffer) : excelRows(buffer);
  }
  const unique = new Map();
  for (const sheet of matrix) {
    let columns;
    let scanned = 0;
    for (const row of sheet) {
      if (!columns) {
        const headers = row.map(header);
        const positions = Object.entries(aliases).map(([level, fields]) => [level,
          ...fields.map(names => names.map(name => headers.indexOf(name)).find(index => index >= 0) ?? -1)]);
        if (positions.some(([, code, name]) => code >= 0 && name >= 0)) columns = positions;
        else if (++scanned >= 12) break;
        continue;
      }
      for (const [level, codeColumn, nameColumn] of columns) {
        const code = valueText(row[codeColumn]);
        const name = String(row[nameColumn] ?? '').trim();
        if (!code || !name) continue;
        const parent = level === 'subsidiary' ? valueText(row[columns[0][1]]) : '';
        const key = level + ':' + code;
        const existing = unique.get(key);
        if (existing && (existing.name !== name || existing.parent !== parent)) {
          throw new Error('عنوان یا حساب کلِ کد ' + code + ' در فایل یکسان نیست.');
        }
        unique.set(key, { level, code, name, parent });
        if (unique.size > 5000) throw new Error('بیش از ۵٬۰۰۰ کد یکتا در فایل شناسایی شد.');
      }
    }
  }
  if (!unique.size) invalid();
  return [...unique.values()];
}
