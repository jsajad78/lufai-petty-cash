import { ClientError, clean, email, now, rows, stmt } from './common.js';

const encoder = new TextEncoder();
const sessionAge = 12 * 60 * 60;
const attemptsWindow = 10 * 60;
const attemptsLimit = 6;

// Three fixed staff accounts. Sign-in is by username, not by ChatGPT email.
const fixedLogins = Object.fromEntries([
  ['admin', 'zaradmin', 'owner', 'مدیر زریال'],
  ['bagherzade', 'zbagherzade', 'accountant', 'باقرزاده'],
  ['yousefi', 'zyousefi', 'custodian', 'یوسفی'],
].map(([username, password, role, name]) => [username, {
  username, password, role, name, address: username + '@zaryaal.app', actor: 'zaryaal-account:' + username,
}]));

export const usernameFor = address =>
  Object.values(fixedLogins).find(account => account.address === address)?.username;

function availablePilots() {
  return Object.values(fixedLogins);
}

const principal = `(c.email,c.actor_id) IN (SELECT json_extract(value,'$.address'),json_extract(value,'$.actor') FROM json_each(?))`;
const identityArgs = (person, pilots) => JSON.stringify([...(person ? [person] : []), ...pilots]);

const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const unhex = value => Uint8Array.from(value.match(/../g), part => parseInt(part, 16));
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));

function equal(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function digest(token) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));
}

async function hashPassword(pepper, password, salt) {
  if (!pepper || pepper.length < 32) throw new ClientError('ورود به برنامه موقتاً در دسترس نیست.', 503);
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const derived = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt: unhex(salt), iterations: 100000,
  }, material, 256);
  const key = await crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, derived)));
}

export async function credential(password, pepper) {
  const salt = random(16);
  return { salt, hash: await hashPassword(pepper, password, salt) };
}

export async function provisionFixedUsers(env) {
  if (!env.DB || !env.AUTH_PEPPER) return;
  const db = env.DB;
  const accounts = availablePilots();
  const addresses = JSON.stringify(accounts.map(account => account.address));
  const saved = await rows(stmt(db, `SELECT email FROM app_credentials
    WHERE email IN (SELECT value FROM json_each(?))`, addresses));
  const known = new Set(saved.map(row => row.email));
  const missing = accounts.filter(account => !known.has(account.address));
  // Usernames live on the credential row so every account signs in by username.
  const usernameWrites = accounts.map(account => stmt(db, `UPDATE app_credentials SET username=?
    WHERE email=? AND (username IS NULL OR username=?)
      AND NOT EXISTS(SELECT 1 FROM app_credentials x WHERE x.username=? AND x.email<>?)`,
  account.username, account.address, account.username, account.username, account.address));
  if (!missing.length) {
    if (usernameWrites.length) await db.batch(usernameWrites);
    return;
  }
  // The fixed manager replaces any earlier owner account without deleting its history.
  const writes = [stmt(db, `UPDATE members SET role='accountant'
    WHERE role='owner' AND email NOT IN (SELECT value FROM json_each(?))`, addresses)];
  for (const account of missing) {
    const salt = random(16);
    const hash = await hashPassword(env.AUTH_PEPPER, account.password, salt);
    writes.push(
      stmt(db, 'INSERT OR IGNORE INTO members(email,name,actor_id,role) VALUES(?,?,?,?)',
        account.address, account.name, account.actor, account.role),
      stmt(db, 'UPDATE members SET name=?,actor_id=?,role=?,active=1 WHERE email=?',
        account.name, account.actor, account.role, account.address),
      stmt(db, `INSERT INTO app_credentials(email,actor_id,name,role,salt,password_hash,created,username)
        SELECT email,actor_id,name,?,?,?,?,? FROM members WHERE email=? AND actor_id=?
        ON CONFLICT(email) DO UPDATE SET actor_id=excluded.actor_id,name=excluded.name,role=excluded.role,
          salt=excluded.salt,password_hash=excluded.password_hash,username=excluded.username`,
        account.role === 'owner' ? 'accountant' : account.role, salt, hash, now(), account.username, account.address, account.actor),
      stmt(db, 'DELETE FROM app_sessions WHERE email=?', account.address),
    );
  }
  await db.batch([...usernameWrites, ...writes]);
}

export function platform(request) {
  const actor = request.headers.get('oai-authenticated-user-id');
  const address = request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase();
  return actor && address ? { actor, address } : null;
}

function cookieName(request) {
  return new URL(request.url).protocol === 'https:' ? '__Host-lufai_petty' : 'lufai_petty';
}

function cookie(request, token, age) {
  const name = cookieName(request);
  const secure = name.startsWith('__Host-') ? '; Secure' : '';
  return name + '=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + secure;
}

function sessionToken(request) {
  const name = cookieName(request) + '=';
  const value = (request.headers.get('cookie') ?? '').split(';').map(entry => entry.trim())
    .find(entry => entry.startsWith(name))?.slice(name.length);
  return /^[a-f0-9]{64}$/.test(value ?? '') ? value : null;
}

function time() {
  return Math.floor(Date.now() / 1000);
}

function authorizedRole(member) {
  return member?.role === 'owner' ? 'accountant' : member?.role ?? null;
}

async function localMember(db, person) {
  return stmt(db, 'SELECT * FROM members WHERE email=? AND active=1 AND (actor_id=? OR actor_id IS NULL)', person.address, person.actor).first();
}

export async function signedInMember(request, env) {
  const db = env.DB;
  const person = platform(request);
  const token = sessionToken(request);
  if (!token) throw new ClientError('وارد حساب تنخواه لوفای شوید.', 401);
  const user = await stmt(db, `SELECT m.* FROM app_sessions s
    JOIN app_credentials c ON c.email=s.email JOIN members m ON m.email=c.email
    WHERE s.token_hash=? AND s.expires>? AND m.actor_id=c.actor_id AND m.active=1 AND (c.username IS NOT NULL OR ${principal})
      AND (m.role=c.role OR (m.role='owner' AND c.role='accountant'))`,
  await digest(token), time(), identityArgs(person, availablePilots())).first();
  if (!user) throw new ClientError('نشست شما پایان یافته است. دوباره وارد شوید.', 401);
  return user;
}

async function openSession(request, db, person, proposedRole) {
  const member = await localMember(db, person);
  if (!member || authorizedRole(member) !== proposedRole) return { status: 'pending' };
  const token = random(32);
  const clock = time();
  const writes = await db.batch([
    stmt(db, 'UPDATE members SET actor_id=? WHERE email=? AND active=1 AND actor_id IS NULL', person.actor, person.address),
    stmt(db, 'DELETE FROM app_sessions WHERE expires<=?', clock),
    stmt(db, `INSERT INTO app_sessions(token_hash,email,expires)
      SELECT ?,email,? FROM members WHERE email=? AND actor_id=? AND active=1 AND (role=? OR (role='owner' AND ?='accountant'))`,
    await digest(token), clock + sessionAge, person.address, person.actor, proposedRole, proposedRole),
  ]);
  if (writes[2].meta.changes !== 1) return { status: 'pending' };
  return { status: 'signed-in', cookie: cookie(request, token, sessionAge) };
}

function passwordText(value, minimum) {
  if (typeof value !== 'string' || [...value].length < minimum || encoder.encode(value).length > 512) {
    throw new ClientError(minimum > 1 ? 'رمز عبور باید حداقل ۱۲ نویسه باشد.' : 'رمز عبور را وارد کنید.');
  }
  return value;
}

async function register(request, env, data, person) {
  const db = env.DB;
  const address = email(data.email);
  if (address !== person.address) throw new ClientError('ایمیل ثبت‌نام باید همان ایمیل حساب ChatGPT باشد.', 403);
  const name = clean(data.name, 'نام و نام خانوادگی', 100);
  const password = passwordText(data.password, 12);
  if (password !== data.confirm) throw new ClientError('تکرار رمز با رمز عبور یکسان نیست.');
  const member = await localMember(db, person);
  const isOwner = person.address === env.ZARYAAL_OWNER_EMAIL?.trim().toLowerCase();
  const role = isOwner ? 'accountant' : authorizedRole(member) ?? 'custodian';
  const existing = await stmt(db, 'SELECT email FROM app_credentials WHERE actor_id=? OR email=?', person.actor, address).first();
  if (existing) throw new ClientError('این حساب قبلاً ثبت‌نام کرده است. از صفحه ورود استفاده کنید.', 409);

  const salt = random(16);
  const passwordHash = await hashPassword(env.AUTH_PEPPER, password, salt);
  const record = await stmt(db, `INSERT OR IGNORE INTO app_credentials(email,actor_id,name,role,salt,password_hash,created)
    VALUES(?,?,?,?,?,?,?)`, address, person.actor, name, role, salt, passwordHash, now()).run();
  if (record.meta.changes !== 1) throw new ClientError('این حساب قبلاً ثبت‌نام کرده است. از صفحه ورود استفاده کنید.', 409);
  return authorizeMember(request, env, person, name, role);
}

async function authorizeMember(request, env, person, name, role) {
  const db = env.DB;
  const { address } = person;
  if (person.address === env.ZARYAAL_OWNER_EMAIL?.trim().toLowerCase()) {
    const owner = await db.batch([
      stmt(db, `INSERT OR IGNORE INTO members(email,name,actor_id,role)
        SELECT ?,?,?,'owner' WHERE NOT EXISTS(SELECT 1 FROM members WHERE role='owner')`,
      address, name, person.actor),
      stmt(db, `UPDATE app_credentials SET role='accountant' WHERE email=? AND actor_id=?
        AND EXISTS(SELECT 1 FROM members WHERE email=? AND actor_id=? AND role='owner')`,
      address, person.actor, address, person.actor),
    ]);
    if (owner[1].meta.changes) return openSession(request, db, person, 'accountant');
  }
  return openSession(request, db, person, role);
}

async function login(request, env, data, person, permitted) {
  const db = env.DB;
  const identifier = clean(data.identifier ?? data.email, 'نام کاربری یا ایمیل', 254).toLowerCase();
  const password = passwordText(data.password, 1);
  const candidate = Object.hasOwn(fixedLogins, identifier) ? fixedLogins[identifier] : null;
  const pilot = permitted.includes(candidate) ? candidate : null;
  const limitKey = (pilot ? null : person?.actor) ?? 'username:' + (pilot?.actor ?? 'unknown') + ':' +
    (request.headers.get('cf-connecting-ip') ?? 'local');
  const clock = time();
  const limit = await stmt(db, `INSERT INTO app_signin_attempts(actor_id,expires,attempts) VALUES(?,?,1)
    ON CONFLICT(actor_id) DO UPDATE SET
      attempts=CASE WHEN expires<=? THEN 1 ELSE attempts+1 END,
      expires=CASE WHEN expires<=? THEN excluded.expires ELSE expires END
    WHERE expires<=? OR attempts<?
    RETURNING attempts`, limitKey, clock + attemptsWindow, clock, clock, clock, attemptsLimit).first();
  if (!limit) throw new ClientError('تعداد تلاش‌ها زیاد بود. ده دقیقه دیگر امتحان کنید.', 429);

  const stored = pilot ? null : await stmt(db, 'SELECT email,actor_id FROM app_credentials WHERE username=?', identifier).first();
  const address = pilot?.address ?? stored?.email ?? (identifier === person?.address ? person.address : '');
  const actor = pilot?.actor ?? stored?.actor_id ?? person?.actor ?? '';
  const account = await stmt(db, 'SELECT * FROM app_credentials WHERE email=? AND actor_id=?', address, actor).first();
  const attempt = await hashPassword(env.AUTH_PEPPER, password, account?.salt ?? '00000000000000000000000000000000');
  if (!account || !equal(attempt, account.password_hash)) throw new ClientError('مشخصات ورود درست نیست.', 400);

  await stmt(db, 'DELETE FROM app_signin_attempts WHERE actor_id=?', limitKey).run();
  const membership = await stmt(db, 'SELECT active FROM members WHERE email=?', address).first();
  if (membership?.active === 0) throw new ClientError('دسترسی این حساب غیرفعال است.', 403);
  if (pilot) return openSession(request, db, pilot, account.role);
  if (stored) return openSession(request, db, { address: stored.email, actor: stored.actor_id }, account.role);
  return authorizeMember(request, env, person, account.name, account.role);
}

export async function authRoute(request, env, path) {
  const db = env.DB;
  const person = platform(request);
  const permitted = availablePilots();
  if (path === '/api/auth/context' && request.method === 'GET') {
    if (!person) {
      const member = await signedInMember(request, env).catch(() => null);
      return { hasAccount: true, usernameOnly: true, allowUsername: true, accounts: permitted.map(account => account.username),
        ...(member ? { name: member.name, assignedRole: member.role, isManager: member.role === 'owner' } : {}) };
    }
    const member = await localMember(db, person);
    return { hasAccount: true, usernameOnly: true, allowUsername: true, assignedRole: authorizedRole(member),
      name: member?.name ?? '', isManager: member?.role === 'owner' };
  }
  if (request.method !== 'POST') throw new ClientError('روش درخواست مجاز نیست.', 405);
  if (path === '/api/auth/logout') {
    const token = sessionToken(request);
    if (token) {
      await stmt(db, `DELETE FROM app_sessions WHERE token_hash=? AND EXISTS(
        SELECT 1 FROM app_credentials c WHERE c.email=app_sessions.email AND ${principal})`,
      await digest(token), identityArgs(person, availablePilots())).run();
    }
    return { status: 'signed-out', cookie: cookie(request, '', 0) };
  }
  if (path !== '/api/auth/register' && path !== '/api/auth/login') throw new ClientError('این مورد پیدا نشد.', 404);
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new ClientError('محتوای درخواست معتبر نیست.');
  const raw = await request.text();
  if (raw.length > 4096) throw new ClientError('حجم درخواست بیش از حد مجاز است.', 413);
  const data = JSON.parse(raw);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ClientError('محتوای درخواست معتبر نیست.');
  if (path.endsWith('/register')) {
    if (!person) throw new ClientError('ثبت‌نام را با ورود به حساب ChatGPT شروع کنید.', 403);
    return register(request, env, data, person);
  }
  return login(request, env, data, person, permitted);
}
