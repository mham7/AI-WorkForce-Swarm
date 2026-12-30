/** Optional copy of each result by email. Resend's test sender only delivers to your own account address. */
export async function email(env, subject, text) {
  if (!env.RESEND_API_KEY || !env.REPORT_EMAIL) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY.trim()}`, "content-type": "application/json" },
      body: JSON.stringify({ from: "Workforce <onboarding@resend.dev>", to: [env.REPORT_EMAIL.trim()], subject, text }),
    });
    if (!res.ok) console.error(`email HTTP ${res.status}`);
  } catch (e) {
    console.error(`email failed: ${e.message}`); // Telegram already has the result
  }
}
