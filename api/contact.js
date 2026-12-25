// Server-side only: visitors never see this file, the bot token or the email API.
const SITE = 'https://www.arafatdev.pro.bd';
const EMAIL_API = 'https://bctapi.vercel.app/admin/arafatdev_email';
const hits = new Map(); // best-effort rate limit: 3 messages / 10 minutes / IP

const strip = v => String(v || '').replace(/[\s"'<>]/g, '');
function telegramConfig() {
  return {
    // Server-side values. Keep the GitHub repository PRIVATE.
    token: '8859480153:AAF84A-1y3W2hXz2OUW0sd8tmKHRvVbBJFk',
    chat: '6560633457'
  };
}

// Open /api/contact in a browser to check the setup. No secret values are shown.
async function diagnose() {
  const { token, chat } = telegramConfig();
  const out = { version: 4, TELEGRAM_BOT_TOKEN: token ? 'set' : 'MISSING', TELEGRAM_CHAT_ID: chat ? 'set' : 'MISSING' };
  if (!token || !chat) return out;
  const check = async (path) => {
    try {
      const r = await fetch(`https://api.telegram.org/bot${token}/${path}`, { signal: AbortSignal.timeout(8000) });
      const j = await r.json();
      return j.ok ? 'OK' : `${j.error_code} ${j.description}`;
    } catch (_) { return 'Telegram unreachable'; }
  };
  out.tokenCheck = await check('getMe');
  out.chatCheck = await check(`getChat?chat_id=${encodeURIComponent(chat)}`);
  return out;
}

const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function welcomeEmail(name) {
  // Only a letters-only name is echoed, so nobody can inject links into mail sent from your address.
  const safe = /^[\p{L}\p{M} '\-]{1,40}$/u.test(name) ? esc(name) : 'there';
  return `<div style="margin:0;padding:24px 10px;background:#070b14;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;margin:auto;background:#0f1a30;border:1px solid #00e5ff;border-radius:16px">
<tr><td align="center" style="padding:30px 22px 8px">
<img src="${SITE}/logo.png" width="76" height="76" alt="Arafat Developer" style="border-radius:50%;border:3px solid #00e5ff">
<div style="margin-top:10px;font-size:24px;font-weight:bold;color:#00e5ff">Arafat Developer</div>
<div style="font-size:13px;color:#8fa3bf">Web Design &middot; Security &middot; AI Automation</div></td></tr>
<tr><td style="padding:18px 26px;color:#eaf6ff;font-size:15px;line-height:1.7">
<h1 style="margin:0 0 12px;font-size:22px;color:#ffffff">Thank you for reaching out!</h1>
<p>Hi ${safe},</p>
<p>Your message has been received. I will review it and get back to you as soon as possible.</p></td></tr>
<tr><td align="center" style="padding:4px 22px 26px">
<a href="${SITE}/" style="display:inline-block;padding:14px 34px;border-radius:30px;background:#00e5ff;color:#04121c;font-weight:bold;text-decoration:none">Visit My Website</a>
<br><a href="mailto:info@arafatdev.pro.bd" style="display:inline-block;margin-top:14px;padding:13px 34px;border-radius:30px;border:1px solid #00e5ff;color:#00e5ff;font-weight:bold;text-decoration:none">Email Me</a></td></tr>
<tr><td align="center" style="padding:14px 22px 24px;color:#8fa3bf;font-size:12px;line-height:1.7">
Md Arafat Rahman &middot; Kushtia, Bangladesh<br>
<a href="https://t.me/TheErrorX" style="color:#00e5ff">Telegram @TheErrorX</a> &middot; <a href="${SITE}/" style="color:#00e5ff">www.arafatdev.pro.bd</a></td></tr>
</table></div>`;
}

async function sendTelegram({ name, email, subject, message }) {
  const { token, chat } = telegramConfig();
  if (!token || !chat) throw new Error('E1: Telegram variables are not set on Vercel');
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: `📩 New portfolio message\n\n👤 Name: ${name}\n📧 Email: ${email}\n📌 Subject: ${subject}\n\n💬 Message:\n${message}`, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) {
    const info = await r.json().catch(() => ({}));
    throw new Error(`E2: Telegram ${r.status} ${info.description || ''}`);
  }
}

async function sendEmail({ name, email }) {
  const url = `${EMAIL_API}?to=${encodeURIComponent(email)}&subject=${encodeURIComponent('Thank You for Contacting Arafat Developer')}&html=${encodeURIComponent(welcomeEmail(name))}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error('Email API responded ' + r.status);
}

module.exports = async (req, res) => {
  if (req.method === 'GET') return res.status(200).json(await diagnose());
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  const origin = req.headers.origin;
  if (!origin || new URL(origin).host !== req.headers.host) return res.status(403).json({ ok: false });

  const b = req.body || {};
  if (b.website) return res.status(200).json({ ok: true, emailed: true }); // honeypot: bots only

  const data = { name: clean(b.name, 60), email: clean(b.email, 120), subject: clean(b.subject, 120), message: clean(b.message, 3000) };
  if (!data.name || !data.subject || !data.message || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(data.email))
    return res.status(400).json({ ok: false, error: 'Please fill in every field with a valid email.' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 600000);
  if (recent.length >= 3) return res.status(429).json({ ok: false, error: 'Too many messages. Please try again in 10 minutes.' });
  const [tg, mail] = await Promise.allSettled([sendTelegram(data), sendEmail(data)]);
  if (tg.status === 'rejected') console.error(tg.reason.message);
  if (mail.status === 'rejected') console.error(mail.reason.message);
  if (tg.status === 'rejected') return res.status(502).json({ ok: false, error: `Your message could not be delivered. (${/^E\d/.test(tg.reason.message) ? tg.reason.message : 'E3: Telegram unreachable'})` });
  hits.set(ip, [...recent, now]); // only delivered messages count toward the limit
  return res.status(200).json({ ok: true, emailed: mail.status === 'fulfilled' });
};
