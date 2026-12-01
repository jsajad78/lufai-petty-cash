import { rows, stmt } from './common.js';

// تفصیلی‌های کدینگ رسمی زریال که در دفاتر ۱۴۰۵ ثبت شده‌اند.
// این فهرست مبنای کدگذاری تنخواه‌داران و اسناد سپیدار است و بدون دخالت دستی
// در فهرست کدینگ برنامه و تنظیمات کاربران ظاهر می‌شود.
export const ledgerDetails = [
  { code: '012', name: 'سپه بازار تهران 3120091900779' },
  { code: '10005', name: 'عماد رادمان' },
  { code: '10009', name: 'صنعت یاران' },
  { code: '1001', name: 'مرکز هزینه دفتر مرکزی' },
  { code: '10020', name: 'ژاله محمدزاده' },
  { code: '1003', name: 'مرکز هزینه دفتر تهران' },
  { code: '1004', name: 'واردات کوره ذوب القایی و متعلقات-کوره حرارتی مقاومتی و متعلقات' },
  { code: '10046', name: 'قیومی رضا' },
  { code: '10047', name: 'اسمعیل پور ماندانا' },
  { code: '10055', name: 'کلهر مرتضی' },
  { code: '10071', name: 'کشاورز حسین' },
  { code: '10076', name: 'میررکنی مهدی بنادکی' },
  { code: '10079', name: 'زرین تمدن پارس' },
  { code: '1008', name: 'فروشگاه زریال شمس العماره تهران' },
  { code: '10085', name: 'مرکز مبادله ارز و طلای ایران' },
  { code: '1009', name: 'سرور-ثبت سفارش82490870' },
  { code: '10104', name: 'کلهر محمد' },
  { code: '10105', name: 'مشارکت طلای آبشده فروشی میررکنی' },
  { code: '10106', name: 'سامانه‌های یکپارچه سیمرغ تجارت' },
  { code: '10107', name: 'محمودشاهی علیرضا' },
  { code: '10108', name: 'دعاگویی محمدمصطفی' },
  { code: '1011', name: 'ساختمان خ ولیعصر(مختاری)' },
  { code: '10116', name: 'تقوی اردکانی احمد' },
  { code: '10118', name: 'عسکری آذین' },
  { code: '1012', name: 'بازسازی ملک مختاری' },
  { code: '10120', name: 'محمودیان عبدالرضا' },
  { code: '10122', name: 'عفیفی عبدالعظیم' },
  { code: '10123', name: 'روستاپور آمنه' },
  { code: '10129', name: 'موتمن کورش' },
  { code: '10133', name: 'زارعی طاهره' },
  { code: '10135', name: 'زارع گاریزی جواد' },
  { code: '10137', name: 'خاکپور سامان' },
  { code: '10151', name: 'کشاورز فاطمه' },
  { code: '10175', name: 'دهقانی نادر' },
  { code: '10207', name: 'طاطی فریبا' },
  { code: '10212', name: 'یوسفی معصومه' },
  { code: '10214', name: 'پور طرقی الهام' },
  { code: '10220', name: 'پترو سامان آذر تتیس' },
  { code: '10225', name: 'مهدی میررکنی و شرکا' },
  { code: '10242', name: 'طلای ابشده مهرور' },
  { code: '10243', name: 'بردستانی علیرضا' },
  { code: '10251', name: 'طلوع لیان یزد نیک (طلاین)' },
  { code: '10257', name: 'قادری مهدی' },
  { code: '10278', name: 'مهرپرور الهه' },
  { code: '10280', name: 'کاظمی کرانی فاطمه' },
  { code: '10286', name: 'طلای آبشده بی پناه' },
  { code: '10287', name: 'موسوی علی اصغر' },
  { code: '10323', name: 'پوراسماعیل سارا' },
  { code: '10339', name: 'عبدالهی حسین' },
  { code: '10342', name: 'بانک ملی' },
  { code: '10361', name: 'منتظری مصطفی' },
  { code: '10378', name: 'سرکوهی غزل' },
  { code: '10394', name: 'کاربران سایت مشتریان پلتفرم' },
  { code: '10420', name: 'رسولی جواد' },
  { code: '10421', name: 'لرستانی علی' },
  { code: '10469', name: 'قدوم پاریزی راحله' },
  { code: '10471', name: 'عفیفی رودباری مهسا' },
  { code: '10474', name: 'هرمس صنعت پاسارگاد' },
  { code: '10493', name: 'پسرک لو مینا' },
  { code: '10511', name: 'سامانه فلزات گرانبهای دانایان (داناتیس)' },
  { code: '10520', name: 'فرمهینی فراهانی علیرضا' },
  { code: '10521', name: 'وثاقتی شریف رضا' },
  { code: '10524', name: 'دهقان مژگان' },
  { code: '10526', name: 'نجفی نیلوفر' },
  { code: '10529', name: 'ابونجمی مهدی' },
  { code: '10531', name: 'صادقیان سیده زهرا' },
  { code: '10532', name: 'ستوده زهرا' },
  { code: '10533', name: 'ابراهیمی علیرضا' },
  { code: '10534', name: 'هجرتی مرضیه سادات' },
  { code: '10538', name: 'کارگزاری بانک ملت' },
  { code: '10578', name: 'سپهر اعتماد آفرین' },
  { code: '10582', name: 'کاربران سایت مشتریان باجت' },
  { code: '10587', name: 'شرکت کیمیا گستران خلق ثروت' },
  { code: '10590', name: 'کیانی علی' },
  { code: '10591', name: 'شاهمرادی مازیار' },
  { code: '10592', name: 'کیانی طناز' },
  { code: '10593', name: 'شاهمرادی عبدالرحیم' },
  { code: '10594', name: 'شاهمرادی مهسا' },
  { code: '10600', name: 'جعفری سجاد' },
  { code: '10606', name: 'پژوهنده راه رفاه پردیس' },
  { code: '10608', name: 'شادمند پیمان' },
  { code: '10609', name: 'زرین شمش مه گل' },
  { code: '10612', name: 'آتش مهار پایدار' },
];

// تفصیلی‌هایی که دفاتر ۱۴۰۵ زیر معین مساعده (۱۲۱۳۰۳) برای تنخواه‌داران ثبت کرده است.
const custodianCodes = new Set(['10046', '10047', '10120', '10129', '10133', '10207', '10212', '10280', '10323']);
export const ledgerCustodianDetails = ledgerDetails.filter(entry => custodianCodes.has(entry.code));

// مراکز هزینه‌ای که در همان دفاتر با عنوان «مرکز هزینه …» ثبت شده‌اند.
export const ledgerCostCenters = [
  { code: '1001', name: 'دفتر مرکزی' },
  { code: '1003', name: 'دفتر تهران' },
];

const centerCodes = new Set(ledgerCostCenters.map(center => center.code));
export const ledgerCostCenterDetails = ledgerDetails.filter(entry => centerCodes.has(entry.code));

// فقط تفصیلی تنخواه‌داران و مراکز هزینه به‌صورت خودکار تعریف می‌شوند؛ بقیه عنوان‌های
// دفاتر در کدینگ ساخته نمی‌شوند و کد جدید را حسابدار خودش اضافه می‌کند.
export const ledgerSeedDetails = [...ledgerCustodianDetails, ...ledgerCostCenterDetails];

const normalize = value => String(value ?? '')
  .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
  .replace(/[\u200c\u200e\u200f]/g, ' ')
  .replace(/\s+/g, ' ').trim();
const tight = value => normalize(value).replace(/[\s.()،,\-]/g, '');
const tokens = value => normalize(value).split(' ').filter(Boolean).sort().join(' ');

// تطبیق خودکار نام عضو برنامه با تفصیلی رسمی دفاتر. فقط تطبیق یکتا پذیرفته می‌شود
// تا اشخاص همنام به‌اشتباه به هم وصل نشوند.
export function matchLedgerDetail(name, roster = ledgerDetails) {
  const key = tight(name);
  if (key.length < 3) return null;
  const exact = roster.filter(entry => tokens(entry.name) === tokens(name));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const partial = roster.filter(entry => tight(entry.name).includes(key));
  return partial.length === 1 ? partial[0] : null;
}

// فهرست تفصیلی‌های فعال کدینگ؛ مبنای تطبیق نام، همان فایل سپیدارِ واردشده است.
// مراکز هزینه از تطبیق نام کنار می‌مانند تا عنوان‌شان به حساب یک شخص وصل نشود.
async function activeDetailRoster(db) {
  return rows(stmt(db, `SELECT code,name FROM account_catalog
    WHERE level='detail' AND archived=0 AND name NOT LIKE 'مرکز هزینه%' ORDER BY code`));
}

// تطبیق خودکار فقط میان تفصیلی‌های فعال انجام می‌شود تا کد حذف‌شده دوباره به کسی
// وصل نشود و ساختن تنخواه‌دار به دلیل کد آرشیوشده رد نشود.
export async function matchActiveLedgerDetail(db, name) {
  const roster = await activeDetailRoster(db);
  return matchLedgerDetail(name, roster.length ? roster : ledgerDetails);
}

// مراکز هزینه‌ای که سپیدار با عنوان «مرکز هزینه …» در فهرست تفصیلی دارد، در فهرست
// مراکز هزینه برنامه ساخته می‌شوند تا هنگام بررسی روکش انتخاب شوند.
export async function seedLedgerCenters(db) {
  const centers = await rows(stmt(db, `SELECT code,name FROM account_catalog
    WHERE level='detail' AND archived=0 AND name LIKE 'مرکز هزینه%' ORDER BY code`));
  const writes = centers.map(center => stmt(db, `INSERT INTO cost_centers(id,code,name,active) VALUES(?,?,?,1)
    ON CONFLICT(code) DO UPDATE SET name=excluded.name,active=1`, crypto.randomUUID(), center.code,
  center.name.replace(/^\s*مرکز\s+هزینه\s*/, '').trim() || center.name));
  if (writes.length) await db.batch(writes);
}

// عضوی که هنوز تفصیلی ندارد، بر اساس نامش به تفصیلی فعال دفاتر وصل می‌شود.
export async function autoLinkLedgerDetails(db) {
  const members = await rows(stmt(db, `SELECT m.email,m.name FROM members m
    LEFT JOIN fund_details d ON d.custodian=m.email
    WHERE d.code IS NULL AND m.active=1 AND m.role='custodian'`));
  if (!members.length) return;
  const roster = await activeDetailRoster(db);
  const candidates = roster.length ? roster : ledgerDetails;
  const writes = [];
  for (const member of members) {
    const match = matchLedgerDetail(member.name, candidates);
    if (!match) continue;
    writes.push(db.prepare(`INSERT INTO fund_details(custodian,code) SELECT ?,?
      WHERE NOT EXISTS(SELECT 1 FROM fund_details WHERE code=?)`)
      .bind(member.email, match.code, match.code));
  }
  if (writes.length) await db.batch(writes);
}

export async function seedLedger(env) {
  if (!env.DB) return;
  const db = env.DB;
  const marker = 'zaryaal-ledger-details-v3';
  if (!await db.prepare('SELECT id FROM catalog_seed WHERE id=?').bind(marker).first()) {
    await db.batch([
      db.prepare(`INSERT INTO account_catalog(level,code,name,parent)
        SELECT 'detail',json_extract(value,'$.code'),json_extract(value,'$.name'),'' FROM json_each(?)
        WHERE 1 ON CONFLICT(level,code) DO UPDATE SET name=excluded.name WHERE account_catalog.archived=0`)
        .bind(JSON.stringify(ledgerSeedDetails)),
      db.prepare(`INSERT INTO cost_centers(id,code,name)
        SELECT json_extract(value,'$.id'),json_extract(value,'$.code'),json_extract(value,'$.name')
        FROM json_each(?) WHERE 1 ON CONFLICT(code) DO UPDATE SET name=excluded.name,active=1`)
        .bind(JSON.stringify(ledgerCostCenters.map(center => ({ ...center, id: crypto.randomUUID() })))),
      db.prepare('INSERT INTO catalog_seed(id) VALUES(?) ON CONFLICT(id) DO NOTHING').bind(marker),
    ]);
  }
  await autoLinkLedgerDetails(db);
}
