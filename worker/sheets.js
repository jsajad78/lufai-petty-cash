import { rows, stmt } from './common.js';

// Every table the accountant checks lives in the Google Sheet. The Apps Script
// endpoint rewrites one tab per key; the app stays the only place work happens.
const sources = {
  members: 'SELECT email,name,role,active FROM members ORDER BY role,name',
  settings: 'SELECT company,ceiling,receipt_only_limit,auto_cover_balance,petty_code,next_no FROM settings WHERE id=1',
  fund_details: 'SELECT custodian,code FROM fund_details ORDER BY custodian',
  categories: 'SELECT id,name,code,detail,active FROM categories ORDER BY name',
  charges: 'SELECT seq,custodian,amount,date,method,description,actor,created FROM charges ORDER BY seq',
  expenses: `SELECT e.seq,e.custodian,m.name AS custodian_name,e.amount,e.date,k.name AS category,
    e.description,e.method,e.state,e.cover_id,e.created
    FROM expenses e JOIN categories k ON k.id=e.category JOIN members m ON m.email=e.custodian
    ORDER BY e.seq`,
  covers: `SELECT c.seq,c.number,c.custodian,m.name AS custodian_name,c.status,c.total,c.voucher_no,
    c.voucher_date,c.created,c.reviewed FROM covers c JOIN members m ON m.email=c.custodian ORDER BY c.seq`,
  withdrawals: `SELECT rowid AS seq,custodian,amount,date,description,created,returned_at
    FROM personal_withdrawals ORDER BY rowid`,
  cost_centers: 'SELECT code,name,active FROM cost_centers ORDER BY code',
  account_catalog: 'SELECT level,code,name,parent,archived FROM account_catalog ORDER BY level,code',
};

export async function sheetTabs(env) {
  const tabs = {};
  for (const [name, sql] of Object.entries(sources)) tabs[name] = await rows(stmt(env.DB, sql));
  return tabs;
}

export async function syncSheets(env) {
  if (!env.ZARYAAL_SHEETS_URL) return;
  const tabs = await sheetTabs(env);
  const response = await fetch(env.ZARYAAL_SHEETS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: env.ZARYAAL_SHEETS_TOKEN ?? '', tabs }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Sheets endpoint answered ' + response.status);
}
