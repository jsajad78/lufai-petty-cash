// Role walkthrough (owner, accountant, custodian) against tests/dev-server.mjs with the fake AI.
// Needs Playwright + Chromium (not part of `npm test`). Usage: PORT=8091 node tests/dev-server.mjs & BASE=http://127.0.0.1:8091 node tests/e2e.roles.cjs
// Screenshots (desktop 1366x900 and mobile 390x844) go to SHOTS (default /home/claude/ui-shots).
const { chromium } = require('playwright');
const XLSX = require('xlsx');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://127.0.0.1:8091';
const SHOTS = process.env.SHOTS || '/home/claude/ui-shots';
const DESK = { width: 1366, height: 900 }, MOBILE = { width: 390, height: 844 };
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: DESK, deviceScaleFactor: 1, acceptDownloads: true });
  const errors = [];
  const watch = pg => { pg.on('pageerror', e => errors.push(`${pg.url()} pageerror: ${e.message} ${(e.stack||'').split('\n').slice(1,4).join(' | ')}`)); pg.on('console', m => { if (m.type() === 'error') errors.push(`${pg.url()} console: ${m.text()}`); }); };
  ctx.on('page', watch);
  const p = await ctx.newPage();
  const passwords = await (await fetch(BASE + '/__passwords')).json();
  const temp = u => passwords.find(r => r[0] === u)[3];
  const wait = ms => p.waitForTimeout(ms);
  const toast = async re => { await p.waitForFunction(r => new RegExp(r).test(document.querySelector('#toast')?.textContent || ''), re.source, { timeout: 8000 }); };
  const modalClosed = () => p.waitForSelector('#modal:not([open])', { state: 'attached' });

  // Checks every main view: RTL, sidebar on the right, no broken values, rial amounts in Persian digits.
  async function inspect(name, page = p) {
    await page.waitForTimeout(250);
    const info = await page.evaluate(() => {
      const text = document.body.innerText;
      const side = document.querySelector('.sidebar')?.getBoundingClientRect(), main = document.querySelector('.main')?.getBoundingClientRect();
      const over = [...document.querySelectorAll('#view *, #modal *')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('.table-wrap,.thread,.ff-list'); }).slice(0, 5).map(e => e.tagName + '.' + e.className);
      return { dir: document.documentElement.dir, text, sideRight: side && main && side.width && innerWidth > 900 ? side.left >= main.left : null, over, scrollW: document.documentElement.scrollWidth, w: innerWidth };
    });
    assert.equal(info.dir, 'rtl', `${name}: page direction`);
    for (const bad of ['undefined', 'NaN', '[object Object]', 'null ریال', 'Invalid Date']) assert.ok(!info.text.includes(bad), `${name}: shows "${bad}"`);
    assert.ok(!/[0-9][0-9,٬]*\s*ریال/.test(info.text), `${name}: rial amount in Latin digits: ${info.text.match(/[0-9][0-9,٬]*\s*ریال/)?.[0]}`);
    if (info.sideRight !== null) assert.equal(info.sideRight, true, `${name}: sidebar must be on the right in RTL`);
    assert.ok(info.scrollW <= info.w + 1, `${name}: page scrolls horizontally (${info.scrollW} > ${info.w}) ${info.over.join(' ')}`);
    return info;
  }
  async function shot(name, { mobile = true } = {}) {
    await inspect(name);
    await p.screenshot({ path: `${SHOTS}/${name}-desktop.png` });
    if (mobile) {
      await p.setViewportSize(MOBILE); await wait(300);
      await inspect(name + ' (mobile)');
      await p.screenshot({ path: `${SHOTS}/${name}-mobile.png` });
      await p.setViewportSize(DESK); await wait(200);
    }
  }
  const nav = async v => { await p.click(`.nav-i[data-v=${v}]`); await wait(350); };
  const login = async (u, pass) => { await p.fill('input[name=u]', u); await p.fill('input[name=p]', pass); await p.click('#lb'); await wait(500); };
  const change = async (old, nw) => { await p.fill('input[name=o]', old); await p.fill('input[name=n]', nw); await p.fill('input[name=c]', nw); await p.click('#pb'); await toast(/رمز عوض شد/); await wait(300); };
  const logout = async () => { await p.click('#out'); await p.waitForSelector('#lb'); };
  const send = async t => { const n = await p.locator('.msg.ai').count(); await p.fill('#msg', t); await p.click('#send'); await p.waitForFunction(n => document.querySelectorAll('.msg.ai').length > n && !document.querySelector('.typing'), n, { timeout: 10000 }); await wait(200); };
  const lastCard = () => p.locator('.msg.ai').last();
  const setField = async (scope, f, v) => { const el = scope.locator(`[data-f=${f}]`); if (await el.evaluate(e => e.tagName) === 'SELECT') await el.selectOption(v); else { await el.fill(v); await el.press('Tab'); } await wait(150); };

  // A readable synthetic invoice image for the attachment flow.
  const scratch = await ctx.newPage();
  await scratch.setViewportSize({ width: 420, height: 560 });
  await scratch.setContent('<body style="margin:0;font:20px sans-serif;direction:rtl;background:#fff"><div style="border:3px solid #333;margin:16px;padding:16px;height:480px"><h2>فاکتور فروش (آزمایشی)</h2><p>کارتریج پرینتر</p><p>مبلغ: ۳۵٬۰۰۰٬۰۰۰ ریال</p></div></body>');
  const invoicePng = await scratch.screenshot({ type: 'png' });
  await scratch.close();

  try {
    // ---------- owner ----------
    await p.goto(BASE); await p.waitForSelector('#lb'); await shot('01-login');
    await login('admin', 'wrong'); assert.match(await p.textContent('#le'), /اشتباه/);
    await login('admin', temp('admin')); await p.waitForSelector('input[name=o]'); await shot('02-forced-change', { mobile: false });
    await change(temp('admin'), 'Admin-12345');
    await nav('members'); await shot('03-members');
    await p.click('#addM'); await p.fill('#mn', 'کارمند آزمایشی'); await p.fill('#mu', 'testcust'); await p.selectOption('#mr', 'custodian'); await p.fill('#md', '10299');
    await p.click('#ms'); await p.waitForSelector('#modal .cred'); await shot('04-new-member-password', { mobile: false });
    const newPass = (await p.locator('#modal .cred b').nth(1).textContent()).trim(); assert.ok(newPass.length >= 8);
    await p.click('#modal [data-x]'); await modalClosed(); await wait(400);
    assert.ok((await p.textContent('#mT')).includes('کارمند آزمایشی'));
    await logout();

    // ---------- accountant: rules and charge ----------
    await login('bagherzadeh', temp('bagherzadeh')); await change(temp('bagherzadeh'), 'Bagher-12345');
    await shot('05-accountant-agent');
    await nav('settings'); await shot('06-settings');
    await p.click('#confR'); await toast(/قوانین/); await wait(300);
    assert.ok(!(await p.textContent('#view')).includes('برای شروع'), 'rules are active');
    await nav('charges'); await p.selectOption('#fundSel', 'yousefi'); await wait(300);
    await p.fill('input[name=amount]', '200000000'); await p.click('#chf button'); await toast(/شارژ ثبت شد/);
    assert.ok((await p.textContent('#view')).includes('۲۰۰٬۰۰۰٬۰۰۰ ریال'));
    await shot('07-charges');
    for (const v of ['expenses', 'covers', 'ledger', 'archive']) { await nav(v); await inspect('accountant ' + v); }
    await logout();

    // ---------- custodian ----------
    await login('yousefi', temp('yousefi')); await change(temp('yousefi'), 'Yousefi-12345');
    // Form path: an empty draft card filled by hand.
    await send('ثبت هزینه با عکس فاکتور');
    let card = lastCard().locator('.draft');
    await setField(card, 'amount', '1500000'); card = lastCard().locator('.draft');
    await setField(card, 'description', 'آب معدنی برای جلسه');
    await setField(card, 'categoryId', 'office');
    await setField(card, 'method', 'cash');
    await shot('08-form-draft', { mobile: false });
    // Edit a field and press save straight away (change fires on the same click).
    await lastCard().locator('[data-f=description]').fill('آب معدنی برای جلسهٔ هفتگی');
    await lastCard().locator('[data-act=save]').click(); await toast(/هزینه ثبت شد/);
    assert.match(await lastCard().textContent(), /ثبت شد.*جلسهٔ هفتگی/);
    // Chat path: rule engine fallback (fake AI returns an error for plain text).
    await send('امروز نان ۸۰۰٬۰۰۰ ریال نقدی خریدم');
    assert.match(await lastCard().locator('[data-f=amount]').inputValue(), /۸۰۰٬۰۰۰/);
    await lastCard().locator('[data-act=save]').click(); await toast(/هزینه ثبت شد/);
    // Photo path: invoice + slip read by the fake AI.
    await p.setInputFiles('#files', [{ name: 'invoice.png', mimeType: 'image/png', buffer: invoicePng }, { name: 'slip.png', mimeType: 'image/png', buffer: invoicePng }]);
    await send('کارتریج خریدم');
    assert.equal(await lastCard().locator('.att').count(), 2);
    await shot('09-image-draft');
    await lastCard().locator('[data-act=save]').click(); await toast(/آمادهٔ روکش/);
    await send('ماندهٔ تنخواهم چقدره؟'); assert.ok(await lastCard().locator('table.mini').count());
    await shot('10-custodian-chat');
    await nav('expenses'); assert.equal(await p.locator('[data-exp]').count(), 3); await shot('11-custodian-expenses');
    // Edit dialog: change the amount and press save directly.
    await p.locator('[data-exp]', { hasText: 'نان' }).click(); await p.waitForSelector('#modal [data-f=amount]');
    await p.fill('#modal [data-f=amount]', '900000'); await p.click('#modal [data-act=save]'); await toast(/ذخیره شد/); await modalClosed(); await wait(300);
    assert.ok((await p.textContent('#view')).includes('۹۰۰٬۰۰۰ ریال'));
    await nav('ledger'); await shot('12-custodian-ledger');
    await nav('covers'); await p.click('#newCover'); await wait(400);
    await lastCard().locator('[data-act=cover]').click(); await toast(/روکش برای حسابدار ارسال شد/);
    assert.match(await lastCard().textContent(), /ارسال شد/);
    await nav('covers'); await shot('13-custodian-covers');
    await logout();

    // ---------- accountant: review, approve, export, print ----------
    await login('bagherzadeh', 'Bagher-12345');
    await nav('covers'); await shot('14-cover-queue');
    await p.click('[data-cover]'); await p.waitForSelector('#ok'); await shot('15-cover-review');
    await p.click('#ok'); await p.click('#modal [data-x="1"]'); await toast(/تأیید شد/); await wait(300);
    await p.fill('#vno', '900001'); await p.click('#saveNo'); await toast(/شماره سند ثبت شد/); await wait(300);
    await shot('16-voucher-approved');
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('#xls')]);
    assert.match(dl.suggestedFilename(), /^sepidar-voucher-.+\.xls$/);
    const rows = XLSX.utils.sheet_to_json(XLSX.read(fs.readFileSync(await dl.path())).Sheets.Sheet1, { header: 1 });
    assert.equal(rows[0].length, 16); assert.ok(rows.length >= 3);
    const debit = rows.slice(1).reduce((s, r) => s + Number(r[6]), 0), credit = rows.slice(1).reduce((s, r) => s + Number(r[7]), 0);
    assert.equal(debit, credit); assert.equal(debit, 1500000 + 900000 + 35000000);
    const [xc] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('#xc')]);
    assert.match(xc.suggestedFilename(), /\.xlsx?$/);
    const [pop] = await Promise.all([ctx.waitForEvent('page'), p.click('#printCover')]);
    await pop.waitForFunction(() => { const b = document.getElementById('print-packet'); return b && !b.disabled; }, null, { timeout: 20000 });
    await inspect('print packet', pop);
    const packet = await pop.textContent('main');
    assert.ok(packet.includes('۳۷٬۴۰۰٬۰۰۰'), 'print total'); assert.ok(packet.includes('900001'));
    assert.match(await pop.textContent('#print-state'), /آمادهٔ چاپ/);
    await pop.setViewportSize(DESK); await pop.screenshot({ path: `${SHOTS}/17-print-desktop.png`, fullPage: true });
    await pop.emulateMedia({ media: 'print' }); await pop.pdf({ path: `${SHOTS}/17-print-a4.pdf`, format: 'A4', printBackground: true, preferCSSPageSize: true });
    await pop.close();
    await nav('archive'); await shot('18-archive');
    await nav('ledger'); await p.selectOption('#ledgerFund', 'yousefi'); await wait(300); await shot('19-accountant-ledger');
    await logout();

    // ---------- the one-file Apps Script page renders too ----------
    await p.goto(BASE + '/gas'); await p.waitForSelector('#lb'); await inspect('gas login');

    assert.deepEqual(errors, []);
    console.log(`PASS roles walkthrough: owner (password change, members, new member), accountant (rules, charge, review, approve, voucher, xls, print), custodian (form, chat, photo, cover, balance, ledger); screenshots in ${SHOTS}`);
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
