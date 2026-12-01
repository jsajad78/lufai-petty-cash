import { esc, toast } from './core.js';
import { changePassword } from './actions.js';

const LOGO = 'brand/lufai-official.webp';

export function renderLogin(view, onLogin) {
  view.innerHTML = `<div class="login"><form class="login-card" id="lf" autocomplete="on">
    <div class="login-h"><img src="${LOGO}" width="56" height="56" alt="LUFAI"><div><b>تنخواه لوفای</b><small>دستیار هوشمند تنخواه‌گردان</small></div></div>
    <label>نام کاربری<input name="u" dir="ltr" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
    <label>رمز عبور<input name="p" type="password" dir="ltr" autocomplete="current-password" required></label>
    <label class="tog"><input type="checkbox" id="show"> نمایش رمز</label>
    <p class="bad-t" id="le" role="alert"></p>
    <button class="btn primary block" id="lb">ورود</button>
    <p class="muted">رمز را از مدیر سیستم بگیرید. در اولین ورود باید آن را عوض کنید.</p></form></div>`;
  const f = view.querySelector('#lf'), btn = view.querySelector('#lb');
  view.querySelector('#show').onchange = e => { f.p.type = e.target.checked ? 'text' : 'password'; };
  f.u.focus();
  f.onsubmit = async e => {
    e.preventDefault(); btn.disabled = true; btn.textContent = 'در حال ورود…'; view.querySelector('#le').textContent = '';
    try { await onLogin(f.u.value.trim(), f.p.value); }
    catch (err) { view.querySelector('#le').textContent = err.message; btn.disabled = false; btn.textContent = 'ورود'; }
  };
}

export function renderChangePassword(view, forced, done) {
  view.innerHTML = `<div class="login"><form class="login-card" id="pf">
    <h2>${forced ? 'رمز اولیه را عوض کنید' : 'تغییر رمز عبور'}</h2>
    ${forced ? '<p class="muted">برای امنیت حساب، قبل از شروع کار یک رمز شخصی بگذارید.</p>' : ''}
    <label>رمز فعلی<input name="o" type="password" dir="ltr" autocomplete="current-password" required></label>
    <label>رمز جدید (حداقل ۸ نویسه)<input name="n" type="password" dir="ltr" autocomplete="new-password" minlength="8" required></label>
    <label>تکرار رمز جدید<input name="c" type="password" dir="ltr" autocomplete="new-password" required></label>
    <p class="bad-t" id="pe" role="alert"></p>
    <div class="row end">${forced ? '' : '<button type="button" class="btn ghost" id="pc">انصراف</button>'}<button class="btn primary" id="pb">ذخیره رمز</button></div></form></div>`;
  const f = view.querySelector('#pf'), err = view.querySelector('#pe');
  view.querySelector('#pc')?.addEventListener('click', done);
  f.onsubmit = async e => {
    e.preventDefault();
    if (f.n.value !== f.c.value) { err.textContent = 'تکرار رمز با رمز جدید یکی نیست.'; return; }
    try { await changePassword(f.o.value, f.n.value); toast('رمز عوض شد.', 'ok'); done(); }
    catch (x) { err.textContent = x.message; }
  };
}
export { esc };
