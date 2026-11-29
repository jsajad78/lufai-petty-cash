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
    '<div><p>لوفای</p><h1 id="auth-title">مدیریت تنخواه</h1></div></div>' + content + '</section>';
}

function password(name, label, fresh) {
  return '<label class="field auth-field">' + label + '<input type="password" name="' + name + '" dir="ltr" autocomplete="' +
    (fresh ? 'new-password' : 'current-password') + '" maxlength="128" ' + (fresh ? 'minlength="12" ' : '') + 'required></label>';
}

function choices(preferred) {
  return '<fieldset class="auth-roles"><legend>نقش شما چیست؟</legend><div>' +
    Object.entries(roleInfo).map(([id, role]) =>
      '<label class="auth-role"><input type="radio" name="role" value="' + id + '"' + (id === preferred ? ' checked' : '') +
      ' required><span><svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + role.icon + '</svg><span><b>' +
      role.name + '</b><small>' + role.description + '</small></span></span></label>').join('') + '</div></fieldset>';
}

export function showDashboard() {
  panel.hidden = true;
  panel.replaceChildren();
  dashboard.hidden = false;
}

export async function showAuth(api, ready) {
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

  const render = register => {
    const title = register ? 'ساخت حساب تنخواه' : 'ورود به حساب';
    shell('<h2 class="auth-title">' + title + '</h2><form id="auth-form" class="auth-form">' +
      (register ? choices(context.assignedRole) +
        '<label class="field auth-field">نام و نام خانوادگی<input name="name" autocomplete="name" maxlength="100" required></label>' : '') +
      '<label class="field auth-field">ایمیل<input name="email" type="email" dir="ltr" autocomplete="username" maxlength="254" required></label>' +
      password('password', 'رمز عبور', register) +
      (register ? password('confirm', 'تکرار رمز عبور', true) : '') +
      '<label class="reveal-password"><input type="checkbox"> نمایش رمز عبور</label>' +
      '<p class="auth-error" role="alert"></p><button class="btn auth-primary" type="submit">' + (register ? 'ثبت‌نام' : 'ورود') + '</button></form>' +
      '<div class="auth-switch"><span>' + (register ? 'حساب دارید؟' : 'اولین بار است؟') + '</span><button type="button" id="auth-switch">' +
      (register ? 'ورود' : 'ثبت‌نام') + '</button></div>');
    const form = panel.querySelector('#auth-form');
    const submit = form.querySelector('button[type="submit"]');
    const warning = form.querySelector('.auth-error');
    form.elements.email.value = context.email;
    panel.querySelector('#auth-switch').addEventListener('click', () => render(!register));
    form.querySelector('.reveal-password input').addEventListener('change', event => {
      form.querySelectorAll('input[name="password"], input[name="confirm"]').forEach(input => {
        input.type = event.target.checked ? 'text' : 'password';
      });
    });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      warning.textContent = '';
      submit.disabled = true;
      try {
        const values = Object.fromEntries(new FormData(form));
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
  render(!context.hasAccount);
}
