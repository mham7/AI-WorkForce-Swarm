/** Every reply goes through here: queued for the Gmail script, and to Telegram if it is set up. */
export async function send(env, text) {
  if (env.EMAIL_SECRET)
    await env.DB.prepare("INSERT INTO outbox(text,created) VALUES(?,?)").bind(String(text).slice(0, 50000), Date.now()).run();
  if (!env.TELEGRAM_BOT_TOKEN) return;
  // Telegram takes about 4000 characters at a time; split between entries
  const parts = [];
  for (const block of String(text).split("\n\n")) {
    const last = parts.length - 1;
    if (last >= 0 && parts[last].length + block.length < 3900) parts[last] += `\n\n${block}`;
    else parts.push(...(block.match(/[\s\S]{1,3900}/g) || []));
  }
  for (const part of parts.slice(0, 15)) {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // previews are off so that Telegram never opens a login link by itself
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: part, link_preview_options: { is_disabled: true } }),
    });
    if (!res.ok) console.error(`telegram HTTP ${res.status}`);
  }
}
