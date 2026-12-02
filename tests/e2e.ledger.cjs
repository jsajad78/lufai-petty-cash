// Local browser regression: run against tests/dev-server.mjs; all fixtures are synthetic.
// Requires Playwright in the development environment; not a live Google/ERP test.
const { chromium } = require('playwright');
const XLSX = require('xlsx');
const assert = require('node:assert/strict');
const BASE=process.env.BASE||'http://127.0.0.1:8097';
const headers=['نوع قلم','IsFirstAmount','تاريخ پيگيري','شماره پيگيري','بستانكار ارزي','بدهكار ارزي','ارز (2)','ارز','بستانكار','بدهكار','شرح (2)','شرح','تاريخ سند','شماره فرعي','شماره عطف','شماره سند','شماره','VoucherRef','تفصيلي','معين','كـل','DLTitle','DLCode','SLTitle','SLCode','GLTitle_En','GLTitle','GLCode'];
const row=(id,amount)=>{const a=Array(28).fill('');a[8]=0;a[9]=amount;a[11]='synthetic historical payment '+id;a[12]='1405/09/01 12:00:00 ق.ظ';a[15]='42';a[16]=id;a[17]='V42';a[22]='10212';a[24]='121503';return a;};
function fixture(rows){const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([headers,...rows]),'Test');return XLSX.write(wb,{type:'buffer',bookType:'biff8'});}
(async()=>{
 const browser=await chromium.launch(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {});const page=await browser.newPage({viewport:{width:1366,height:950}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
 const temporary=(await(await fetch(BASE+'/__passwords')).json()).find(r=>r[0]==='bagherzadeh')[3];
 await page.goto(BASE);await page.fill('input[name=u]','bagherzadeh');await page.fill('input[name=p]',temporary);await page.click('#lb');
 await page.waitForSelector('input[name=o]');await page.fill('input[name=o]',temporary);await page.fill('input[name=n]','Ledger-123456');await page.fill('input[name=c]','Ledger-123456');await page.click('#pb');
 await page.locator('.nav-i[data-v=ledger]').click();await page.selectOption('#ledgerFund','yousefi');
 const importFile=async rows=>{await page.click('#openHistoryImport');await page.setInputFiles('#historyFile',{name:'synthetic.xls',mimeType:'application/vnd.ms-excel',buffer:fixture(rows)});await page.waitForSelector('#previewHistory');await page.click('#previewHistory');await page.waitForSelector('#commitHistory');};
 await importFile([row('1',10000)]);assert.equal(await page.locator('#commitHistory').isEnabled(),true);await page.check('#acceptImport');await page.click('#commitHistory');await page.waitForSelector('#modal:not([open])',{state:'attached'});
 assert.ok((await page.locator('#view').textContent()).includes('synthetic historical payment 1'));
 await page.click('#openOpening');await page.fill('#openingAmount','20000');await page.fill('#openingNote','synthetic cash baseline independently checked');await page.check('#openingConfirmed');await page.click('#saveOpening');await page.waitForSelector('#modal:not([open])',{state:'attached'});
 await page.click('#openSettlement');await page.fill('#settlementAmount','2500');await page.fill('#settlementReference','SYNTHETIC-RETURN-1');await page.click('#saveSettlement');await page.waitForSelector('#modal:not([open])',{state:'attached'});
 const cashCard=await page.locator('.cards h3').first().textContent();assert.match(cashCard,/۱۷٬۵۰۰/);
 await importFile([row('1',10000),row('2',20000)]);assert.ok((await page.locator('#historyPreview').textContent()).includes('قبلاً موجود: ۱'));await page.check('#acceptImport');await page.check('#acceptImportWarnings');await page.click('#commitHistory');await page.waitForSelector('#modal:not([open])',{state:'attached'});
 assert.ok((await page.locator('#view').textContent()).includes('synthetic historical payment 2'));
 await importFile([row('1',10000),row('2',20000)]);assert.equal(await page.locator('#commitHistory').isEnabled(),false);await page.locator('#modal [data-x]').click();
 await page.setViewportSize({width:390,height:844});assert.equal(await page.locator('#openHistoryImport').isVisible(),true);
 assert.deepEqual(errors,[]);console.log('PASS ledger browser: real BIFF8 parsing, mapped preview, committed history, opening, settlement, incremental duplicate control, mobile visibility; no page errors.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
