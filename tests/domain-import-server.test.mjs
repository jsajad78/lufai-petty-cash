import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRuntime} from './gas-mock.mjs';
const ok=r=>{assert.equal(r.ok,true,r.error);return r.data;};
function boot(){
  const rt=createRuntime();rt.setup();
  const login=user=>{const pass=rt.sheetRows('رمزهای اولیه').find(r=>r[0]===user)[3];const token=ok(rt.api('login',{username:user,password:pass})).token;ok(rt.api('changePassword',{old:pass,new:'strong-'+user+'-123'},token));return token;};
  return {rt,acc:login('bagherzadeh'),cust:login('yousefi')};
}
const header=['date','doc','account','detail','debit','credit','description','voucher','line'];
const row=(line,amount,detail='10212')=>['1405/09/01','42','121503',detail,amount,0,'synthetic ledger line','V42',line];
const payload=(rows,hash='a')=>({rows:[header,...rows],mapping:{date:0,documentNo:1,accountCode:2,detailCode:3,debit:4,credit:5,description:6,sourceId:[7,8]},unit:'rial',source:{fileHash:hash.repeat(64),fileName:'synthetic.xls',sheet:'Test',headerRow:1,system:'sepidar-test',fiscalYear:'1405'},confirm:true,acceptWarnings:true});

test('historical preview is read-only and incremental import skips stable unchanged rows',()=>{
 const {rt,acc,cust}=boot();const first=payload([row('1',100)]);
 const preview=ok(rt.api('previewImport',first,acc));assert.equal(preview.canCommit,true);
 assert.equal(ok(rt.api('state',{},acc)).historicalLedger.length,0);
 const saved=ok(rt.api('commitImport',first,acc));assert.equal(saved.count,1);
 const repeated=rt.api('commitImport',first,acc);assert.equal(repeated.ok,false);assert.match(repeated.error,/قبلاً/);
 const next=payload([row('1',100),row('2',200)],'b');const nextPreview=ok(rt.api('previewImport',next,acc));
 assert.equal(nextPreview.controls.duplicateRows,1);assert.equal(nextPreview.records.length,1);
 const second=ok(rt.api('commitImport',next,acc));assert.equal(second.count,1);
 const state=ok(rt.api('state',{},acc));assert.equal(state.historicalLedger.length,2);assert.equal(state.charges.length,0);assert.equal(state.openings.length,0);
 assert.equal(state.historicalLedger[0].id.startsWith('a'.repeat(64)+':Test:'),true);
 assert.equal(state.historicalLedger[0].sourceId,JSON.stringify(['sepidar-test','1405',JSON.stringify(['V42','1'])]));
 assert.equal(ok(rt.api('state',{},cust)).historicalLedger.length,2);
 assert.equal(rt.api('previewImport',next,cust).ok,false);
});

test('changed ERP row and missing identity block the whole import without overwriting data',()=>{
 const {rt,acc}=boot();ok(rt.api('commitImport',payload([row('1',100)]),acc));
 const bad=payload([row('1',120),row('2',200)],'b');const preview=ok(rt.api('previewImport',bad,acc));
 assert.equal(preview.canCommit,false);assert.ok(preview.exceptions.some(e=>e.code==='changed_external_id'));
 assert.equal(rt.api('commitImport',bad,acc).ok,false);
 const missing=payload([row('3',100),row('4',50,'99999')],'c');
 assert.equal(ok(rt.api('previewImport',missing,acc)).canCommit,false);assert.equal(rt.api('commitImport',missing,acc).ok,false);
 const state=ok(rt.api('state',{},acc));assert.equal(state.historicalLedger.length,1);assert.equal(state.historicalLedger[0].debit,100);
});

test('explicit detail subsets from one source can be imported without losing source rows',()=>{
 const {rt,acc,cust}=boot();const a=payload([row('1',100)]);a.source.rowNumbers=[1,3];
 ok(rt.api('commitImport',a,acc));
 const b=payload([row('2',200,'10207')]);b.source.rowNumbers=[1,5];
 const second=ok(rt.api('previewImport',b,acc));assert.equal(second.alreadyImported,false);assert.equal(second.canCommit,true);
 ok(rt.api('commitImport',b,acc));
 const all=ok(rt.api('state',{},acc));assert.equal(all.historicalLedger.length,2);
 assert.deepEqual(all.historicalLedger.map(r=>r.sourceRow).sort(),[3,5]);
 assert.equal(ok(rt.api('state',{},cust)).historicalLedger.length,1);
});

test('a historical batch grows a real-sized sheet past its initial 1000-row capacity',()=>{
 const {rt,acc}=boot();
 const input=payload(Array.from({length:1100},(_,i)=>row(String(i+1),i+1)),'d');
 const result=ok(rt.api('commitImport',input,acc));assert.equal(result.count,1100);
 const ledger=ok(rt.api('state',{},acc)).historicalLedger;
 assert.equal(ledger.length,1100);assert.equal(new Set(ledger.map(r=>r.id)).size,1100);
 assert.equal(ledger.reduce((sum,r)=>sum+r.debit,0),1100*1101/2);
 assert.ok(rt.sheets.get('HistoricalLedger').getMaxRows()>=1101);
 const replay=ok(rt.api('previewImport',input,acc));assert.equal(replay.controls.duplicateRows,1100);
 assert.equal(replay.records.length,0);
});

test('all rejected personal spending closes its cover without a zero journal or company debt',()=>{
 const {rt,acc,cust}=boot();const st=ok(rt.api('state',{},acc));
 ok(rt.api('saveSettings',{settings:st.settings,categories:st.categories,confirm:true},acc));
 const date=st.today;
 const exp=ok(rt.api('saveExpense',{draft:{date,amount:250000,description:'synthetic personal expense',categoryId:'food',method:'cash',paymentSource:'personal'}},cust));
 const cover=ok(rt.api('submitCover',{from:date,to:date},cust));
 const closed=ok(rt.api('decideCover',{id:cover.id,outcome:'approve',decisions:{[exp.id]:{status:'rejected',reason:'هزینه شخصی خارج از تعهد شرکت'}}},acc));
 assert.equal(closed.status,'rejected');assert.equal(closed.voucher,null);
 const state=ok(rt.api('state',{},acc));
 assert.equal(state.expenses.find(e=>e.id===exp.id).status,'rejected');
 const final=state.covers.find(c=>c.id===cover.id);assert.equal(final.snapshot.items[0].status,'rejected');
 assert.equal(rt.api('setVoucherNo',{id:cover.id,no:'123'},acc).ok,false);
 assert.equal(rt.api('markPosted',{id:cover.id,confirm:true},acc).ok,false);
 assert.equal(rt.api('decideCover',{id:cover.id,outcome:'approve'},acc).ok,false);
 const ledger=ok(rt.api('ledger',{fund:'yousefi'},acc));assert.equal(ledger.closingBalance,0);assert.equal(ledger.closingPersonal,0);
});
