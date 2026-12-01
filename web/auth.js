const panel = document.querySelector('#auth');
const dashboard = document.querySelector('.layout');

const roleInfo = { owner: 'مدیر', accountant: 'حسابدار', custodian: 'تنخواه‌دار' };

function brand() {
  return '<img class="auth-logo" src="/brand/official.webp" width="62" height="62" alt="لوفای">';
}

function shell(content) {
  panel.innerHTML = '<section class="auth-card" aria-labelledby="auth-title"><div class="auth-brand">' + brand() +
    '<div><p>لوفای</p><h1 id="auth-title">تنخواه زریال</h1></div></div>' + content + '</section>';
}

function password(name, label, fresh) {
  const hint = fresh && name === 'password' ? '<small>حداقل ۱۲ نویسه</small>' : '';
  return '<label class="field auth-field">' + label + '<input type="password" name="' + name + '" dir="ltr" autocomplete="' +
    (fresh ? 'new-password' : 'current-password') + '" maxlength="128" required>' + hint + '</label>';
}

function validation(values, register) {
  if (register && !values.name.trim()) return ['نام و نام خانوادگی را وارد کنید.', 'input[name="name"]'];
  if (!values.password) return ['رمز عبور را وارد کنید.', 'input[name="password"]'];
  if (register && [...values.password].length < 12) return ['رمز عبور باید حداقل ۱۲ نویسه باشد.', 'input[name="password"]'];
  if (register && values.password !== values.confirm) return ['تکرار رمز با رمز عبور یکسان نیست.', 'input[name="confirm"]'];
  return null;
}

const embedded = window.top !== window.self;
const openInTab = '<a class="auth-tab-link" href="/" target="_blank" rel="noopener">باز کردن تنخواه در تب جدا</a>';
const emailSignIn = '<a class="auth-tab-link" href="/signin-with-chatgpt?return_to=%2F" target="_top">ورود یا ثبت‌نام با ایمیل ChatGPT</a>';

export function showDashboard() {
  panel.hidden = true;
  panel.replaceChildren();
  dashboard.hidden = false;
}

export async function showAuth(api, ready, sessionNotice = '') {
  dashboard.hidden = true;
  panel.hidden = false;
  shell('<p class="auth-loading">در حال آماده‌سازی ورود…</p>');
  let context;
  try {
    context = await api('auth/context');
  } catch (error) {
    shell('<p class="auth-error" role="alert"></p>' + (error.status === 401
      ? '<a class="btn auth-primary" href="/signin-with-chatgpt?return_to=%2F" target="_top">ادامه با ChatGPT</a>'
      : '<button type="button" class="btn auth-primary" id="auth-retry">تلاش دوباره</button>'));
    panel.querySelector('.auth-error').textContent = error.message;
    panel.querySelector('#auth-retry')?.addEventListener('click', () => showAuth(api, ready));
    return;
  }

  const render = (register, notice = '') => {
    const title = register ? 'ساخت حساب تنخواه' : 'ورود به حساب';
    const usernameLogin = !register && context.usernameOnly;
    const role = context.isManager ? 'owner' : context.assignedRole;
    shell('<h2 class="auth-title">' + title + '</h2>' +
      (embedded || notice ? '<p class="auth-help">' + openInTab + '</p>' : '') +
      '<form id="auth-form" class="auth-form" method="post" novalidate>' +
      (register ? (Object.hasOwn(roleInfo, role) ? '<p class="auth-help">نقش شما <b>' + roleInfo[role] + '</b></p>' :
        '<p class="auth-help">مدیر زریال ثبت‌نام را بررسی و نقش شما را تعیین می‌کند.</p>') +
        '<label class="field auth-field">نام و نام خانوادگی<input name="name" autocomplete="name" maxlength="100" required></label>' : '') +
      (usernameLogin ? '<label class="field auth-field">نام کاربری<input name="identifier" dir="ltr" autocomplete="username" maxlength="254" required></label>' :
        '<label class="field auth-field">ایمیل حساب ChatGPT<input name="email" type="email" dir="ltr" autocomplete="username" readonly></label>') +
      password('password', 'رمز عبور', register) +
      (register ? password('confirm', 'تکرار رمز عبور', true) : '') +
      '<label class="reveal-password"><input type="checkbox"> نمایش رمز عبور</label>' +
      '<p class="auth-error" role="alert"></p><button class="btn auth-primary" type="submit">' + (register ? 'ثبت‌نام' : 'ورود') + '</button></form>' +
      (usernameLogin ? '<p class="auth-help">' + emailSignIn + '</p>' : ''));
    const form = panel.querySelector('#auth-form');
    const submit = form.querySelector('button[type="submit"]');
    const warning = form.querySelector('.auth-error');
    if (!usernameLogin) form.elements.email.value = context.email;
    if (register) form.elements.name.value = context.name ?? '';
    warning.textContent = notice;
    form.querySelector('.reveal-password input').addEventListener('change', event => {
      form.querySelectorAll('input[name="password"], input[name="confirm"]').forEach(input => {
        input.type = event.target.checked ? 'text' : 'password';
      });
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      warning.textContent = '';
      const values = Object.fromEntries(new FormData(form));
      if (!usernameLogin) values.email = context.email;
      if (usernameLogin && !values.identifier.trim()) {
        warning.textContent = 'نام کاربری را وارد کنید.';
        form.elements.identifier.focus();
        return;
      }
      const invalid = validation(values, register);
      if (invalid) {
        const [message, field] = invalid;
        warning.textContent = message;
        form.querySelector(field)?.focus();
        return;
      }
      submit.disabled = true;
      try {
        const result = await api(register ? 'auth/register' : 'auth/login', values);
        context.hasAccount = true;
        if (result.status === 'pending') {
          shell('<h2 class="auth-title">در انتظار تأیید مدیر</h2><p>ثبت‌نام انجام شد. پس از تأیید مدیر زریال، با همین ایمیل و رمز عبور وارد شوید.</p>' +
            '<button type="button" id="auth-return" class="btn auth-primary">بازگشت به ورود</button>');
          panel.querySelector('#auth-return').addEventListener('click', () => render(false));
        } else {
          await ready();
        }
      } catch (error) {
        warning.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
  };
  render(!context.hasAccount, sessionNotice);
}
