// Accountant movement view and explicit, source-preserving historical imports.
import { state, call } from './store.js';
import { ui, $, $$, esc, can, activeFundId, custodians, memberName, fm, fmPlain, toast, modal, chip } from './core.js';
import { saveOpening, recordSettlement, commitImport } from './actions.js';
import { fundBalance, SETTLEMENT_KINDS, normalizeDigits } from './rules.js';
import { buildFundLedger, reconcileHistoricalLedger, selectHistoricalRows } from './ledger.js';
import { parseJ, addDaysJ, todayJ } from './jalali.js';
import { go } from './chat.js';

const kindNames = { opening:'مانده آغاز کار', charge:'شارژ', expense:'هزینه از تنخواه', personal_expense:'هزینه شخصی', ...SETTLEMENT_KINDS };
const norm = v => normalizeDigits(v).replace(/\u200c/g,' ').trim();
const amountInput = (text, signed = false) => {
  const s = norm(text).replace(/[٬,\s]/g,'');
  if (!(signed ? /^-?\d+$/ : /^\d+$/).test(s)) return null;
  const n=Number(s); return Number.isSafeInteger(n) && (signed || n>0) ? n : null;
};
const card=(label,value)=>`<div class="panel"><small class="muted">${esc(label)}</small><h3>${esc(fm(value))}</h3></div>`;

export function renderLedger(view) {
  const fid=activeFundId();
  if(!fid){view.innerHTML='<div class="empty">ابتدا تنخواه‌دار را تعریف کنید.</div>';return;}
  ui.ledgerFilter ||= {from:'',to:''}; const filter=ui.ledgerFilter;
  const charges=state.charges.filter(c=>c.custodian===fid),expenses=state.expenses.filter(e=>e.custodian===fid);
  const settlements=(state.settlements||[]).filter(s=>s.custodian===fid),opening=(state.openings||[]).find(o=>o.custodian===fid)||null;
  const balances=fundBalance(charges,expenses,opening,settlements);
  const ledger=buildFundLedger({charges,expenses,opening,settlements,...filter});
  const history=(state.historicalLedger||[]).filter(r=>r.custodian===fid);
  const historyYears=[...new Set(history.map(r=>String(r.date).slice(0,4)))].sort().reverse();
  const year=historyYears.includes(ui.historyYear)?ui.historyYear:historyYears[0]||''; ui.historyYear=year;
  const historyFilter={...filter,fiscalYear:year};
  const historical=reconcileHistoricalLedger(history,historyFilter);
  let running=historical.opening;
  const historicalRows=historical.rows.map(r=>({...r,balance:running+=r.debit-r.credit}));
  view.innerHTML=`<header class="vh"><div><h1>گردش و مانده تنخواه</h1><p>${esc(memberName(fid))} · همهٔ مبالغ ریال</p></div>
    ${can('allFunds')?`<label class="fund-pick">تنخواه<select id="ledgerFund">${custodians().map(m=>`<option value="${esc(m.id)}" ${m.id===fid?'selected':''}>${esc(m.name)}</option>`).join('')}</select></label>`:''}</header>
    <div class="cards">${card('مانده نقد عملیاتی فعلی',balances.balance)}${card('طلب شخصی تأییدشده و پرداخت‌نشده',balances.personalBalance)}${card('مطالبات شرکت بابت هزینه ردشده',balances.rejectedDebt)}</div>
    <p class="muted">پرداخت از حساب شخصی از نقد تنخواه کم نمی‌شود. رد هزینه پول خرج‌شده را به تنخواه برنمی‌گرداند.</p>
    <div class="toolbar"><label>از تاریخ<input id="ledgerFrom" dir="ltr" placeholder="1405/01/01" value="${esc(filter.from)}"></label><label>تا تاریخ<input id="ledgerTo" dir="ltr" placeholder="1405/12/29" value="${esc(filter.to)}"></label><button class="btn" id="ledgerFilter">نمایش بازه</button><button class="btn ghost" id="ledgerReset">همه تاریخ‌ها</button>
    ${can('charge')?`<button class="btn" id="openSettlement">ثبت تسویه</button>${!opening?'<button class="btn" id="openOpening">مانده آغاز کار</button>':''}`:''}
    ${can('settings')?'<button class="btn primary" id="openHistoryImport">ورود دفتر سپیدار</button>':''}</div>
    <section class="panel"><h2>گردش عملیاتی برنامه</h2><p>مانده ابتدای بازه: ${esc(fm(ledger.openingBalance))} · ورودی: ${esc(fm(ledger.cashIn))} · خروجی: ${esc(fm(ledger.cashOut))} · مانده انتهای بازه: ${esc(fm(ledger.closingBalance))}</p>
    ${opening?`<p class="muted">مانده آغاز کار در پایان ${esc(opening.date)}: ${esc(fm(opening.amount))} · مبنا: ${esc(opening.source?.note||'')}</p>`:'<p class="warn-t">مانده آغاز کار ثبت نشده؛ مانده فعلی فقط از گردش‌های ثبت‌شده در برنامه محاسبه می‌شود.</p>'}
    ${ledger.rows.length?`<div class="table-wrap"><table class="stack"><thead><tr><th>تاریخ</th><th>رویداد</th><th>شرح / رسید</th><th>ورود نقد</th><th>خروج نقد</th><th>مانده نقد</th><th>وضعیت</th></tr></thead><tbody>${ledger.rows.map(r=>`<tr><td>${esc(r.date)}</td><td>${esc(kindNames[r.kind]||r.kind)}</td><td>${esc(r.description||r.note||'')}<small>${esc(r.reference||'')}</small>${r.kind==='personal_expense'?`<small>مبلغ شخصی: ${esc(fm(r.amount))}</small>`:''}</td><td class="num">${r.cashEffect>0?esc(fm(r.cashEffect)):'—'}</td><td class="num">${r.cashEffect<0?esc(fm(-r.cashEffect)):'—'}</td><td class="num">${esc(fm(r.balance))}</td><td>${r.status?chip(r.status):'ثبت شده'}</td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">در این بازه گردش عملیاتی وجود ندارد.</p>'}</section>
    <section class="panel"><h2>دفتر تاریخی سپیدار</h2>${historyYears.length?`<label>سال دفتر<select id="historyYear">${historyYears.map(y=>`<option value="${esc(y)}" ${y===year?'selected':''}>${esc(y)}</option>`).join('')}</select></label>`:''}<p class="muted">این دفتر مرجع تطبیق است. ورود آن شارژ یا وجه نقد تازه ایجاد نمی‌کند. مانده دفتری ممکن است با نقد واقعی تفاوت داشته باشد.</p>
    ${history.length?`<p>مانده ابتدای بازه: ${esc(fm(historical.opening))} · بدهکار: ${esc(fm(historical.debit))} · بستانکار: ${esc(fm(historical.credit))} · مانده دفتری: ${esc(fm(historical.closing))}</p>
    <div class="table-wrap"><table class="stack"><thead><tr><th>تاریخ / سند</th><th>شرح</th><th>بدهکار</th><th>بستانکار</th><th>مانده</th><th>منبع</th></tr></thead><tbody>${historicalRows.map(r=>`<tr><td>${esc(r.date)}<small>سند ${esc(r.documentNo)}</small></td><td>${esc(r.description)}</td><td class="num">${esc(fm(r.debit))}</td><td class="num">${esc(fm(r.credit))}</td><td class="num">${esc(fm(r.balance))}</td><td><small>${esc(r.raw?.sourceFile||'دفتر')} · سطر ${esc(r.sourceRow)}</small></td></tr>`).join('')}</tbody></table></div>`:'<p class="muted">دفتر تاریخی برای این تنخواه‌دار وارد نشده است.</p>'}</section>`;
  $('#ledgerFund',view)?.addEventListener('change',e=>{ui.fund=e.target.value;go('ledger');});
  $('#ledgerFilter',view).onclick=()=>{
    const from=$('#ledgerFrom',view).value.trim(),to=$('#ledgerTo',view).value.trim();
    const f=from?parseJ(norm(from)):'',t=to?parseJ(norm(to)):'';
    if(from&&!f||to&&!t||f&&t&&f>t)return toast('تاریخ یا ترتیب بازه معتبر نیست.','bad');
    if(history.length&&f&&t&&f.slice(0,4)!==t.slice(0,4))return toast('دفتر تاریخی هر سال را جدا تطبیق دهید؛ بازه یک‌سال را انتخاب کنید.','bad');
    const requestedYear=(f||t).slice(0,4);if(historyYears.includes(requestedYear))ui.historyYear=requestedYear;
    ui.ledgerFilter={from:f,to:t};go('ledger');
  };
  $('#historyYear',view)?.addEventListener('change',e=>{ui.historyYear=e.target.value;go('ledger');});
  $('#ledgerReset',view).onclick=()=>{ui.ledgerFilter={from:'',to:''};go('ledger');};
  $('#openOpening',view)?.addEventListener('click',()=>openingForm(fid));
  $('#openSettlement',view)?.addEventListener('click',()=>settlementForm(fid,balances));
  $('#openHistoryImport',view)?.addEventListener('click',openHistoricalImport);
}

function openingForm(fid){
  modal(`<h3>مانده آغاز کار ${esc(memberName(fid))}</h3><p>نقد واقعی پایان روز قبل از شروع را پس از تطبیق با دفاتر وارد کنید. مانده دفتری به‌تنهایی مبنای وجه نقد نیست.</p><div class="grid2">
    <label>تاریخ برش؛ پایان روز<input id="openingDate" dir="ltr" value="${esc(addDaysJ(state.today||todayJ(),-1))}"></label><label>مانده نقد تأییدشده (ریال)<input id="openingAmount" inputmode="numeric" placeholder="مثلاً 25000000"></label>
    <label class="span2">مبنای تطبیق<textarea id="openingNote" maxlength="500" rows="3" placeholder="شمارش وجه، هزینه‌های ثبت‌نشده و تأیید حسابدار"></textarea></label>
    <label>مرجع سند / صورت تطبیق<input id="openingReference" maxlength="200"></label><label>دفتر مبنا<select id="openingBatch"><option value="">بدون پیوند دفتر</option>${(state.importBatches||[]).map(b=>`<option value="${esc(b.id)}">${esc(b.fileName)} · ${esc(b.to)}</option>`).join('')}</select></label></div>
    <label class="row"><input type="checkbox" id="openingConfirmed">مبلغ و تاریخ برش را تطبیق داده‌ام و تأیید می‌کنم.</label><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="saveOpening">ثبت مانده آغاز کار</button></div>`,d=>{
      $('[data-x]',d).onclick=()=>d.close();
      $('#saveOpening',d).onclick=async e=>{
        const amount=amountInput($('#openingAmount',d).value,true),date=parseJ(norm($('#openingDate',d).value)),note=$('#openingNote',d).value.trim();
        if(amount===null||!date||!note||!$('#openingConfirmed',d).checked)return toast('مبلغ صحیح، تاریخ، مبنا و تأیید را کامل کنید.','bad');
        const button=e.currentTarget;button.disabled=true;
        try{await saveOpening({fund:fid,date,amount,source:{note,reference:$('#openingReference',d).value},batchId:$('#openingBatch',d).value,confirm:true});d.close();toast('مانده آغاز کار ثبت شد.','ok');}catch(err){button.disabled=false;toast(err.message,'bad');}
      };
    });
}

function settlementForm(fid,balances){
  const limits={cash_return:balances.balance,personal_reimbursement:balances.personalBalance,rejected_recovery:balances.rejectedDebt};
  modal(`<h3>ثبت تسویه ${esc(memberName(fid))}</h3><div class="grid2"><label>نوع تسویه<select id="settlementKind">${Object.entries(SETTLEMENT_KINDS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label><label>تاریخ<input id="settlementDate" dir="ltr" value="${esc(state.today||todayJ())}"></label><label>مبلغ (ریال)<input id="settlementAmount" inputmode="numeric"></label><label>شناسه یا شرح رسید<input id="settlementReference" maxlength="120"></label><label class="span2">یادداشت<input id="settlementNote" maxlength="300"></label></div><p id="settlementLimit" class="muted"></p><div class="row end"><button class="btn ghost" data-x>انصراف</button><button class="btn primary" id="saveSettlement">ثبت تسویه انجام‌شده</button></div>`,d=>{
    $('[data-x]',d).onclick=()=>d.close();
    const show=()=>{const kind=$('#settlementKind',d).value;$('#settlementLimit',d).textContent=`حد قابل ثبت: ${fm(Math.max(0,limits[kind]))} · ${kind==='cash_return'?'وجه تنخواه به شرکت برگشته و نقد تنخواه کم می‌شود.':kind==='rejected_recovery'?'وجه از شخص وصول شده و به تنخواه برمی‌گردد.':'شرکت طلب شخص را پرداخت کرده؛ نقد تنخواه تغییر نمی‌کند.'}`;};show();$('#settlementKind',d).onchange=show;
    $('#saveSettlement',d).onclick=async e=>{const amount=amountInput($('#settlementAmount',d).value),date=parseJ(norm($('#settlementDate',d).value)),reference=$('#settlementReference',d).value.trim(),kind=$('#settlementKind',d).value;
      if(amount===null||!date||!reference)return toast('مبلغ، تاریخ و مرجع تسویه را کامل کنید.','bad');
      if(amount>limits[kind])return toast('مبلغ از مانده قابل تسویه بیشتر است.','bad');
      const button=e.currentTarget;button.disabled=true;try{await recordSettlement({fund:fid,kind,date,amount,reference,note:$('#settlementNote',d).value});d.close();toast('تسویه ثبت شد.','ok');}catch(err){button.disabled=false;toast(err.message,'bad');}
    };
  });
}

const mappingFields=[['date','تاریخ سند'],['documentNo','شماره سند'],['accountCode','کد معین'],['detailCode','کد تفصیلی'],['debit','بدهکار'],['credit','بستانکار'],['description','شرح'],['sourceId','شناسه سند مبنا'],['sourceLine','شماره ردیف سند']];
const headerAliases={date:['تاریخ سند','date'],documentNo:['شماره سند'],accountCode:['SLCode','کد معین'],detailCode:['DLCode','کد تفصیلی'],debit:['بدهکار'],credit:['بستانکار'],description:['شرح'],sourceId:['VoucherRef'],sourceLine:['شماره']};
const detectMapping=headers=>Object.fromEntries(mappingFields.map(([key])=>[key,headers.findIndex(h=>(headerAliases[key]||[]).some(a=>norm(a).toLowerCase()===norm(h).toLowerCase()))]));

export function openHistoricalImport(){
  if(!can('settings'))return;
  let wb=null,file=null,hash='',sheet='',rawRows=[],config=null,preview=null,payload=null;
  modal('<h3>ورود دفتر تاریخی سپیدار</h3><p>فایل Excel قدیمی یا جدید را انتخاب کنید؛ ابتدا ستون‌ها و کنترل جمع‌ها بررسی می‌شود.</p><input id="historyFile" type="file" accept=".xls,.xlsx"><div id="importWork"></div><div class="row end"><button class="btn ghost" data-x>بستن</button></div>',d=>{
    $('[data-x]',d).onclick=()=>d.close();
    const work=$('#importWork',d);
    const drawMapping=()=>{
      const headerRow=config?.headerRow||1;
      rawRows=globalThis.XLSX.utils.sheet_to_json(wb.Sheets[sheet],{header:1,defval:'',raw:true});
      if(rawRows.length>200000)throw new Error('فایل بسیار بزرگ است؛ ابتدا گزارش معین تنخواه را از سپیدار بگیرید.');
      const headers=rawRows[headerRow-1]||[];
      const map=config?.mapping||detectMapping(headers);
      const observedYear=norm(rawRows[headerRow]?.[map.date]||'').match(/^(1[34]\d{2})/)?.[1]||(state.today||todayJ()).slice(0,4);
      config={headerRow,mapping:map,calendar:config?.calendar||'jalali',unit:config?.unit||'rial',scope:config?.scope||'all',account:config?.account||state.settings.pettyCode||'',year:config?.year||observedYear};
      preview=null;payload=null;
      work.innerHTML=`<p class="muted">${esc(file.name)} · ${rawRows.length.toLocaleString('fa-IR')} سطر فایل</p><div class="grid2">
        <label>شیت<select id="importSheet">${wb.SheetNames.map(n=>`<option ${n===sheet?'selected':''} value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label><label>شماره سطر عنوان<input id="importHeader" type="number" min="1" value="${headerRow}"></label>
        <label>واحد مبالغ<select id="importUnit"><option value="rial" ${config.unit==='rial'?'selected':''}>ریال</option><option value="toman" ${config.unit==='toman'?'selected':''}>تومان (تبدیل دقیق به ریال)</option></select></label><label>تقویم تاریخ<select id="importCalendar">${[['jalali','شمسی'],['gregorian','میلادی متنی'],['excel1900','عدد سریال Excel 1900'],['excel1904','عدد سریال Excel 1904']].map(([k,v])=>`<option value="${k}" ${config.calendar===k?'selected':''}>${v}</option>`).join('')}</select></label>
        <label>معین تنخواه؛ فقط این حساب وارد می‌شود<input id="importAccount" dir="ltr" value="${esc(config.account)}"></label><label>سال مالی مبنا<input id="importYear" dir="ltr" value="${esc(config.year)}"></label>
        <label class="span2">دامنه اشخاص<select id="importScope"><option value="all" ${config.scope==='all'?'selected':''}>همه تفصیلی‌های این معین؛ نگاشت‌های ناقص گزارش شود</option><option value="mapped" ${config.scope==='mapped'?'selected':''}>فقط تفصیلی‌های دارای کاربر برنامه</option><option value="fund" ${config.scope==='fund'?'selected':''}>فقط ${esc(memberName(activeFundId()))}</option></select></label></div>
        <details open><summary>نگاشت ستون‌های فایل</summary><div class="grid2">${mappingFields.map(([key,label])=>`<label>${label}<select data-map="${key}"><option value="-1">انتخاب نشده</option>${headers.map((h,i)=>`<option value="${i}" ${map[key]===i?'selected':''}>${i+1} · ${esc(h||'ستون بی‌عنوان')}</option>`).join('')}</select></label>`).join('')}</div></details>
        <p class="muted">در قالب شناخته‌شده، VoucherRef و شماره ردیف سند با هم شناسه می‌سازند. دفتر تازه سطرهای بدون تغییر را دوباره ثبت نمی‌کند؛ تغییر یک شناسه موجود برای بررسی متوقف می‌شود.</p>
        <div class="row end"><button class="btn primary" id="previewHistory">بررسی و پیش‌نمایش</button></div><div id="historyPreview"></div>`;
      $('#importSheet',d).onchange=e=>{sheet=e.target.value;config=null;drawMapping();};
      $('#importHeader',d).onchange=e=>{const n=Number(e.target.value);if(!Number.isInteger(n)||n<1||n>rawRows.length)return toast('شماره سطر عنوان معتبر نیست.','bad');config.headerRow=n;config.mapping=null;drawMapping();};
      const invalidate=()=>{preview=null;payload=null;$('#historyPreview',d).innerHTML='';};
      $$('[data-map]',d).forEach(s=>s.onchange=()=>{config.mapping[s.dataset.map]=Number(s.value);invalidate();});
      for(const [id,key] of [['importUnit','unit'],['importCalendar','calendar'],['importAccount','account'],['importYear','year'],['importScope','scope']])$('#'+id,d).onchange=e=>{config[key]=e.target.value;invalidate();};
      $('#previewHistory',d).onclick=async e=>{
        const button=e.currentTarget;button.disabled=true;
        try{
          const mapping=Object.fromEntries(Object.entries(config.mapping).filter(([k,v])=>k!=='sourceLine'&&v>=0));
          if(config.mapping.sourceId>=0&&config.mapping.sourceLine>=0)mapping.sourceId=[config.mapping.sourceId,config.mapping.sourceLine];
          const selected=selectHistoricalRows(rawRows,mapping,[norm(config.account)],{headerRow:config.headerRow});
          const known=new Set((state.members||[]).filter(m=>m.role==='custodian'&&m.detailCode).map(m=>String(m.detailCode)));
          const current=(state.members||[]).find(m=>m.id===activeFundId())?.detailCode;
          const unmapped=[...new Set(selected.rows.slice(config.headerRow).map(r=>norm(r[mapping.detailCode])).filter(c=>!known.has(c)))];
          const scopeRows=selected.rows.slice(0,config.headerRow),rowNumbers=selected.rowNumbers.slice(0,config.headerRow);
          for(let i=config.headerRow;i<selected.rows.length;i++){
            const code=norm(selected.rows[i][mapping.detailCode]);
            if(config.scope==='mapped'&&!known.has(code)||config.scope==='fund'&&code!==current)continue;
            scopeRows.push(selected.rows[i]);rowNumbers.push(selected.rowNumbers[i]);
          }
          if(scopeRows.length-config.headerRow>2000)throw new Error('بیش از ۲۰۰۰ ردیف انتخاب شده؛ دامنه را به یک تنخواه‌دار محدود کنید.');
          if(scopeRows.length===config.headerRow)throw new Error('ردیفی با این معین و دامنه پیدا نشد.');
          const selection={...selected.selection,selectedRows:scopeRows.length-config.headerRow,excludedDetailRows:selected.rows.length-scopeRows.length,scope:config.scope,unmappedDetailCodes:unmapped};
          payload={rows:scopeRows,mapping,unit:config.unit,source:{fileHash:hash,fileName:file.name,sheet,headerRow:config.headerRow,rowNumbers,selection,calendar:config.calendar,system:'sepidar',fiscalYear:norm(config.year),openingDescriptions:['ثبت بابت سند افتتاحیه']}};
          preview=await call('previewImport',payload);drawPreview();
        }catch(err){toast(err.message,'bad');}finally{button.disabled=false;}
      };
    };
    const drawPreview=()=>{
      const area=$('#historyPreview',d),c=preview.controls,s=payload.source.selection;
      area.innerHTML=`<hr><h4>کنترل ورود</h4><p>ردیف‌های انتخاب‌شده: ${c.inputRows.toLocaleString('fa-IR')} · تازه و معتبر: ${c.acceptedRows.toLocaleString('fa-IR')} · قبلاً موجود: ${c.duplicateRows.toLocaleString('fa-IR')} · خطادار: ${c.invalidRows.toLocaleString('fa-IR')}</p>
        <p>جمع بدهکار ردیف‌های تازه: ${esc(fm(c.acceptedDebit))} · جمع بستانکار: ${esc(fm(c.acceptedCredit))}</p>
        <p class="muted">${s.excludedAccountRows.toLocaleString('fa-IR')} ردیف سایر حساب‌ها و ${s.excludedDetailRows.toLocaleString('fa-IR')} ردیف بیرون از دامنه اشخاص وارد نمی‌شود. دفتر تاریخی لازم نیست بدهکار و بستانکار برابر داشته باشد.</p>
        ${s.unmappedDetailCodes.length?`<p class="warn-t">تفصیلی بدون کاربر متناظر: ${esc(s.unmappedDetailCodes.join('، '))}. برای ورود این اشخاص، در بخش افراد کاربر با همین کد تفصیلی تعریف کنید.</p>`:''}
        ${preview.alreadyImported?'<p class="warn-t">همه ردیف‌های انتخاب‌شده قبلاً موجودند؛ ثبت تکراری انجام نمی‌شود.</p>':''}
        ${preview.exceptions.length?`<details open><summary>${preview.exceptions.length.toLocaleString('fa-IR')} نتیجه بررسی؛ نمایش ۴۰ مورد اول</summary><ul>${preview.exceptions.slice(0,40).map(x=>`<li class="${x.blocking?'bad-t':'warn-t'}">سطر ${esc(x.sourceRow)}: ${esc(x.message)}</li>`).join('')}</ul></details>`:''}
        ${preview.records.length?`<details><summary>نمونه ردیف‌های تازه؛ نمایش ۲۰ مورد اول</summary><div class="table-wrap"><table><thead><tr><th>سطر منبع</th><th>تاریخ / سند</th><th>تفصیلی</th><th>بدهکار</th><th>بستانکار</th></tr></thead><tbody>${preview.records.slice(0,20).map(r=>`<tr><td>${esc(r.sourceRow)}</td><td>${esc(r.date)} · ${esc(r.documentNo)}</td><td>${esc(r.detailCode)}</td><td>${esc(fm(r.debit))}</td><td>${esc(fm(r.credit))}</td></tr>`).join('')}</tbody></table></div></details>`:''}
        <label class="row"><input id="acceptImport" type="checkbox">دامنه اشخاص، واحد، جمع‌ها و نتیجه بررسی را تأیید می‌کنم.</label>
        ${preview.requiresReview?'<label class="row"><input id="acceptImportWarnings" type="checkbox">موارد مشابه و ردیف‌های کنارگذاشته‌شده را بررسی کرده‌ام.</label>':''}
        <div class="row end"><button class="btn primary" id="commitHistory" ${!preview.canCommit||preview.alreadyImported?'disabled':''}>ثبت ${c.acceptedRows.toLocaleString('fa-IR')} ردیف تازه</button></div>`;
      $('#commitHistory',d).onclick=async e=>{
        if(!$('#acceptImport',d).checked||preview.requiresReview&&!$('#acceptImportWarnings',d).checked)return toast('نتیجه پیش‌نمایش و موارد نیازمند بررسی را تأیید کنید.','bad');
        const button=e.currentTarget;button.disabled=true;
        try{const result=await commitImport({...payload,confirm:true,acceptWarnings:preview.requiresReview});d.close();toast(`${result.count.toLocaleString('fa-IR')} ردیف دفتر تاریخی ثبت شد؛ وجه نقد تغییر نکرد.`,'ok');}catch(err){button.disabled=false;toast(err.message,'bad');}
      };
    };
    $('#historyFile',d).onchange=async e=>{
      const candidate=e.target.files[0];if(!candidate)return;
      try{
        if(!globalThis.XLSX)throw new Error('ابزار خواندن Excel هنوز بارگیری نشده؛ دوباره تلاش کنید.');
        if(candidate.size>20*1024*1024)throw new Error('فایل بیش از ۲۰ مگابایت است؛ گزارش معین تنخواه را جدا بگیرید.');
        work.innerHTML='<p class="muted">در حال خواندن فایل و شناسایی ستون‌ها…</p>';
        const bytes=await candidate.arrayBuffer();
        if(!globalThis.crypto?.subtle)throw new Error('برای ثبت اثر انگشت فایل، برنامه را روی HTTPS باز کنید.');
        hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');
        wb=globalThis.XLSX.read(bytes,{type:'array',cellDates:false});file=candidate;sheet=wb.SheetNames[0];config=null;drawMapping();
      }catch(err){work.innerHTML=`<p class="bad-t">${esc(err.message)}</p>`;toast(err.message,'bad');}
    };
  });
}
