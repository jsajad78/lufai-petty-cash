// Browser walkthrough against `npm run dev` (needs Playwright; not part of CI).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE || 'http://localhost:8080';
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true }); const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const shot = n => p.screenshot({ path: `/tmp/e2e-${n}.png` });
  const pw = async u => (await (await fetch(BASE + '/__passwords')).json()).find(r => r[0] === u)[3];
  const login = async (u, pass) => { await p.fill('input[name=u]', u); await p.fill('input[name=p]', pass); await p.click('#lb'); await p.waitForTimeout(400); };
  const change = async (old, nw) => { await p.fill('input[name=o]', old); await p.fill('input[name=n]', nw); await p.fill('input[name=c]', nw); await p.click('#pb'); await p.waitForTimeout(500); };
  const logout = async () => { await p.click('#out'); await p.waitForTimeout(300); };
  const send = async t => { await p.fill('#msg', t); await p.click('#send'); await p.waitForTimeout(900); };

  await p.goto(BASE); await p.waitForTimeout(500); await shot('01-login');
  await login('admin', 'wrong'); assert.match(await p.textContent('#le'), /اشتباه/);
  const adminP = await pw('admin'); await login('admin', adminP); await shot('02-forced-change'); await change(adminP, 'Admin-12345'); await shot('03-admin-home'); await logout();

  const accP = await pw('bagherzadeh'); await login('bagherzadeh', accP); await change(accP, 'Bagher-12345');
  await p.click('.nav-i[data-v=settings]'); await p.waitForTimeout(300); await shot('04-settings'); await p.click('#confR'); await p.waitForTimeout(600);
  await p.click('.nav-i[data-v=charges]'); await p.waitForTimeout(300); await p.selectOption('#fundSel', 'yousefi'); await p.waitForTimeout(300);
  await p.fill('input[name=amount]', '200000000'); await p.click('#chf button'); await p.waitForTimeout(600); await shot('05-charge'); await logout();

  const yP = await pw('yousefi'); await login('yousefi', yP); await change(yP, 'Yousefi-12345');
  await send('امروز نان ۸۰۰٬۰۰۰ ریال نقدی خریدم'); await shot('06-bread'); await p.click('[data-act=save]'); await p.waitForTimeout(700);
  const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6zYQAAAAASUVORK5CYII=','base64'); await p.setInputFiles('#files', [{name:'invoice.png',mimeType:'image/png',buffer:pixel},{name:'slip.png',mimeType:'image/png',buffer:pixel}]); await p.fill('#msg', 'کارتریج خریدم'); await p.click('#send'); await p.waitForTimeout(1500); await shot('07-image');
  await p.click('[data-act=save]'); await p.waitForTimeout(800);
  await p.click('.nav-i[data-v=covers]'); await p.waitForTimeout(300); await p.click('#newCover'); await p.waitForTimeout(500); await shot('08-cover');
  await p.click('[data-act=cover]'); await p.waitForTimeout(800); await shot('09-cover-sent'); await logout();

  await login('bagherzadeh', 'Bagher-12345'); await p.click('.nav-i[data-v=covers]'); await p.waitForTimeout(300); await p.click('[data-cover]'); await p.waitForTimeout(500); await shot('10-review');
  await p.click('#ok'); await p.waitForTimeout(300); await p.click('#modal [data-x="1"]'); await p.waitForTimeout(900); await shot('11-approved');
  await p.fill('#vno','900001'); await p.click('#saveNo'); await p.waitForTimeout(500);
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 5000 }).catch(() => null), p.click('#xls')]);
  assert.match(dl?.suggestedFilename() || '', /^sepidar-voucher-.+\.xls$/);
  await logout();
  await login('admin', 'Admin-12345'); await p.click('.nav-i[data-v=members]'); await p.waitForTimeout(300); await shot('12-members');
  await p.click('[data-reset="tati"]'); await p.click('#modal [data-x="1"]'); await p.waitForTimeout(500); await shot('13-temp-pass');
  assert.deepEqual(errs, []);
  await b.close();
  console.log('PASS local walkthrough: login, forced change, rules, charge, chat expense, image expense, cover, review, approve, xls, member reset; no console errors.');
})().catch(e => { console.error(e); process.exit(1); });
