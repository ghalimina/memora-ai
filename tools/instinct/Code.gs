// Runs in your own Gmail. Every 5 minutes it sends new MEMORA recordings to the assistant's address and brings the replies back.
// Fill in the three lines, save, choose "setup" above and press Run once. "stop" turns it off.
const SERVER = 'https://YOUR-PROJECT.supabase.co/functions/v1/instinct';
const KEY = 'PASTE THE KEY FROM THE APP';
const ADDRESS = 'PASTE THE ASSISTANT EMAIL ADDRESS';

const DONE = 'memora-done';
const REQUEST = [
  'اكتب الكلام اللي في التسجيل المرفق بالحرف، باللهجة اللي اتقال بيها. متترجمش، ومتلخصش، ومتضيفش حاجة متقالتش.',
  'كل جملة في سطر لوحدها، وأول السطر الوقت بالشكل ده: [00:00]',
  '',
  'Write exactly what is said in the attached recording, in the language and dialect that is spoken. Do not translate, summarise or add anything.',
  'Put each sentence on its own line, starting with its time like this: [00:00]',
].join('\n');

function setup() {
  stop();
  ScriptApp.newTrigger('run').timeBased().everyMinutes(5).create();
  run();
}

function stop() {
  ScriptApp.getProjectTriggers().forEach((t) => ScriptApp.deleteTrigger(t));
}

function run() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return; // the last run is still busy
  try {
    readReplies();
    sendRecordings();
  } finally { lock.releaseLock(); }
}

function call(body) {
  const r = UrlFetchApp.fetch(SERVER, { method: 'post', contentType: 'application/json', headers: { 'x-instinct-key': KEY }, payload: JSON.stringify(body), muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw new Error('MEMORA answered ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 200));
  return JSON.parse(r.getContentText());
}

function sendRecordings() {
  const sentIds = PropertiesService.getScriptProperties();
  call({ action: 'next' }).parts.forEach((p) => {
    try {
      // Remembered here too, so a lost connection after sending never sends the same recording twice.
      if (!sentIds.getProperty(p.id)) {
        const file = UrlFetchApp.fetch(p.url).getBlob().setName(p.name);
        GmailApp.sendEmail(ADDRESS, 'MEMORA ' + p.id, REQUEST, { attachments: [file], name: 'MEMORA AI' });
        sentIds.setProperty(p.id, '1');
      }
      call({ action: 'sent', id: p.id });
      sentIds.deleteProperty(p.id);
    } catch (e) { console.error(p.id, e.message); } // it stays in the list and is tried again
  });
}

function readReplies() {
  const domain = ADDRESS.split('@').pop().trim().toLowerCase();
  const label = GmailApp.getUserLabelByName(DONE) || GmailApp.createLabel(DONE);
  GmailApp.search('subject:MEMORA newer_than:3d -label:' + DONE, 0, 20).forEach((thread) => {
    const id = (/MEMORA ([0-9a-f-]{36}-\d{1,3})/i.exec(thread.getFirstMessageSubject()) || [])[1];
    const replies = thread.getMessages().filter((m) => domainOf(m.getFrom()) === domain);
    if (!id || !replies.length) return;
    try {
      if (call({ action: 'answer', id: id, text: replies.pop().getPlainBody().slice(0, 60000) }).done) thread.addLabel(label);
    } catch (e) { console.error(id, e.message); }
  });
}

function domainOf(from) {
  return ((/<([^>]+)>\s*$/.exec(from) || [null, from])[1].split('@').pop() || '').trim().toLowerCase();
}
