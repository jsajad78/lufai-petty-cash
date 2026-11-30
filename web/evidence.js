const limit = 4 * 1024 * 1024;
const selection = new WeakMap();
let previews = [];

export function clearEvidencePreviews() {
  for (const url of previews) URL.revokeObjectURL(url);
  previews = [];
}

export function evidencePicker(kind, title, tip, icon) {
  const multiple = kind === 'invoice' ? ' multiple' : '';
  return '<section class="evidence-picker" data-evidence="' + kind + '"><h3>' + title + '</h3><small>' + tip +
    '</small><div class="evidence-actions">' +
    '<label class="btn secondary file-choice">' + icon('camera') + 'دوربین<input type="file" accept="image/*" capture="environment" aria-label="گرفتن عکس ' + title + '"></label>' +
    '<label class="btn secondary file-choice">' + icon('upload') + 'گالری یا فایل<input type="file" accept="image/*,.heic,.heif,application/pdf"' +
    multiple + ' aria-label="انتخاب ' + title + ' از گالری یا فایل"></label></div>' +
    '<div class="selected-files" aria-live="polite"></div></section>';
}

async function compress(file) {
  const nativeFile = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/i.test(file.type) ||
    /\.(jpe?g|png|webp|heic|heif|pdf)$/i.test(file.name);
  if (file.size <= limit && nativeFile) return file;
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    throw new Error('حجم فایل PDF باید حداکثر ۴ مگابایت باشد.');
  }
  let image;
  let url;
  try {
    if (typeof createImageBitmap === 'function') {
      image = await createImageBitmap(file, { resizeWidth: 2200, resizeQuality: 'high' }).catch(() => null);
    }
    if (!image) {
      url = URL.createObjectURL(file);
      image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    }
    const scale = Math.min(1, 2400 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [.88, .76]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob?.size && blob.size <= limit) return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
    }
  } catch {
    // Keep the original file selectable again when the device cannot decode it.
  } finally {
    if (url) URL.revokeObjectURL(url);
    image?.close?.();
  }
  throw new Error('آماده‌سازی این عکس ممکن نشد. عکس JPG یا PNG تا ۴ مگابایت انتخاب کنید.');
}

function renderFiles(picker, files) {
  const list = picker.querySelector('.selected-files');
  for (const img of list.querySelectorAll('img')) {
    URL.revokeObjectURL(img.src);
    previews = previews.filter(url => url !== img.src);
  }
  list.replaceChildren();
  for (const [index, file] of files.entries()) {
    const row = document.createElement('div');
    row.className = 'file-chip';
    if (/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      const thumbnail = document.createElement('img');
      thumbnail.src = URL.createObjectURL(file);
      previews.push(thumbnail.src);
      thumbnail.alt = '';
      row.append(thumbnail);
    }
    const label = document.createElement('span');
    label.textContent = file.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn neutral compact';
    remove.textContent = 'حذف';
    remove.setAttribute('aria-label', 'حذف ' + file.name);
    remove.addEventListener('click', () => {
      files.splice(index, 1);
      renderFiles(picker, files);
    });
    row.append(label, remove);
    list.append(row);
  }
}

export function connectEvidence(form) {
  const evidence = { payment: [], invoice: [], processing: 0 };
  selection.set(form, evidence);
  for (const picker of form.querySelectorAll('[data-evidence]')) {
    const kind = picker.dataset.evidence;
    for (const input of picker.querySelectorAll('input[type="file"]')) {
      input.addEventListener('change', async () => {
        const candidates = [...input.files];
        input.value = '';
        if (!candidates.length) return;
        const status = form.querySelector('.error-slot');
        const submit = form.querySelector('button[type="submit"]');
        evidence.processing++;
        submit.disabled = true;
        try {
          status.textContent = '';
          if (kind === 'invoice' && evidence.invoice.length + candidates.length > 3) {
            throw new Error('برای هر هزینه حداکثر سه فاکتور قابل ثبت است.');
          }
          const files = [];
          for (const candidate of candidates) files.push(await compress(candidate));
          if (kind === 'invoice' && evidence.invoice.length + files.length > 3) {
            throw new Error('برای هر هزینه حداکثر سه فاکتور قابل ثبت است.');
          }
          if (!form.isConnected) return;
          if (kind === 'payment') evidence.payment.splice(0, 1, files[0]);
          else evidence.invoice.push(...files);
          renderFiles(picker, evidence[kind]);
        } catch (error) {
          status.textContent = error.message;
        } finally {
          evidence.processing--;
          submit.disabled = evidence.processing > 0 || Boolean(form.dataset.submitting);
        }
      });
    }
  }
}

export function addEvidence(form, data, { paymentSaved, invoicesSaved, invoiceRequired }) {
  const evidence = selection.get(form);
  if (evidence.processing) throw new Error('صبر کنید تا آماده‌سازی عکس تمام شود.');
  if (!evidence.payment.length && !paymentSaved) throw new Error('با دوربین یا از گالری مدرک پرداخت را اضافه کنید.');
  if (invoiceRequired && !evidence.invoice.length && !invoicesSaved) throw new Error('برای این مبلغ، فاکتور یا پیش‌فاکتور تأییدشده را هم اضافه کنید.');
  for (const kind of ['payment', 'invoice']) {
    for (const file of evidence[kind]) data.append(kind, file);
  }
}
