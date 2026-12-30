// Runs inside your own Gmail (script.google.com). Every minute it:
//  1. forwards only mail you sent to yourself that starts with "hey workforce"
//  2. emails you whatever the workforce has to say
// Script properties needed: WORKFORCE_URL and EMAIL_SECRET.
const KEYWORD = /^\s*hey[ ,]+workforce\b[\s,:!.-]*/i;

function run() {
  const props = PropertiesService.getScriptProperties();
  const url = props.getProperty('WORKFORCE_URL').replace(/\/$/, '') + '/mail';
  const secret = props.getProperty('EMAIL_SECRET');
  const me = Session.getEffectiveUser().getEmail();

  const messages = [];
  // in:sent means you really sent it; a forged "from you" mail does not land there
  GmailApp.search('in:sent to:me newer_than:1d "hey workforce"', 0, 20).forEach(function (thread) {
    thread.getMessages().forEach(function (m) {
      if (m.getFrom().indexOf(me) < 0 || m.getTo().indexOf(me) < 0) return;
      if (m.getDate().getTime() < Date.now() - 86400000) return;
      const text = command(m.getPlainBody(), m.getSubject());
      if (text !== null) messages.push({ id: m.getId(), text: text });
    });
  });

  const data = call(url, secret, { messages: messages });
  const sent = data.outbox.map(function (mail) {
    GmailApp.sendEmail(me, mail.subject, mail.text);
    return mail.id;
  });
  if (sent.length) call(url, secret, { sent: sent });
}

/** What you asked, from your first line or the subject. Quoted earlier mail is ignored. */
function command(body, subject) {
  const lines = [];
  const all = String(body).split('\n');
  for (let i = 0; i < all.length; i++) {
    const line = all[i].trim();
    if (line.charAt(0) === '>' || /^On .+wrote:$/.test(line) || /^-{2,}/.test(line)) break;
    if (line) lines.push(line);
  }
  const typed = lines.join('\n');
  if (KEYWORD.test(typed)) return typed.replace(KEYWORD, '').trim();
  if (KEYWORD.test(subject)) return (subject.replace(KEYWORD, '') + ' ' + typed).trim();
  return null;
}

function call(url, secret, payload) {
  const res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { authorization: 'Bearer ' + secret },
    payload: JSON.stringify(payload),
  });
  return JSON.parse(res.getContentText());
}

/** Run this once to start the one-minute timer. */
function install() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('run').timeBased().everyMinutes(1).create();
  run();
}
