import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';

export async function localRuntime(mode) {
  await mkdir(mode + '/files', { recursive: true });
  const db = new DatabaseSync(mode + '/data.sqlite');
  db.exec('PRAGMA foreign_keys=ON');
  for (const [table, migration] of [['members', '0000_petty'], ['app_credentials', '0001_petty_login']]) {
    if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) {
      db.exec(await readFile('drizzle/' + migration + '.sql', 'utf8'));
    }
  }

  const pending = [
    ['0002_mobile_petty_cash', db.prepare("SELECT name FROM pragma_table_info('settings') WHERE name='receipt_only_limit'").get()],
    ['0003_company_controls', db.prepare("SELECT name FROM pragma_table_info('settings') WHERE name='receivable_code'").get()],
    ['0004_catalog_management', db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='catalog_seed'").get()],
    ['0005_petty_exceptions', db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='personal_withdrawals'").get()],
    ['0006_member_status', db.prepare("SELECT name FROM pragma_table_info('members') WHERE name='active'").get()],
    ['0007_custodian_accounts', db.prepare("SELECT name FROM pragma_table_info('app_credentials') WHERE name='username'").get()],
  ];
  for (const [migration, applied] of pending) {
    if (applied) continue;
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(await readFile('drizzle/' + migration + '.sql', 'utf8'));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function prepared(sql, values) {
    const statement = db.prepare(sql);
    const run = sql.trimStart().toUpperCase().startsWith('SELECT') ? () => ({ results: statement.all(...values), meta: { changes: 0 } })
      : () => ({ results: [], meta: { changes: Number(statement.run(...values).changes) } });
    return {
      run, first: () => statement.get(...values) ?? null,
      all: () => ({ results: statement.all(...values) }),
    };
  }

  return {
    AUTH_PEPPER: 'local-preview-only-never-use-in-production',
    DB: {
      prepare: sql => ({ bind: (...values) => prepared(sql, values) }),
      async batch(statements) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const result = statements.map(item => item.run());
          db.exec('COMMIT');
          return result;
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
    },
    BUCKET: {
      async put(key, file) {
        const path = mode + '/files/' + key;
        await pipeline(Readable.fromWeb(file.stream()), createWriteStream(path + '.tmp'));
        await rename(path + '.tmp', path);
      },
      async get(key) {
        const path = mode + '/files/' + key;
        if (!await stat(path).catch(() => null)) return null;
        return { body: Readable.toWeb(createReadStream(path)) };
      },
      async delete(keys) { await Promise.all([keys].flat().map(key => rm(mode + '/files/' + key, { force: true }))); },
    },
  };
}
