/** Conversation text persists separately from executable proposals.
 * api() authenticates the user and wraps this write in the same journal/idempotency boundary.
 * Client-supplied identity, timestamps, model instructions and action objects are never stored.
 */
function saveConversation_(u, p) {
  if (!u || !u.username) throw new Error('AUTH');
  p = p || {};
  var text = typeof p.text === 'string' ? p.text.slice(0, 2000) : '';
  var reply = typeof p.reply === 'string' ? p.reply.slice(0, 1200) : '';
  var inputFiles = Array.isArray(p.files) ? p.files : [];
  if (inputFiles.length > 5) throw new Error('در هر گفتگو حداکثر ۵ پیوست مجاز است.');
  var files = [], ids = [];
  inputFiles.forEach(function (value) {
    var id = typeof value === 'string' ? value : value && value.id;
    if (typeof id !== 'string' || ids.indexOf(id) >= 0) throw new Error('شناسه پیوست گفتگو معتبر نیست.');
    var file = rows_('Files').filter(function (f) { return f.id === id; })[0];
    if (!file || !canSeeFile_(u, id)) throw new Error('دسترسی به پیوست گفتگو ندارید.');
    ids.push(id); files.push({ id: file.id, name: file.name, type: file.type });
  });
  if (!text.trim() && !reply.trim() && !files.length) throw new Error('گفتگوی خالی ذخیره نمی‌شود.');
  var fund = p.fund ? fundOf_(u, String(p.fund)) : '';
  var allowedTools = agentTools_(u).map(function (t) { return t.function.name; });
  var steps = (Array.isArray(p.steps) ? p.steps : []).filter(function (s) { return typeof s === 'string' && allowedTools.indexOf(s) >= 0; }).slice(0, 8);
  var record = { id: 'chat' + randomToken_(20), user: u.username, fund: fund, text: text, reply: reply,
    provider: p.provider === 'deepseek' ? 'deepseek' : 'rules', steps: steps, files: files, created: new Date().toISOString() };
  put_('ChatLog', record);
  return record;
}
