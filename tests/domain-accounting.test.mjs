import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fundBalance, buildVoucher, checkExpense, DEFAULT_SETTINGS, parseAmount, sumRial } from '../web/rules.js';
import { importRial, importLedgerDate, prepareHistoricalImport, reconcileHistoricalLedger, selectHistoricalRows, buildFundLedger } from '../web/ledger.js';

const date = '1405/09/10';
const expense = (id, amount, status = 'approved', paymentSource = 'petty_cash') => ({ id, amount, date, status, paymentSource, description: 'نمونه آزمایشی', method: 'cash', categoryId: 'office' });
const settings = { ...DEFAULT_SETTINGS, pettyCode: '120001', payableCode: '210001', receivableCode: '130001' };
const categories = [{ id: 'office', name: 'ملزومات', code: '610001', detail: '001', active: true }];
const custodian = { name: 'آزمایشی', detailCode: '0007' };

// A real rejection changes collectability, never undoes the original payment.
test('cash, rejection debt and personal claims stay separate through settlements', () => {
  const expenses = [expense('approved', 200), expense('rejected', 100, 'rejected'), expense('pending', 50, 'ready'),
    expense('void', 999, 'void'), expense('personal', 300, 'approved', 'personal'), expense('pp', 40, 'ready', 'personal'), expense('pr', 20, 'rejected', 'personal')];
  const charges = [{ id: 'c', date, amount: 1000 }];
  const settlements = [{ id: 's1', date, kind: 'cash_return', amount: 100 }, { id: 's2', date, kind: 'rejected_recovery', amount: 25 }, { id: 's3', date, kind: 'personal_reimbursement', amount: 80 }];
  const balance = fundBalance(charges, expenses, null, settlements);
  assert.equal(balance.balance, 575);
  assert.equal(balance.spent, 350);
  assert.equal(balance.rejectedDebt, 75);
  assert.equal(balance.personalBalance, 220);
  assert.equal(balance.personalPending, 40);
  assert.equal(balance.personalRejected, 20);
  const ledger = buildFundLedger({ charges, expenses, settlements });
  assert.equal(ledger.closingBalance, balance.balance);
  assert.equal(ledger.closingPersonal, balance.personalBalance);
  assert.equal(ledger.rows.find(r => r.id === 'personal').cashEffect, 0);
  assert.equal(ledger.rows.find(r => r.id === 'rejected').cashEffect, -100);
});

test('cutoff baseline is end-of-day, scoped reporting carries prior running balance', () => {
  const opening = { id: 'o', date: '1405/09/01', amount: 1000, source: 'confirmed cash count' };
  const charges = [{ id:'old', date:'1405/09/01', amount:10000 },{ id:'new', date:'1405/09/02', amount:200 }];
  const expenses = [{...expense('e',100),date:'1405/09/03'}];
  const balances = fundBalance(charges, expenses, opening);
  assert.equal(balances.balance, 1100); assert.equal(balances.ignoredBeforeCutoff, 1);
  const ledger = buildFundLedger({ charges, expenses, opening, from:'1405/09/03', to:'1405/09/03' });
  assert.equal(ledger.openingBalance, 1200); assert.equal(ledger.closingBalance, 1100);
  assert.equal(ledger.rows.length, 1); assert.equal(ledger.cashOut, 100);
});

test('journal splits petty credit, personal payable and recoverable rejection with overrides', () => {
  const expenses = [expense('e1',200), expense('e2',300,'approved','personal'), expense('e3',100), expense('e4',70,'approved','personal')];
  const cover = { no:'TEST-1', decisions: { e1:{ accountCode:'610002', detailCode:'0002' }, e3:{ status:'rejected' }, e4:{ status:'rejected' } } };
  const voucher=buildVoucher(cover,expenses,categories,settings,custodian);
  assert.equal(voucher.valid,true); assert.equal(voucher.balanced,true);
  assert.equal(voucher.total,500); assert.equal(voucher.journalTotal,600); assert.equal(voucher.rejected,170);
  assert.equal(voucher.lines.find(l=>l.code==='610002').detail,'0002');
  assert.equal(voucher.lines.find(l=>l.code==='130001').debit,100);
  assert.equal(voucher.lines.find(l=>l.code==='120001').credit,300);
  assert.equal(voucher.lines.find(l=>l.code==='210001').credit,300);
  assert.equal(voucher.lines.reduce((a,l)=>a+l.debit-l.credit,0),0);
});

test('arithmetic balance does not conceal missing mappings, duplicate sources, or unsafe amounts', () => {
  const result=buildVoucher({no:'T'},[expense('p',100,'approved','personal')],categories,{...settings,payableCode:''},custodian);
  assert.equal(result.balanced,true); assert.equal(result.valid,false); assert.match(result.problems.join(' '),/شخصی/);
  const rejected=buildVoucher({no:'T',decisions:{r:{status:'rejected'}}},[expense('r',100)],categories,{...settings,receivableCode:''},custodian);
  assert.equal(rejected.valid,false); assert.match(rejected.problems.join(' '),/مطالبات/);
  const duplicate=buildVoucher({no:'T'},[expense('d',100),expense('d',100)],categories,settings,custodian);
  assert.equal(duplicate.valid,false);
  const chart=buildVoucher({no:'T'},[expense('d',100)],categories,settings,custodian,{accounts:[{code:'000000'}]});
  assert.equal(chart.valid,false);
  assert.throws(()=>sumRial([Number.MAX_SAFE_INTEGER,1]),/محدوده/);
});

test('inactive categories and unknown funding sources block expense use', () => {
  const ctx={settings,categories:[{...categories[0],active:false}],today:date,balance:0};
  const bad=checkExpense({...expense('x',100),paymentSource:'unknown'},ctx);
  assert.ok(bad.blocks.length>=2);
  const personal=checkExpense(expense('p',100,'ready','personal'),{...ctx,categories});
  assert.equal(personal.warns.some(w=>w.includes('مانده')),false);
  assert.equal(parseAmount('۵۰ تومن'),null);
  assert.equal(parseAmount('-1000 ریال'),null);
  assert.equal(parseAmount('یک و نیم میلیون تومان'),null);
  assert.equal(parseAmount('۲۰۰ ریال و ۳۰۰ ریال'),null);
  assert.equal(parseAmount('دو میلیون و پانصد هزار تومان'),25000000);
  assert.equal(parseAmount('۱.۵ ریال'),null);
});

test('ingestion preserves identifiers, raw values, unit and date calendar with exact Rial conversion', () => {
  assert.equal(importRial('۱٬۲۰۰٫۱','toman'),12001);
  assert.equal(importRial('12.3','rial'),null);
  assert.equal(importRial('12,34','rial'),null);
  assert.equal(importRial('-100','rial'),null);
  assert.equal(importRial('=1+1','rial'),null);
  assert.equal(importRial('', 'rial'),null);
  assert.equal(importRial('9007199254740992','rial'),null);
  assert.equal(importLedgerDate('١٤٠٥/٩/١'), '1405/09/01');
  assert.equal(importLedgerDate('1405/09/01 12:00:00 ق.ظ'),'1405/09/01');
  assert.equal(importLedgerDate('05/09/01'), null);
  assert.equal(importLedgerDate('1405/12/30'), null);
  assert.equal(importLedgerDate('2026/12/02','gregorian'),'1405/09/11');
  assert.equal(importLedgerDate(60,'excel1900'),null);
});

const mapping = {date:0,documentNo:1,accountCode:2,detailCode:3,debit:4,credit:5,description:6,sourceId:[7,8]};
const source = { fileHash:'a'.repeat(64),fileName:'synthetic.xls',sheet:'Test',headerRow:1,system:'sepidar-test-company',fiscalYear:'1405' };
const detailMap = {'0007':'example-user'};
const header=['date','doc','account','detail','debit','credit','description','voucher','line'];
const line=(lineId,debit,credit=0,description='نمونه')=>[date,'00042','120001','0007',debit,credit,description,'V42',lineId];

test('import controls retain separate genuine equal-value lines and flag uncertain overlap', () => {
  const rows=[header,line('1','۱۰۰'),line('2',100),[],['','','','','','','جمع کل','','']];
  const preview=prepareHistoricalImport({rows,mapping,source,detailMap});
  assert.equal(preview.canCommit,true); assert.equal(preview.requiresReview,true);
  assert.equal(preview.records.length,2); assert.equal(preview.records[0].detailCode,'0007');
  assert.equal(preview.records[0].documentNo,'00042'); assert.equal(preview.records[0].raw[4],'۱۰۰');
  assert.equal(preview.controls.acceptedDebit,200); assert.equal(preview.controls.accountedRows,4);
  assert.equal(preview.controls.blankRows,1); assert.equal(preview.controls.excludedRows,1);
  assert.ok(preview.records[1].duplicateCandidates.length);
  const repeat=prepareHistoricalImport({rows,mapping,source,detailMap,existing:preview.records});
  assert.equal(repeat.canCommit,false); assert.equal(repeat.controls.duplicateRows,2);
});

test('new source version cannot overwrite a stable ERP line with changed values', () => {
  const original=prepareHistoricalImport({rows:[header,line('1',100)],mapping,source,detailMap});
  const changed=prepareHistoricalImport({rows:[header,line('1',120)],mapping,source:{...source,fileHash:'b'.repeat(64)},detailMap,existing:original.records});
  assert.equal(changed.canCommit,false);
  assert.equal(changed.exceptions[0].code,'changed_external_id');
  const broken=prepareHistoricalImport({rows:[header,line('2',100,100),[...line('3',100)].map((v,i)=>i===0?'invalid':v)],mapping,source,detailMap});
  assert.equal(broken.canCommit,false); assert.equal(broken.controls.invalidRows,2);
  assert.equal(broken.controls.unaccountedRows,0);
});

test('large source selection preserves physical row numbers and excludes other accounts explicitly', () => {
  const other=[...line('4',999)];other[2]='999999';
  const selected=selectHistoricalRows([header,other,line('1',100),other,line('2',200)],mapping,['120001']);
  assert.deepEqual(selected.rowNumbers,[1,3,5]);
  assert.equal(selected.selection.excludedAccountRows,2);
  const preview=prepareHistoricalImport({rows:selected.rows,mapping,source:{...source,rowNumbers:selected.rowNumbers,selection:selected.selection},detailMap});
  assert.equal(preview.records[0].sourceRow,3); assert.equal(preview.records[1].sourceRow,5);
  assert.equal(preview.records[1].id.endsWith(':5'),true);
});

test('historical opening + movements reconciles to control without forcing subledger balance', () => {
  const records=[{id:'o',kind:'opening',date:'1405/01/01',debit:1000,credit:0,custodian:'a'},
    {id:'x',kind:'movement',date:'1405/02/01',debit:100,credit:0,custodian:'a'},
    {id:'y',kind:'movement',date:'1405/03/01',debit:0,credit:300,custodian:'a'},
    {id:'z',kind:'movement',date:'1405/03/01',debit:999,credit:0,custodian:'b'}];
  const result=reconcileHistoricalLedger(records,{custodian:'a',from:'1405/03/01',to:'1405/03/30',expectedClosing:800});
  assert.equal(result.opening,1100); assert.equal(result.debit,0); assert.equal(result.credit,300); assert.equal(result.closing,800);
  assert.equal(result.reconciled,true); assert.equal(result.count,1);
  assert.equal(reconcileHistoricalLedger(records,{custodian:'a'}).reconciled,null);
});

// An annual opening already carries the previous year's closing balance.
test('different annual openings cannot silently be summed into one historical closing',()=>{
 const records=[{kind:'opening',date:'1404/01/01',debit:1000,credit:0},{kind:'movement',date:'1404/03/01',debit:0,credit:100},
 {kind:'opening',date:'1405/01/01',debit:900,credit:0},{kind:'movement',date:'1405/03/01',debit:0,credit:100}];
 assert.throws(()=>reconcileHistoricalLedger(records),/سال/);
 const current=reconcileHistoricalLedger(records,{fiscalYear:'1405'});assert.equal(current.opening,900);assert.equal(current.closing,800);
});

// Sepidar line identities are scoped by fiscal year: a prior-year row must not be keyed under the declared year,
// otherwise re-importing that year's own ledger later double-counts it with only a soft warning.
test('historical import blocks rows outside the declared fiscal year', () => {
  const prior=[...line('1',100)];prior[0]='1404/12/28';
  const preview=prepareHistoricalImport({rows:[header,prior,line('2',200)],mapping,source,detailMap});
  assert.equal(preview.canCommit,false);
  assert.ok(preview.exceptions.some(e=>e.code==='fiscal_year'&&e.blocking&&e.sourceRow===2));
  assert.equal(preview.controls.invalidRows,1); assert.equal(preview.controls.unaccountedRows,0);
  assert.equal(prepareHistoricalImport({rows:[header,prior],mapping,source:{...source,fiscalYear:'1404'},detailMap}).canCommit,true);
});

// Decimal amounts are exact: binary floats must not make a valid amount unparseable.
test('decimal spoken amounts convert exactly to integer rial', () => {
  assert.equal(parseAmount('2.01 میلیون ریال'),2010000);
  assert.equal(parseAmount('1.07 میلیارد ریال'),1070000000);
  assert.equal(parseAmount('2.03 هزار تومان'),20300);
  assert.equal(parseAmount('12.345 میلیون تومان'),123450000);
  assert.equal(parseAmount('2.5 تومان'),null);
  assert.equal(parseAmount('1.5 ریال'),null);
  assert.equal(parseAmount('0.0001 هزار ریال'),null);
});

// Charge and expense form inputs: no exponent/hex/fraction reinterpretation of rial amounts.
test('rial form input accepts plain integer digits only', async () => {
  const { toRial } = await import('../web/core.js');
  assert.equal(toRial('1e7'),0); assert.equal(toRial('0x10'),0); assert.equal(toRial('12.5'),0);
  assert.equal(toRial('1,000,000'),1000000); assert.equal(toRial('۲۵۰۰۰'),25000);
});
