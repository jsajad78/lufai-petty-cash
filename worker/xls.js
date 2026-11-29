// BIFF8 records in the standard OLE compound file used by Excel 97–2003.
function bytes(size, fill) {
  const data = new Uint8Array(size);
  fill?.(new DataView(data.buffer), data);
  return data;
}

function join(parts) {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

const u16 = (view, offset, value) => view.setUint16(offset, value, true);
const u32 = (view, offset, value) => view.setUint32(offset, value, true);

function rec(kind, body = new Uint8Array()) {
  return join([bytes(4, view => { u16(view, 0, kind); u16(view, 2, body.length); }), body]);
}

function utf16(value) {
  return bytes(value.length * 2, view => {
    for (let i = 0; i < value.length; i++) u16(view, i * 2, value.charCodeAt(i));
  });
}

function wide(value, lengthBytes) {
  return join([bytes(lengthBytes + 1, (view, data) => {
    if (lengthBytes === 1) data[0] = value.length;
    else u16(view, 0, value.length);
    data[lengthBytes] = 1;
  }), utf16(value)]);
}

function bof(substream) {
  return rec(0x0809, bytes(16, view => {
    u16(view, 0, 0x0600);
    u16(view, 2, substream);
    u16(view, 4, 0x0DBB);
    u16(view, 6, 0x07CC);
    u32(view, 8, 0x41);
    u32(view, 12, 6);
  }));
}

function sst(values, total) {
  const segments = [];
  let current = [bytes(8, view => { u32(view, 0, total); u32(view, 4, values.length); })];
  let size = 8;
  for (const value of values) {
    const encoded = wide(value, 2);
    if (size + encoded.length > 8224) {
      segments.push(join(current));
      current = [];
      size = 0;
    }
    current.push(encoded);
    size += encoded.length;
  }
  segments.push(join(current));
  return segments.map((segment, i) => rec(i === 0 ? 0x00FC : 0x003C, segment));
}

function workbook(sheet, values) {
  const strings = new Map();
  let instances = 0;
  const cells = [];
  values.forEach((row, i) => row.forEach((value, j) => {
    if (value === '' || value === null || value === undefined) return;
    const number = typeof value === 'number';
    if (!number) {
      if (!strings.has(value)) strings.set(value, strings.size);
      instances++;
    }
    cells.push(rec(number ? 0x0203 : 0x00FD, bytes(number ? 14 : 10, view => {
      u16(view, 0, i);
      u16(view, 2, j);
      u16(view, 4, 15);
      if (number) view.setFloat64(6, value, true);
      else u32(view, 6, strings.get(value));
    })));
  }));
  const dimension = rec(0x0200, bytes(14, view => {
    u32(view, 4, values.length);
    u16(view, 10, values[0].length);
  }));
  const window = rec(0x023E, bytes(18, view => { u16(view, 0, 0x06B6); }));
  const font = rec(0x0031, join([bytes(14, view => {
    u16(view, 0, 220);
    u16(view, 4, 0x7FFF);
    u16(view, 6, 400);
  }), wide('Arial', 1)]));
  const xf = rec(0x00E0, bytes(20));
  const bookGlobals = [bof(0x0005), rec(0x0042, bytes(2, view => u16(view, 0, 1200))),
    rec(0x003D, bytes(18, view => {
      u16(view, 4, 12000); u16(view, 6, 8000); u16(view, 8, 0x0038);
      u16(view, 14, 1); u16(view, 16, 600);
    })), font, ...Array.from({ length: 16 }, () => xf)];
  const sharedTable = sst([...strings.keys()], instances);
  const bound = wide(sheet, 1);
  const offset = bookGlobals.reduce((sum, part) => sum + part.length, 0) +
    10 + bound.length + sharedTable.reduce((sum, part) => sum + part.length, 0) + 4;
  const boundsheet = rec(0x0085, join([bytes(6, view => u32(view, 0, offset)), bound]));
  return join([...bookGlobals, boundsheet, ...sharedTable, rec(0x000A),
    bof(0x0010), dimension, ...cells, window, rec(0x000A)]);
}

const FREE = 0xFFFFFFFF;
const END = 0xFFFFFFFE;
const FAT = 0xFFFFFFFD;
const sectorSize = 512;

function directoryEntry(name, type, child, sector, size) {
  return bytes(128, (view, data) => {
    const encoded = utf16(name + '\0');
    data.set(encoded, 0);
    u16(view, 64, encoded.length);
    data[66] = type;
    data[67] = 1;
    u32(view, 68, FREE);
    u32(view, 72, FREE);
    u32(view, 76, child);
    u32(view, 116, sector);
    u32(view, 120, size);
  });
}

export function writeXls(sheet, values) {
  const content = workbook(sheet, values);
  const size = Math.max(4096, content.length);
  const contentSectors = Math.ceil(size / sectorSize);
  const fatSectors = Math.ceil((contentSectors + 1) / 127);
  const directorySector = contentSectors;
  const firstFatSector = directorySector + 1;
  if (fatSectors > 109) throw new Error('Workbook too large');
  const header = bytes(sectorSize, (view, data) => {
    data.set([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);
    u16(view, 24, 0x003E);
    u16(view, 26, 3);
    u16(view, 28, 0xFFFE);
    u16(view, 30, 9);
    u16(view, 32, 6);
    u32(view, 44, fatSectors);
    u32(view, 48, directorySector);
    u32(view, 56, 4096);
    u32(view, 60, END);
    u32(view, 68, END);
    for (let i = 0; i < 109; i++) u32(view, 76 + 4 * i, i < fatSectors ? firstFatSector + i : FREE);
  });
  const directory = bytes(sectorSize, (_, data) => {
    data.set(directoryEntry('Root Entry', 5, 1, END, 0));
    data.set(directoryEntry('Workbook', 2, FREE, 0, size), 128);
  });
  const fat = bytes(sectorSize * fatSectors, view => {
    for (let i = 0; i < 128 * fatSectors; i++) {
      let next = FREE;
      if (i < contentSectors - 1) next = i + 1;
      else if (i <= directorySector) next = END;
      else if (i < firstFatSector + fatSectors) next = FAT;
      u32(view, i * 4, next);
    }
  });
  return join([header, bytes(sectorSize * contentSectors, (_, data) => data.set(content)), directory, fat]);
}
