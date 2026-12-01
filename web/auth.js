const panel = document.querySelector('#auth');
const dashboard = document.querySelector('.layout');

const roleInfo = {
  custodian: {
    name: 'تنخواه‌دار', description: 'ثبت هزینه و تحویل روکش',
    icon: '<path d="M19 8V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M3 8h16"/><path d="M21 10h-6a2 2 0 0 0 0 4h6zM16 12h.1"/>',
  },
  accountant: {
    name: 'حسابدار', description: 'شارژ تنخواه، بررسی و سند',
    icon: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6m-6 5h1m4 0h1m-6 4h1m4 0h1"/>',
  },
};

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

function choices() {
  return '<fieldset class="auth-roles"><legend>نقش شما چیست؟</legend><div>' +
    Object.entries(roleInfo).map(([id, role]) =>
      '<label class="auth-role"><input type="radio" name="role" value="' + id +
      '" required><span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + role.icon + '</svg><span><b>' +
      role.name + '</b><small>' + role.description + '</small></span></span></label>').join('') + '</div></fieldset>';
}

function validation(values, register) {
  if (register && !values.role) return ['نقش خود را انتخاب کنید.', 'input[name="role"]'];
  if (register && !values.name.trim()) return ['نام و نام خانوادگی را وارد کنید.', 'input[name="name"]'];
  if (!values.password) return ['رمز عبور را وارد کنید.', 'input[name="password"]'];
  if (register && [...values.password].length < 12) return ['رمز عبور باید حداقل ۱۲ نویسه باشد.', 'input[name="password"]'];
  if (register && values.password !== values.confirm) return ['تکرار رمز با رمز عبور یکسان نیست.', 'input[name="confirm"]'];
  return null;
}

const embedded = window.top !== window.self;
const openInTab = '<a class="auth-tab-link" href="/" target="_blank" rel="noopener">باز کردن تنخواه در تب جدا</a>';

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
    const usernameLogin = !register && context.allowUsername;
    const role = register && Object.hasOwn(roleInfo, context.assignedRole) ? context.assignedRole : null;
    shell('<h2 class="auth-title">' + title + '</h2>' +
      (embedded || notice ? '<p class="auth-help">' + openInTab + '</p>' : '') +
      '<form id="auth-form" class="auth-form" method="post" novalidate>' +
      (register ? (role ? '<p class="auth-help">نقش شما <b>' + roleInfo[role].name + '</b></p>' : choices()) +
        '<label class="field auth-field">نام و نام خانوادگی<input name="name" autocomplete="name" maxlength="100" required></label>' : '') +
      (usernameLogin ? '<label class="field auth-field">نام کاربری یا ایمیل<input name="identifier" dir="ltr" autocomplete="username" maxlength="254" required></label>' :
        '<label class="field auth-field">ایمیل حساب ChatGPT<input name="email" type="email" dir="ltr" autocomplete="username" readonly></label>') +
      password('password', 'رمز عبور', register) +
      (register ? password('confirm', 'تکرار رمز عبور', true) : '') +
      '<label class="reveal-password"><input type="checkbox"> نمایش رمز عبور</label>' +
      '<p class="auth-error" role="alert"></p><button class="btn auth-primary" type="submit">' + (register ? 'ثبت‌نام' : 'ورود') + '</button></form>');
    const form = panel.querySelector('#auth-form');
    const submit = form.querySelector('button[type="submit"]');
    const warning = form.querySelector('.auth-error');
    form.elements[usernameLogin ? 'identifier' : 'email'].value = context.email;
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
      if (role) values.role = role;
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
          shell('<h2 class="auth-title">در انتظار تأیید مالک</h2><p>درخواست نقش شما ثبت شده است. پس از تأیید مالک، با همین ایمیل و رمز عبور وارد شوید.</p>' +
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
