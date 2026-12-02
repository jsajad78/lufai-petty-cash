/** Durable redo journal for Sheets. Every application read recovers pending commits first.
 * Validation runs against an in-memory write set. The commit marker is written only after
 * all chunks exist; replay uses stable record keys, so a timeout cannot duplicate money.
 * Direct manual edits to Sheets are outside this transaction boundary (operator only).
 */
var stagedWrites_ = null;
var currentToken_ = '';
var uncertainWrite_ = false;
function cloneData_(value) { return JSON.parse(JSON.stringify(value)); }
function stagePut_(name, obj, key) {
  var list = rows_(name), copy = cloneData_(clean_(obj));
  stagedWrites_.push({ op: 'put', table: name, key: key, value: copy });
  var index = list.findIndex(function (r) { return String(r[key]) === String(obj[key]); });
  copy._row = index >= 0 ? list[index]._row : list.length + 2;
  if (index >= 0) list[index] = copy; else list.push(copy);
  return obj;
}
function stageRemove_(name, key, value) {
  stagedWrites_.push({ op: 'remove', table: name, key: key, value: value });
  cache_[name] = rows_(name).filter(function (r) { return String(r[key]) !== String(value); });
}
function stageReplace_(name, list) {
  stagedWrites_.push({ op: 'clear', table: name });
  cache_[name] = [];
  list.forEach(function (r) { stagePut_(name, r, SCHEMA[name].indexOf('id') >= 0 ? 'id' : SCHEMA[name][0]); });
}
function digest_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8)
    .map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('');
}
function replayWrite_(op) {
  if (!SCHEMA[op.table] || op.table === 'Requests' || op.table === 'OperationChunks') throw new Error('دفتر بازیابی معتبر نیست.');
  if (op.op === 'put') put_(op.table, op.value, op.key);
  else if (op.op === 'remove') remove_(op.table, op.key, op.value);
  else if (op.op === 'clear') replaceAll_(op.table, []);
  else throw new Error('عملیات بازیابی ناشناخته.');
}
function replayPutBatch_(ops) {
  var name = ops[0].table, key = ops[0].key, cols = SCHEMA[name], s = sheet_(name), list = rows_(name);
  var positions = Object.create(null), changes = Object.create(null), next = s.getLastRow() + 1;
  list.forEach(function (r, i) { positions[String(r[key])] = i; });
  ops.forEach(function (op) {
    var obj = cloneData_(op.value), id = String(obj[key]), index = positions[id];
    if (index === undefined) { index = list.length; positions[id] = index; obj._row = next++; list.push(obj); }
    else { obj._row = list[index]._row; list[index] = obj; }
    changes[obj._row] = cols.map(function (c) { return encode_(c, obj[c]); });
  });
  var numbers = Object.keys(changes).map(Number).sort(function(a,b){return a-b;});
  if (numbers.length) ensureSheetRows_(s, numbers[numbers.length - 1]);
  for (var i = 0; i < numbers.length;) {
    var start = numbers[i], values = [changes[start]]; i++;
    while (i < numbers.length && numbers[i] === start + values.length && values.length < 100) values.push(changes[numbers[i++]]);
    s.getRange(start, 1, values.length, cols.length).setNumberFormat('@').setValues(values);
  }
}
function replayOperations_(ops) {
  for (var i = 0; i < ops.length;) {
    var op = ops[i];
    if (op.op !== 'put') { replayWrite_(op); i++; continue; }
    if (!SCHEMA[op.table] || op.table === 'Requests' || op.table === 'OperationChunks') throw new Error('دفتر بازیابی معتبر نیست.');
    var batch = [op]; i++;
    while (i < ops.length && ops[i].op === 'put' && ops[i].table === op.table && ops[i].key === op.key) batch.push(ops[i++]);
    replayPutBatch_(batch);
  }
}
function recoverRequest_(request) {
  uncertainWrite_ = true;
  var chunks = rows_('OperationChunks').filter(function (c) { return c.requestId === request.id; }).sort(function (a, b) { return a.seq - b.seq; });
  if (!chunks.length) throw new Error('دفتر بازیابی ناقص است؛ مدیر باید نسخه پشتیبان را بررسی کند.');
  replayOperations_(chunks.reduce(function(ops,c){return ops.concat(c.data || []);}, []));
  request.status = 'complete'; request.finished = new Date().toISOString();
  put_('Requests', clean_(request));
  uncertainWrite_ = false;
}
function recoverWrites_() {
  rows_('Requests').filter(function (r) { return r.status === 'pending'; }).forEach(recoverRequest_);
}
function runWrite_(u, action, payload, fn) {
  var requestId = payload.requestId || randomToken_(24);
  if (!/^[\w-]{8,100}$/.test(requestId)) throw new Error('شناسه درخواست معتبر نیست.');
  var id = u.username + ':' + requestId, copy = cloneData_(payload);
  delete copy.requestId;
  // Secrets enter the idempotency digest only through the slow salted password hash.
  if (action === 'changePassword' && copy && typeof copy === 'object') ['old', 'new'].forEach(function (k) { copy[k] = hash_(String(copy[k] || ''), id + ':' + k); });
  var digest = digest_(action + ':' + JSON.stringify(copy));
  var previous = rows_('Requests').filter(function (r) { return r.id === id; })[0];
  if (previous) {
    if (previous.action !== action || previous.digest !== digest) throw new Error('این شناسه درخواست قبلاً با اطلاعات دیگری استفاده شده است.');
    if (previous.status !== 'complete') recoverRequest_(previous);
    return previous.response;
  }
  var out, ops;
  stagedWrites_ = [];
  try {
    out = fn(u, payload);
    audit_(u, action, payload.id || payload.fund || '');
    ops = stagedWrites_;
  } finally { stagedWrites_ = null; }
  // Reset the virtual state before preparing/replaying durable records.
  cache_ = {};
  if (JSON.stringify(out || null).length > 45000) throw new Error('پاسخ بیش از ظرفیت ثبت است؛ بازه عملیات را کوچک‌تر کنید.');
  var chunks = [], current = [], length = 2;
  ops.forEach(function (op) {
    var n = JSON.stringify(op).length + 1;
    if (n > 44000) throw new Error('سابقه این ردیف بیش از ظرفیت یک سلول است؛ ابتدا بایگانی بررسی شود.');
    if (length + n > 44000 && current.length) { chunks.push(current); current = []; length = 2; }
    current.push(op); length += n;
  });
  if (current.length) chunks.push(current);
  if (!chunks.length) chunks.push([]);
  chunks.forEach(function (chunk, i) { put_('OperationChunks', { id: id + ':' + i, requestId: id, seq: i, data: chunk }); });
  var replayResponse = out === undefined ? null : cloneData_(out);
  if (action === 'saveMember' && replayResponse && replayResponse.tempPassword) { replayResponse.tempPassword = null; replayResponse.notice = 'عضو ذخیره شده است؛ اگر رمز موقت دریافت نشد، رمز را بازنشانی کنید.'; }
  var request = { id: id, user: u.username, action: action, digest: digest, status: 'pending', response: replayResponse, created: new Date().toISOString() };
  uncertainWrite_ = true;
  put_('Requests', request);
  recoverRequest_(request);
  uncertainWrite_ = false;
  return out;
}
function nextVersion_(existing) {
  return new Date(Math.max(Date.now(), existing && Date.parse(existing.updated) + 1 || 0)).toISOString();
}
function assertVersion_(record, expected) {
  if (!expected || expected !== record.updated) throw new Error('این ردیف تغییر کرده است؛ صفحه را تازه کنید و دوباره بررسی کنید.');
}
