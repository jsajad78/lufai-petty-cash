// End-to-end smoke test for the petty cash worker, run with `npm test`.
// It builds the worker, boots the local SQLite/R2 runtime on a scratch folder,
// and drives the real HTTP surface: bootstrap, membership, charges, expenses,
// covers, approvals, Sepidar XLS and downloads.
import { rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { localRuntime } from './local-runtime.mjs';

await import('./build.mjs');
const { default: worker } = await import('../dist/server/index.js');

const mode = '.preview/smoke';
await rm(mode, { recursive: true, force: true });
const env = await localRuntime(mode);

const password = 'smoke-test-pass-1234';
const passwords = { admin: 'zaradmin', bagherzade: 'zbagherzade', yousefi: 'zyousefi' };
const ownerEmail = 'admin@zaryaal.app';
const custodianEmail = 'yousefi@zaryaal.app';
const accountantEmail = 'bagherzade@zaryaal.app';
env.ZARYAAL_OWNER_EMAIL = ownerEmail;
const persian = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Tehran',
});
const parts = Object.fromEntries(persian.formatToParts(new Date()).map(part => [part.type, part.value]));
const today = parts.year + '/' + parts.month + '/' + parts.day;

let passed = 0;
function check(condition, label) {
  if (!condition) throw new Error('✗ ' + label);
  passed++;
  console.log('✓ ' + label);
}

function client(actor, address) {
  let cookie = '';
  return async (method, path, body) => {
    const headers = {
      ...(actor ? { 'oai-authenticated-user-id': actor, 'oai-authenticated-user-email': address } : {}),
      'oai-authenticated-user-full-name': encodeURIComponent('کاربر آزمایشی'),
      'oai-authenticated-user-full-name-encoding': 'percent-encoded-utf-8',
      origin: 'http://localhost',
      'sec-fetch-site': 'same-origin',
    };
    if (cookie) headers.cookie = cookie;
    let payload;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await worker.fetch(new Request('http://localhost' + path, { method, headers, body: payload }), env);
    const set = response.headers.get('set-cookie');
    if (set && !set.includes('Max-Age=0')) cookie = set.split(';')[0];
    return response;
  };
}

const json = async response => ({ status: response.status, body: await response.json().catch(() => null) });
const pdf = text => new File([Buffer.from('%PDF-1.4\n' + text + '\n%%EOF')], 'doc.pdf', { type: 'application/pdf' });
const signIn = (client, identifier) => client('POST', '/api/auth/login', { identifier, password: passwords[identifier] });

try {
  const provision = await worker.fetch(new Request('http://localhost/'), env);
  check(provision.ok, 'صفحهٔ اول سه حساب ثابت را می‌سازد');

  const guest = client();
  const context = await json(await guest('GET', '/api/auth/context'));
  check(context.status === 200 && context.body.usernameOnly === true, 'فرم ورود با نام کاربری باز می‌شود');
  check((await guest('GET', '/api/state')).status === 401, 'بدون ورود به داده‌های تنخواه دسترسی نیست');

  const owner = client();
  check((await json(await owner('POST', '/api/auth/login', { identifier: 'admin', password: 'wrong' }))).status === 400,
    'رمز نادرست رد می‌شود');
  check((await json(await signIn(owner, 'admin'))).body.status === 'signed-in', 'مدیر با admin/zaradmin وارد می‌شود');

  let state = await json(await owner('GET', '/api/state'));
  check(state.status === 200 && state.body.user.role === 'owner', 'حساب admin نقش مدیر دارد');
  check(state.body.target === custodianEmail && state.body.config.ceiling === 0, 'مدیر روی تنخواه یوسفی شروع می‌کند');

  const chart = await json(await owner('POST', '/api/catalog', [
    { level: 'general', code: '10', name: 'دارایی‌ها', parent: '' },
    { level: 'subsidiary', code: '1010', name: 'تنخواه', parent: '10' },
    { level: 'detail', code: '1010001', name: 'تنخواه‌دار', parent: '' },
    { level: 'general', code: '70', name: 'هزینه‌ها', parent: '' },
    { level: 'subsidiary', code: '7010', name: 'ملزومات', parent: '70' },
    { level: 'detail', code: '701001', name: 'ملزومات اداری', parent: '' },
    { level: 'subsidiary', code: '7011', name: 'هزینه آزمایشی جایگزین', parent: '70' },
    { level: 'detail', code: '001002', name: 'تفصیلی آزمایشی جایگزین', parent: '' },
    { level: 'subsidiary', code: '1011', name: 'تنخواه آزمایشی جایگزین', parent: '10' },
  ]));
  check(chart.status === 200, 'فهرست کدهای سپیدار ذخیره می‌شود');

  const settings = await json(await owner('POST', '/api/settings', {
    company: 'لوفای آزمایشی', ceiling: 5000000, receipt_only_limit: 300000,
    auto_cover_balance: 0, petty_code: '1010', receivable_code: '1110', next_no: 1,
  }));
  check(settings.status === 200, 'تنظیمات تنخواه ذخیره می‌شود');

  const category = await json(await owner('POST', '/api/category', { name: 'ملزومات', code: '7010', detail: '701001', active: true }));
  check(category.status === 200, 'دسته هزینه با کد سپیدار ساخته می‌شود');
  state = await json(await owner('GET', '/api/state'));
  const categoryId = state.body.categories.find(entry => entry.name === 'ملزومات')?.id;
  check(Boolean(categoryId), 'دسته هزینه در حالت برنامه دیده می‌شود');

  const custodian = client();
  const custodianLogin = await json(await signIn(custodian, 'yousefi'));
  check(custodianLogin.status === 200 && custodianLogin.body.status === 'signed-in', 'تنخواه‌دار با yousefi/zyousefi وارد می‌شود');

  let custodianState = await json(await custodian('GET', '/api/state'));
  check(custodianState.status === 200 && custodianState.body.target === custodianEmail, 'تنخواه‌دار روی تنخواه خودش قرار می‌گیرد');
  check(custodianState.body.members.length === 1 && custodianState.body.config.ceiling === 5000000, 'تنخواه‌دار فقط خودش را می‌بیند و سقف را می‌خواند');
  check(custodianState.body.funds.length === 1 && custodianState.body.funds[0].email === custodianEmail &&
    custodianState.body.funds[0].balance === 0, 'تنخواه‌دار در نمای کلی فقط تنخواه خودش را می‌بیند');
  check(custodianState.body.categories.every(entry => entry.active) &&
    custodianState.body.categories.some(entry => entry.name === 'ملزومات'), 'دسته‌های فعال برای تنخواه‌دار خوانده می‌شوند');

  const detail = await json(await owner('POST', '/api/detail', { fund: custodianEmail, code: '1010001' }));
  check(detail.status === 200, 'کد تفصیلی تنخواه‌دار ذخیره می‌شود');
  const charge = await json(await owner('POST', '/api/charge', {
    id: randomUUID(), fund: custodianEmail, amount: 1000000, date: today, method: 'transfer', reference: 'CHG-1',
  }));
  check(charge.status === 200, 'مدیر تنخواه را شارژ می‌کند');

  state = await json(await owner('GET', '/api/state?fund=' + encodeURIComponent(custodianEmail)));
  check(state.body.target === custodianEmail && state.body.summary.charged === 1000000, 'حسابدار مانده تنخواه‌دار را می‌بیند');
  const fundCard = state.body.funds.find(fund => fund.email === custodianEmail);
  check(Array.isArray(state.body.funds) && fundCard && fundCard.detail === '1010001' && fundCard.charged === 1000000 &&
    fundCard.balance === fundCard.charged - fundCard.spent - fundCard.personal,
    'نمای کلی همه تنخواه‌داران با مانده و کد تفصیلی محاسبه می‌شود');
  check(!state.body.funds.some(fund => fund.email === ownerEmail), 'مدیر در نمای تنخواه‌داران شمرده نمی‌شود');

  const office = await json(await owner('POST', '/api/centers', { entries: [
    { code: '0101', name: 'دفتر آزمایشی' }, { code: '0202', name: 'فروشگاه آزمایشی' },
  ] }));
  check(office.status === 200, 'مدیر فهرست مراکز هزینه را تنظیم می‌کند');
  state = await json(await owner('GET', '/api/state'));
  const [firstCenter, secondCenter] = state.body.centers;
  const assign = await json(await owner('POST', '/api/centers/assign', {
    fund: custodianEmail, centers: [firstCenter.id, secondCenter.id],
  }));
  check(assign.status === 200, 'مدیر دو مرکز قابل انتخاب برای تنخواه تعیین می‌کند');
  const blocked = await json(await custodian('POST', '/api/centers/assign', { centers: [] }));
  check(blocked.status === 403, 'تنخواه‌دار نمی‌تواند تخصیص مرکز را تغییر دهد');
  const privateSettings = await json(await custodian('GET', '/api/catalog'));
  check(privateSettings.status === 403, 'تنخواه‌دار کدینگ و نگاشت حساب‌ها را نمی‌بیند');
  const foreignFund = await json(await custodian('GET', '/api/state?fund=' + encodeURIComponent(ownerEmail)));
  check(foreignFund.status === 403, 'تنخواه‌دار به تنخواه شخص دیگر دسترسی ندارد');
  const ruleOnly = await json(await owner('POST', '/api/settings', { receipt_only_limit: 350000 }));
  state = await json(await owner('GET', '/api/state'));
  check(ruleOnly.status === 200 && state.body.config.petty_code === '1010' && state.body.config.receipt_only_limit === 350000,
    'ذخیره قواعد ثبت، حساب‌های سپیدار را تغییر نمی‌دهد');

  const addExpense = async (amount, reference = '', center, category = categoryId, send = custodian, fund = custodianEmail) => {
    const form = new FormData();
    form.set('fund', fund);
    form.set('id', randomUUID());
    form.set('amount', String(amount));
    form.set('date', today);
    form.set('category', category);
    if (center) form.set('center', center);
    form.set('method', 'cash');
    form.set('description', 'خرید ملزومات آزمایشی');
    form.set('reference', reference);
    form.set('mode', 'custodian');
    form.set('payment', pdf('receipt ' + amount));
    form.set('invoice', pdf('invoice ' + amount));
    return json(await send('POST', '/api/expense', form));
  };

  const unauthorizedCenter = await addExpense(300000, '', firstCenter.id);
  check(unauthorizedCenter.status === 403, 'ثبت مستقیم مرکز هزینه توسط تنخواه‌دار رد می‌شود');
  const firstExpense = await addExpense(300000);
  check(firstExpense.status === 200 && firstExpense.body.ok, 'تنخواه‌دار هزینه با مدرک پرداخت و فاکتور ثبت می‌کند');
  custodianState = await json(await custodian('GET', '/api/state'));
  check(custodianState.body.summary.ready === 1 && custodianState.body.expenses[0].status === 'ready', 'هزینه آماده تحویل است');
  const paymentKey = custodianState.body.expenses[0].payment_file?.key;
  check(Boolean(paymentKey), 'مدرک پرداخت به هزینه متصل است');
  check(custodianState.body.centers.length === 0 && custodianState.body.assigned.length === 0 && !custodianState.body.expenses[0].center,
    'تنخواه‌دار از فهرست مراکز بی‌نیاز است و هزینه بدون تخصیص ثبت می‌شود');

  const firstCover = await json(await custodian('POST', '/api/cover', {
    fund: custodianEmail, id: randomUUID(), expenses: [firstExpense.body.id],
  }));
  check(firstCover.status === 200 && Boolean(firstCover.body.id), 'تنخواه‌دار روکش دستی می‌سازد');

  const earlyXls = await owner('GET', '/api/cover/' + firstCover.body.id + '/xls');
  check(earlyXls.status === 409, 'خروجی سپیدار قبل از تأیید ساخته نمی‌شود');

  const accountant = client();
  const accountantLogin = await json(await signIn(accountant, 'bagherzade'));
  check(accountantLogin.status === 200 && accountantLogin.body.status === 'signed-in', 'حسابدار با bagherzade/zbagherzade وارد می‌شود');

  const accountantState = await json(await accountant('GET', '/api/state'));
  check(accountantState.status === 200 && accountantState.body.target === custodianEmail,
    'نمای پیش‌فرض حسابدار روی تنخواه‌دار است، نه ایمیل خودش');
  check(accountantState.body.expenses[0]?.id === firstExpense.body.id, 'حسابدار هزینه‌های تنخواه‌دار را می‌بیند');

  const beforeReview = await json(await accountant('GET', '/api/cover/' + firstCover.body.id));
  const expenseSeq = beforeReview.body.snapshot.items[0].seq;
  const proposal = beforeReview.body.posting;
  check(proposal.lines.length === 2 && proposal.lines[0].code === '7010' &&
    proposal.lines[0].debit === 300000 && proposal.lines[1].credit === 300000 &&
    proposal.lines[1].code === '1010' && proposal.lines[1].detail === '1010001',
    'روکش تحویل‌شده بلافاصله سند پیشنهادی متوازن به ریال دارد');
  check(proposal.issues.some(issue => issue.includes('مرکز هزینه')) && beforeReview.body.voucher_no == null,
    'پیش‌نویس پیش از تأیید مرکز ناقص را نشان می‌دهد و شماره سند نمی‌گیرد');
  const custodianCover = await json(await custodian('GET', '/api/cover/' + firstCover.body.id));
  check(custodianCover.body.posting === undefined && custodianCover.body.sepidar === undefined,
    'پیش‌نویس و کدینگ فقط برای حسابدار نمایش داده می‌شوند');
  const review = { id: firstCover.body.id, action: 'approved', number: 1, date: today };
  check((await json(await accountant('POST', '/api/review', review))).status === 400,
    'وقتی چند مرکز مجاز است، حسابدار مرکز هزینه را تعیین می‌کند');
  const draft = {
    ...review, cost_centers: { [expenseSeq]: secondCenter.id },
    sepidar: { remember: true, petty_code: '1011', custodian_code: '001002',
      rows: { [expenseSeq]: { code: '7011', detail: '' } } },
  };
  const invalidDraft = await json(await accountant('POST', '/api/review', {
    ...draft, sepidar: { ...draft.sepidar, petty_code: '990123' },
  }));
  check(invalidDraft.status === 409, 'کد معین نامعتبر در سند ویرایش‌شده پذیرفته نمی‌شود');
  const approved = await json(await accountant('POST', '/api/review', draft));
  const downloadPath = '/api/cover/' + firstCover.body.id + '/xls';
  check(approved.status === 200 && approved.body.xls_url === downloadPath,
    'ثبت سند ویرایش‌شده لینک دریافت XLS را همان لحظه برمی‌گرداند');
  const repeat = await json(await accountant('POST', '/api/review', draft));
  check(repeat.body.xls_url === downloadPath, 'ارسال دوباره همان تأیید به فایل سند ثبت‌شده می‌رسد');
  const approvedCover = await json(await accountant('GET', '/api/cover/' + firstCover.body.id));
  check(approvedCover.body.status === 'approved' && approvedCover.body.voucher_date === today, 'تاریخ سند روی روکش ثبت می‌شود');
  check(approvedCover.body.snapshot.items[0].center_code === secondCenter.code, 'مرکز تأییدشده همراه روکش بایگانی می‌شود');
  check(approvedCover.body.posting.lines[0].description.includes(secondCenter.code) && approvedCover.body.posting.issues.length === 0,
    'پس از تأیید، ردیف سند ثبت‌شده همراه روکش نمایش داده می‌شود');
  const finalLines = approvedCover.body.posting.lines;
  check(finalLines[0].code === '7011' && finalLines[0].detail === '' &&
    finalLines[1].code === '1011' && finalLines[1].detail === '001002',
    'ویرایش معین بدهکار، معین بستانکار و تفصیلی در سند نهایی ثبت می‌شود');
  state = await json(await owner('GET', '/api/state?fund=' + encodeURIComponent(custodianEmail)));
  check(state.body.config.petty_code === '1010' && state.body.detail === '1010001' &&
    state.body.categories.find(c => c.id === categoryId).code === '7010',
    'ویرایش یک سند تنظیمات پیش‌فرض حساب‌های تنخواه و هزینه را تغییر نمی‌دهد');
  const approvedExpense = await json(await custodian('GET', '/api/state'));
  check(approvedExpense.body.expenses[0].center_code === secondCenter.code, 'مرکز تأییدشده در گردش همان هزینه دیده می‌شود');
  const hiddenVoucher = await custodian('GET', '/api/cover/' + firstCover.body.id + '/xls');
  check(hiddenVoucher.status === 403, 'دانلود سند حسابداری برای تنخواه‌دار بسته است');

  const xls = await accountant('GET', '/api/cover/' + firstCover.body.id + '/xls');
  const xlsBytes = Buffer.from(await xls.arrayBuffer());
  const encodedDate = Buffer.from(today.split('').join('\0'), 'latin1');
  check(xls.status === 200 && xlsBytes.includes(encodedDate), 'فایل سپیدار تاریخ کامل سند را دارد');
  const headerBytes = name => Buffer.from(name, 'utf16le');
  check(['اقلام سند حسابداري ارز', 'اقلام سند حسابداري مبلغ ارز', 'اقلام سند حسابداري نرخ ارز']
    .every(name => xlsBytes.includes(headerBytes(name))),
    'خروجی XLS سه ستون ارزی الگوی سپیدار را هم دارد');
  check(xlsBytes.subarray(0, 8).equals(Buffer.from([0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1])) &&
    xlsBytes.subarray(0, 2).toString() !== 'PK', 'خروجی سپیدار اکسل قدیمی XLS است نه XLSX');

  const bundle = await accountant('GET', '/api/cover/' + firstCover.body.id + '/bundle');
  const zipBytes = Buffer.from(await bundle.arrayBuffer());
  check(bundle.status === 200 && zipBytes.subarray(0, 2).toString() === 'PK', 'بسته روکش و ضمائم ZIP معتبر است');
  check(zipBytes.readUInt16LE(10) === 0 && zipBytes.readUInt16LE(12) === 33 && zipBytes.readUInt32LE(14) === 0, 'هدر ZIP تاریخ معتبر DOS دارد');

  const file = await accountant('GET', '/api/file/' + paymentKey);
  check(file.status === 200 && String(file.headers.get('content-type')).includes('pdf'), 'حسابدار مدرک پرداخت را می‌خواند');

  const centerLimit = await json(await owner('POST', '/api/centers/assign', {
    fund: custodianEmail, centers: [firstCenter.id],
  }));
  check(centerLimit.status === 200, 'یک مرکز برای تخصیص خودکار هنگام تأیید باقی می‌ماند');
  const secondExpense = await addExpense(100000, '', undefined, 'other');
  const secondCover = await json(await custodian('POST', '/api/cover', {
    fund: custodianEmail, id: randomUUID(), expenses: [secondExpense.body.id],
  }));
  const secondSnapshot = await json(await accountant('GET', '/api/cover/' + secondCover.body.id));
  const secondSeq = secondSnapshot.body.snapshot.items[0].seq;
  check(secondSnapshot.body.posting.lines[0].code === '' &&
    secondSnapshot.body.posting.lines[0].description.includes(firstCenter.code) &&
    secondSnapshot.body.posting.issues.some(issue => issue.startsWith('معین')),
    'پیش‌نویس مرکز یکتا را پیشنهاد می‌دهد و حساب نامشخص را خالی نشان می‌دهد');
  const coding = { rows: { [secondSeq]: { code: '7010', detail: '701001' } } };
  const duplicate = await json(await accountant('POST', '/api/review', {
    id: secondCover.body.id, action: 'approved', number: 1, date: today, sepidar: coding,
  }));
  check(duplicate.status === 409 && String(duplicate.body?.error).includes('قبلاً'),
    'شماره سند تکراری پاسخ ۴۰۹ با پیام فارسی می‌دهد');
  const unchanged = await json(await accountant('GET', '/api/cover/' + secondCover.body.id));
  check(unchanged.body.status === 'submitted' && unchanged.body.snapshot.items[0].center_code == null,
    'تأیید ناموفق روکش و مرکز را نیمه‌کاره تغییر نمی‌دهد');
  const bookedOther = await json(await accountant('POST', '/api/review', {
    id: secondCover.body.id, action: 'approved', number: 2, date: today, sepidar: coding,
  }));
  const otherCover = await json(await accountant('GET', '/api/cover/' + secondCover.body.id));
  state = await json(await owner('GET', '/api/state'));
  check(bookedOther.status === 200 && otherCover.body.snapshot.items[0].center_code === firstCenter.code &&
    state.body.categories.find(c => c.id === 'other').code === '',
    'مرکز یکتا خودکار تخصیص می‌گیرد و حساب سایر هزینه‌ها فقط روی همان ردیف می‌نشیند');

  const history = await json(await accountant('GET', '/api/history?fund=' + encodeURIComponent(custodianEmail) + '&kind=expenses'));
  check(history.status === 200 && history.body.length === 2, 'تاریخچه بدون پارامتر before هم پاسخ می‌دهد');

  const anonymous = await worker.fetch(new Request('http://localhost/api/state', {
    headers: { 'oai-authenticated-user-id': 'anonymous', 'oai-authenticated-user-email': 'anon@smoke.invalid' },
  }), env);
  check(anonymous.status === 401, 'درخواست بدون نشست رد می‌شود');

  const forged = await worker.fetch(new Request('http://localhost/api/void', {
    method: 'POST',
    headers: {
      'oai-authenticated-user-id': 'smoke-owner', 'oai-authenticated-user-email': ownerEmail,
      origin: 'https://evil.example', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json',
    },
    body: '{}',
  }), env);
  check(forged.status === 403, 'درخواست تغییر از مبدأ دیگر رد می‌شود');

  const badDate = await json(await owner('POST', '/api/charge', {
    id: randomUUID(), fund: custodianEmail, amount: 1000, date: '1500/01/01', method: 'cash', reference: '',
  }));
  check(badDate.status === 400, 'تاریخ نامعتبر با پاسخ ۴۰۰ رد می‌شود');

  await owner('POST', '/api/settings', { auto_cover_balance: 900000 });
  const auto = await addExpense(25000);
  const autoId = auto.body.closed?.[0]?.id;
  check(auto.status === 200 && Boolean(autoId), 'رسیدن به حد مانده روکش خودکار می‌سازد');
  const automaticCover = await json(await accountant('GET', '/api/cover/' + autoId));
  check(automaticCover.body.status === 'submitted' && automaticCover.body.posting.lines[0].debit === 25000,
    'روکش خودکار هم بلافاصله سند پیشنهادی دارد');

  const settingsRoster = await json(await owner('GET', '/api/state'));
  check(settingsRoster.body.ledgerCustodians.length === 9 &&
    settingsRoster.body.ledgerCustodians.some(item => item.code === '10212' && item.name.includes('یوسفی')),
    'تفصیلی تنخواه‌داران دفاتر ۱۴۰۵ در دسترس است');
  const custodianRoster = await json(await custodian('GET', '/api/state'));
  check(custodianRoster.body.ledgerCustodians === undefined, 'فهرست تنخواه‌داران دفاتر در پنل مدیر در دسترس است');
  const ledgerCatalog = await json(await owner('GET', '/api/catalog'));
  const ledgerDetailRows = ledgerCatalog.body.filter(row => row.level === 'detail');
  check(ledgerDetailRows.some(row => row.code === '10046' && row.name.includes('قیومی')) &&
    ledgerDetailRows.some(row => row.code === '1001') && !ledgerDetailRows.some(row => row.code === '10005'),
  'فقط تفصیلی تنخواه‌داران و مراکز هزینه خودکار در کدینگ آمده‌اند');
  const duplicateDetail = await json(await owner('POST', '/api/detail', { fund: ownerEmail, code: '1010001' }));
  check(duplicateDetail.status === 409, 'یک تفصیلی به دو تنخواه وصل نمی‌شود');

  for (const route of ['/api/state', '/api/catalog', '/api/admin/records?section=members', '/api/file/' + paymentKey,
    '/api/cover/' + firstCover.body.id + '/xls']) {
    check((await client()('GET', route)).status === 401,
      'اطلاعات مالی بدون نشست در دسترس نیستند: ' + route.split('/').slice(0, 3).join('/'));
  }
  const loginContext = await json(await owner('GET', '/api/auth/context'));
  check(loginContext.body.usernameOnly === true && loginContext.body.isManager === true,
    'مدیر در فرم ورود حالت نام کاربری می‌بیند');
  const accountTest = accountant;
  const newCustodian = await json(await accountTest('POST', '/api/member', {
    name: 'مهدی نمونه', username: 'smoketest', password: 'smoke-pass-123', confirm: 'smoke-pass-123',
    detail: '701001', center: '0101', center_name: 'دفتر آزمایشی',
  }));
  check(newCustodian.status === 200, 'حسابدار تنخواه‌دار جدید را با تفصیلی و مرکز هزینه می‌سازد');
  const autoCustodian = await json(await accountTest('POST', '/api/member', {
    name: 'قیومی رضا', username: 'ghiyoumi', password: 'smoke-pass-123', confirm: 'smoke-pass-123',
  }));
  const autoFund = await json(await owner('GET', '/api/state?fund=' + encodeURIComponent('ghiyoumi@zaryaal.app')));
  check(autoCustodian.status === 200 && autoFund.body.detail === '10046',
    'تفصیلی دفاتر بر اساس نام برای تنخواه‌دار تازه خودکار ثبت می‌شود');
  await owner('POST', '/api/catalog/account', { level: 'detail', operation: 'remove', code: '10047' });
  check((await json(await accountTest('POST', '/api/member', {
    name: 'اسمعیل پور ماندانا', username: 'smokeoff', password: 'smoke-pass-123', confirm: 'smoke-pass-123',
  }))).status === 200, 'تفصیلی حذف‌شده مانع ساختن تنخواه‌دار هم‌نام نمی‌شود');
  const newcomer = client();
  const newcomerLogin = await json(await newcomer('POST', '/api/auth/login', {
    identifier: 'smoketest', password: 'smoke-pass-123',
  }));
  check(newcomerLogin.status === 200 && newcomerLogin.body.status === 'signed-in',
    'تنخواه‌دار جدید با نام کاربری و رمزی که حسابدار ساخت وارد می‌شود');
  const newcomerState = await json(await newcomer('GET', '/api/state'));
  check(newcomerState.body.target === 'smoketest@zaryaal.app' && newcomerState.body.funds.length === 1 &&
    newcomerState.body.funds[0].detail === '701001', 'تنخواه‌دار تازه فقط تنخواه خودش را با تفصیلی می‌بیند');
  check((await newcomer('GET', '/api/state?fund=' + encodeURIComponent(custodianEmail))).status === 403,
    'تنخواه‌دار تازه به تنخواه دیگران دسترسی ندارد');
  check((await accountTest('POST', '/api/member', {
    name: 'همکار دوم', username: 'acct2', password: 'smoke-pass-123', confirm: 'smoke-pass-123', role: 'accountant',
  })).status === 403, 'حسابدار نمی‌تواند حسابدار جدید بسازد');
  check((await json(await accountTest('POST', '/api/catalog/account', {
    level: 'detail', operation: 'add', code: '10324', name: 'آزمون تفصیلی',
  }))).status === 200, 'حسابدار کد تفصیلی اضافه می‌کند');
  check((await json(await accountTest('POST', '/api/catalog/account', {
    level: 'detail', operation: 'remove', code: '10324',
  }))).status === 200 && (await json(await accountTest('POST', '/api/catalog/account', {
    level: 'detail', operation: 'add', code: '10324', name: 'آزمون تفصیلی',
  }))).status === 200, 'کد تفصیلی حذف‌شده با همان کد دوباره اضافه می‌شود');
  check((await accountTest('POST', '/api/catalog/account', {
    level: 'subsidiary', operation: 'add', code: '9800', name: 'آزمون معین',
  })).status === 200, 'حسابدار در تنظیمات خودش کد معین تعریف می‌کند');
  check((await accountTest('POST', '/api/catalog/account', {
    level: 'general', operation: 'add', code: '98', name: 'آزمون کل',
  })).status === 403, 'حسابدار حساب کل نمی‌سازد');
  check((await json(await accountTest('POST', '/api/detail', {
    fund: 'smoketest@zaryaal.app', code: '10324',
  }))).status === 200, 'حسابدار تفصیلی تنخواه‌دار را تغییر می‌دهد');
  check((await accountTest('POST', '/api/catalog/account', {
    level: 'detail', operation: 'remove', code: '10324',
  })).status === 409, 'تفصیلی متصل به تنخواه قابل حذف نیست');
  for (const route of ['settings', 'category', 'centers', 'expense', 'cover', 'withdrawal']) {
    check((await accountTest('POST', '/api/' + route, {})).status === 403,
      'حسابدار اجازه عملیات مدیریتی یا ثبت تنخواه را ندارد: ' + route);
  }
  const accountantCatalog = await json(await accountTest('GET', '/api/catalog'));
  check(accountantCatalog.status === 200 && Array.isArray(accountantCatalog.body),
    'حسابدار کدینگ سپیدار را برای سند می‌خواند');
  const importedChart = await json(await accountTest('POST', '/api/catalog', [
    { level: 'general', code: '77', name: 'حساب کل آزمایشی', parent: '' },
    { level: 'subsidiary', code: '7701', name: 'معین آزمایشی سپیدار', parent: '' },
    { level: 'detail', code: '10801', name: 'نمونه سپیدار', parent: '' },
    { level: 'detail', code: '1099', name: 'مرکز هزینه دفتر اصفهان', parent: '' },
  ]));
  check(importedChart.status === 200 && importedChart.body.count === 3 && importedChart.body.skipped === 1,
    'حسابدار فایل کدینگ سپیدار را وارد می‌کند و حساب کل را مدیر تعریف می‌کند');
  const afterImport = await json(await accountTest('GET', '/api/catalog'));
  check(afterImport.body.some(row => row.level === 'subsidiary' && row.code === '7701') &&
    afterImport.body.some(row => row.level === 'detail' && row.code === '10801') &&
    !afterImport.body.some(row => row.level === 'general' && row.code === '77'),
    'کدهای معین و تفصیلی فایل سپیدار در کدینگ برنامه نشسته‌اند');
  const importedState = await json(await accountTest('GET', '/api/state'));
  check(importedState.body.centers.some(center => center.code === '1099' && center.name === 'دفتر اصفهان'),
    'مرکز هزینه فایل سپیدار در فهرست مراکز هزینه ساخته می‌شود');
  check((await json(await accountTest('POST', '/api/member', {
    name: 'نمونه سپیدار', username: 'sepidarsample', password: 'smoke-pass-123', confirm: 'smoke-pass-123',
  }))).status === 200, 'تنخواه‌دار هم‌نام با تفصیلی واردشده از سپیدار ساخته می‌شود');
  const importedFund = await json(await owner('GET', '/api/state?fund=' + encodeURIComponent('sepidarsample@zaryaal.app')));
  check(importedFund.body.detail === '10801', 'تفصیلی فایل سپیدار به تنخواه‌دار هم‌نام خودکار وصل می‌شود');

  const adminRoute = '/api/admin/records';
  const admin = (section, operation, id, fields = {}) =>
    owner('POST', adminRoute, { section, operation, id, ...fields }).then(json);
  check((await accountTest('GET', adminRoute + '?section=expenses')).status === 403 &&
    (await accountTest('POST', adminRoute, { section: 'members', operation: 'delete', id: custodianEmail, confirm: true })).status === 403,
    'فهرست و تغییر داده‌ها فقط در دسترس سجاد به‌عنوان مالک است');
  const adminCharges = await json(await owner('GET', adminRoute + '?section=charges'));
  check(adminCharges.body.items.length > 0, 'مدیر شارژهای همه تنخواه‌ها را می‌بیند');
  const anyCharge = adminCharges.body.items[0];
  const changedCharge = await admin('charges', 'edit', anyCharge.id, {
    amount: anyCharge.amount + 100, method: anyCharge.method, date: anyCharge.date, description: 'شارژ اصلاح‌شده', reference: anyCharge.reference,
  });
  check(changedCharge.status === 200, 'مدیر شارژ را ویرایش می‌کند');
  check((await admin('charges','delete',anyCharge.id)).status === 400 &&
    (await admin('charges','delete',anyCharge.id,{confirm:true})).status === 409,
    'حذف شارژ نیازمند تأیید است و مانده را منفی نمی‌کند');

  check((await admin('covers','edit',firstCover.body.id,{number:23,voucher_no:44,voucher_date:today})).status === 200,
    'مدیر شماره روکش و سند تأییدشده را اصلاح می‌کند');
  check((await admin('covers','reopen',firstCover.body.id,{confirm:true})).status === 200 &&
    (await accountant('GET', '/api/cover/' + firstCover.body.id + '/xls')).status === 409,
    'مدیر روکش تأییدشده را به کارتابل برمی‌گرداند');
  check((await admin('expenses','delete',firstExpense.body.id,{confirm:true})).status === 409,
    'حذف هزینه داخل روکش با پیام ارتباط روکش متوقف می‌شود');
  check((await admin('covers','delete',firstCover.body.id,{confirm:true})).status === 200,
    'حذف روکش، ردیف‌های هزینه را برای اصلاح آزاد می‌کند');
  check((await admin('attachments','delete',paymentKey,{confirm:true})).status === 409,
    'فایل ارجاع‌شده بدون اصلاح رکورد مالی حذف نمی‌شود');

  await owner('POST', '/api/settings', { auto_cover_balance: 0 });
  const freed = (await json(await owner('GET', adminRoute + '?section=expenses'))).body.items.find(row => row.id === firstExpense.body.id);
  const adminExpense = new FormData();
  for (const [key, value] of Object.entries({
    id: randomUUID(), existing: freed.id, rev: freed.rev, fund: freed.custodian, amount: freed.amount,
    date: freed.date, category: freed.category, description: 'هزینه اصلاح‌شده توسط مدیر', method: freed.method, reference: freed.reference,
  })) adminExpense.set(key, String(value));
  check((await owner('POST','/api/expense',adminExpense)).status === 200,
    'مدیر هزینه تنخواه‌دار را با حفظ مدارک موجود ویرایش می‌کند');
  check((await admin('expenses','delete',freed.id,{confirm:true})).status === 200 &&
    (await admin('attachments','delete',paymentKey,{confirm:true})).status === 200 &&
    (await owner('GET','/api/file/' + paymentKey)).status === 404,
  'مدیر هزینه آزاد و ضمیمه بدون وابستگی را حذف می‌کند');

  const rosterBefore = (await json(await owner('GET', adminRoute + '?section=withdrawals'))).body.items;
  const withdrawalForm = new FormData();
  const withdrawalId = randomUUID();
  for (const [name,value] of Object.entries({ id:withdrawalId,amount:2000,date:today,reference:'admin-withdrawal-1',description:'تست برداشت' })) withdrawalForm.set(name,String(value));
  withdrawalForm.set('payment', pdf('admin-withdrawal'));
  check((await custodian('POST','/api/withdrawal',withdrawalForm)).status === 200, 'برای آزمون مدیریت، یک برداشت با فیش ثبت می‌شود');
  const withdrawalAfter = (await json(await owner('GET',adminRoute + '?section=withdrawals'))).body.items;
  check(withdrawalAfter.length === rosterBefore.length + 1, 'برداشت در پنل مدیر دیده می‌شود');
  const editWithdrawal = new FormData();
  for (const [name,value] of Object.entries({ id:withdrawalId,amount:2500,date:today,reference:'admin-withdrawal-2',description:'فیش جدید' })) editWithdrawal.set(name,String(value));
  editWithdrawal.set('payment', pdf('admin-withdrawal-new'));
  check((await owner('POST','/api/admin/withdrawal-evidence',editWithdrawal)).status === 200 &&
    (await admin('withdrawals','delete',withdrawalId,{confirm:true})).status === 200,
  'مدیر برداشت و فایل آن را ویرایش و سپس برداشت را حذف می‌کند');

  check((await admin('categories','delete',categoryId,{confirm:true})).body.outcome === 'disabled',
    'دسته دارای سابقه غیرفعال می‌شود تا گزارش‌ها باقی بمانند');
  check((await admin('members','delete',custodianEmail,{confirm:true})).body.outcome === 'disabled' &&
    (await custodian('GET','/api/state')).status === 401, 'حذف کاربر دارای سابقه، ورود و نشست او را قطع می‌کند');
  check((await admin('members','delete',ownerEmail,{confirm:true})).status === 403,
    'حساب مالک در برابر حذف از پنل محافظت می‌شود');

  for (const section of ['expenses','charges','covers','withdrawals','attachments','members','requests','categories','centers','accounts','details']) {
    const data = await json(await owner('GET', adminRoute + '?section=' + section + '&q=تستمجازی'));
    if (data.status !== 200 || !Array.isArray(data.body.items)) throw new Error('Admin section failed: ' + section);
  }
  check(true, 'هر بخش از پنل مدیر فهرست مستقل و قابل جست‌وجو دارد');
  check((await admin('members','edit',accountantEmail,{name:'باقرزاده',role:'accountant',active:false})).status === 200 &&
    (await accountTest('GET','/api/state')).status === 401, 'مدیر می‌تواند حساب ثابت را ویرایش و غیرفعال کند');
  const disableLogin = await json(await signIn(client(), 'bagherzade'));
  check(disableLogin.status === 403, 'حساب غیرفعال نمی‌تواند دوباره وارد شود');
  check((await admin('details','delete',custodianEmail,{confirm:true})).status === 200, 'مدیر می‌تواند اتصال تفصیلی را حذف کند');

  console.log('\n' + passed + ' بررسی با موفقیت انجام شد.');
} catch (error) {
  console.error('\n' + error.message);
  process.exitCode = 1;
}
