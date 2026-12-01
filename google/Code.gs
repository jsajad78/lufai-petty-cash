/**
 * تنخواه زریال — دریافت داده از اپ و نوشتن در گوگل شیت
 *
 * راه‌اندازی:
 *   1. یک Google Sheet خالی بسازید.
 *   2. Extensions > Apps Script را باز کنید و این کد را جایگزین Code.gs کنید.
 *   3. مقدار TOKEN را عوض کنید (یک رشتهٔ طولانی و خصوصی).
 *   4. Deploy > New deployment > Web app، Execute as: Me،
 *      Who has access: Anyone، سپس Deploy و آدرس ending /exec را کپی کنید.
 *   5. در اپ، مقدار ZARYAAL_SHEETS_URL را همان آدرس و ZARYAAL_SHEETS_TOKEN را
 *      همان TOKEN بگذارید.
 */

const TOKEN = 'CHANGE-ME-TO-A-LONG-PRIVATE-TOKEN';

const LABELS = {
  members: 'اعضا', settings: 'تنظیمات', fund_details: 'تفصیلی تنخواه‌داران',
  categories: 'دسته‌های هزینه', charges: 'شارژها', expenses: 'هزینه‌ها',
  covers: 'روکش‌ها', withdrawals: 'برداشت‌های شخصی', cost_centers: 'مراکز هزینه',
  account_catalog: 'کدینگ سپیدار',
};

function doPost(event) {
  try {
    const body = JSON.parse(event.postData.contents);
    if (body.token !== TOKEN) return reply({ ok: false, error: 'unauthorized' });
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const stamp = Utilities.formatDate(new Date(), 'Asia/Tehran', 'yyyy/MM/dd HH:mm');
    for (const [name, rows] of Object.entries(body.tabs || {})) {
      writeTab(book, name, rows);
    }
    writeTab(book, '_sync', [{ synced_at: stamp, tabs: Object.keys(body.tabs || {}).length }]);
    return reply({ ok: true, synced_at: stamp });
  } catch (error) {
    return reply({ ok: false, error: String(error) });
  }
}

function doGet() {
  return reply({ ok: true, service: 'zaryaal-petty-cash-sheet' });
}

function writeTab(book, name, rows) {
  const title = (LABELS[name] || name).slice(0, 90);
  let sheet = book.getSheetByName(title);
  if (!sheet) sheet = book.insertSheet(title);
  sheet.clearContents();
  if (!rows || !rows.length) return;
  const headers = Object.keys(rows[0]);
  const values = [headers].concat(rows.map(row => headers.map(key => row[key] === null || row[key] === undefined ? '' : row[key])));
  sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#241328').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  sheet.setRightToLeft(true);
  if (name === 'expenses' || name === 'charges' || name === 'covers' || name === 'withdrawals') {
    const amountColumn = headers.indexOf('amount') + 1 || headers.indexOf('total') + 1;
    if (amountColumn) sheet.getRange(2, amountColumn, Math.max(rows.length, 1), 1).setNumberFormat('#,##0');
  }
  sheet.autoResizeColumns(1, headers.length);
}

function reply(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
