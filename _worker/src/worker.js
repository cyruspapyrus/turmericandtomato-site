// Message form backend for turmericandtomato.com (static site on GitHub Pages).
// POST /message (JSON): validate, save to KV, then email it to MAIL_TO through Resend.
// A message is stored before the email is attempted, so a mail failure never loses one.

const SITE_ORIGINS = ["https://turmericandtomato.com", "https://www.turmericandtomato.com"];
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_BODY = 12_000;
const PER_IP_PER_HOUR = 6;

const FIELDS = { name: 120, email: 200, about: 80, message: 3000, page: 300 };
const ABOUT = new Set([
  "Fresh turmeric, pickup in Boyds",
  "Tomatoes, summer pre-order",
  "Dried turmeric, tell me when it's ready",
  "Something else",
]);

const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...(origin ? corsHeaders(origin) : {}) },
  });
}

function clean(raw) {
  const msg = {};
  for (const [key, max] of Object.entries(FIELDS)) {
    const v = raw[key];
    msg[key] = typeof v === "string" ? v.trim().slice(0, max) : "";
  }
  return msg;
}

function problems(msg) {
  const out = [];
  if (msg.name.length < 2) out.push("name");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(msg.email)) out.push("email");
  if (!ABOUT.has(msg.about)) out.push("about");
  if (msg.message.length < 2) out.push("message");
  return out;
}

function emailHtml(msg, meta) {
  const row = (label, value) =>
    value
      ? `<tr><td style="padding:7px 14px 7px 0;color:#5d4a3c;white-space:nowrap;vertical-align:top">${esc(label)}</td><td style="padding:7px 0;color:#2a1a10">${esc(value).replace(/\n/g, "<br>")}</td></tr>`
      : "";
  return `<!doctype html><html><body style="margin:0;background:#fbf3e0;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif">
<div style="max-width:620px;margin:0 auto;padding:28px 20px">
<h1 style="font-size:20px;margin:0 0 6px;color:#2a1a10">New message from turmericandtomato.com</h1>
<p style="margin:0 0 20px;color:#5d4a3c;font-size:14px">Reply to this email to answer ${esc(msg.name)} directly.</p>
<table cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:15px;line-height:1.5;background:#fff;border:1px solid #f3e6c6;border-radius:6px;width:100%">
<tbody><tr><td style="padding:16px 20px"><table cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%">
${row("Name", msg.name)}
${row("Email", msg.email)}
${row("About", msg.about)}
${row("Message", msg.message)}
</table></td></tr></tbody></table>
<p style="margin:18px 0 0;color:#5d4a3c;font-size:12px">Received ${esc(meta.received_at)}${meta.country ? ` · ${esc(meta.country)}` : ""} · ${esc(meta.id)}</p>
</div></body></html>`;
}

function emailText(msg, meta) {
  return `New message from turmericandtomato.com\n\nName: ${msg.name}\nEmail: ${msg.email}\nAbout: ${msg.about}\n\n${msg.message}\n\nReply to this email to answer ${msg.name} directly.\nReceived ${meta.received_at} (${meta.id})`;
}

async function sendEmail(env, msg, meta) {
  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not set");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: String(env.MAIL_TO).split(",").map((s) => s.trim()).filter(Boolean),
      reply_to: msg.email,
      subject: `Turmeric & Tomato: ${msg.name}, ${msg.about}`,
      html: emailHtml(msg, meta),
      text: emailText(msg, meta),
    }),
  });
  if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin") || "";
    const allowedOrigin = SITE_ORIGINS.includes(origin) || LOCAL_ORIGIN.test(origin) ? origin : "";

    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname !== "/message") return new Response("Not found", { status: 404 });

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(allowedOrigin || SITE_ORIGINS[0]) });
    }
    if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405, allowedOrigin);
    if (!allowedOrigin) return json({ ok: false, error: "origin_not_allowed" }, 403, "");

    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, error: "too_large" }, 413, allowedOrigin);
    let raw;
    try { raw = JSON.parse(text); } catch { return json({ ok: false, error: "bad_json" }, 400, allowedOrigin); }

    // Bots fill the hidden field or submit instantly. Tell them it worked and drop it.
    if ((typeof raw.company_fax === "string" && raw.company_fax.trim()) || Number(raw.elapsed_ms) < 2500) {
      return json({ ok: true }, 200, allowedOrigin);
    }

    const msg = clean(raw);
    const bad = problems(msg);
    if (bad.length) return json({ ok: false, error: "invalid", fields: bad }, 422, allowedOrigin);

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const hour = new Date().toISOString().slice(0, 13);
    const rlKey = `rl:${ip}:${hour}`;
    const count = Number((await env.MESSAGES.get(rlKey)) || 0);
    if (count >= PER_IP_PER_HOUR) return json({ ok: false, error: "rate_limited" }, 429, allowedOrigin);
    await env.MESSAGES.put(rlKey, String(count + 1), { expirationTtl: 7200 });

    const received_at = new Date().toISOString();
    const id = `msg:${received_at}:${crypto.randomUUID().slice(0, 8)}`;
    const meta = { id, received_at, country: request.cf?.country || "" };
    await env.MESSAGES.put(id, JSON.stringify({ ...msg, ...meta, emailed: false }));

    try {
      await sendEmail(env, msg, meta);
      await env.MESSAGES.put(id, JSON.stringify({ ...msg, ...meta, emailed: true }));
    } catch (err) {
      // The message is saved; list it with `npm run messages` in _worker/ if the email never arrives.
      console.error("message email failed", id, String(err));
    }
    return json({ ok: true }, 200, allowedOrigin);
  },
};
