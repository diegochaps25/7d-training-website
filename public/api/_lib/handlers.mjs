import { renderEmail } from '../../coaching-email.mjs';
import { sql } from './db.mjs';
import { parseInquiry } from './validate.mjs';
import { COACHING_EMAIL, experienceLabel, hoursLabel, goalLabel } from './copy.mjs';
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createInquiry, listInquiries, updateInquiry } from "./inquiries.mjs";

const COOKIE = "7d_inbox";
const hits = globalThis.assessmentRateLimit ??= new Map();

function inboxToken() {
  return process.env.INBOX_TOKEN?.trim() ?? "";
}

function devInboxOpen() {
  return inboxToken() === "" && !process.env.VERCEL && process.env.NODE_ENV !== "production";
}

function sessionValue(token) {
  return createHmac("sha256", token).update("7d-training-inbox-v1").digest("base64url");
}

function safeEqual(left, right) {
  const a = createHash("sha256").update(String(left)).digest();
  const b = createHash("sha256").update(String(right)).digest();
  return timingSafeEqual(a, b);
}

function cookieValue(headers, name) {
  const header = headers.cookie || headers.Cookie || "";
  for (const part of String(header).split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return "";
}

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) return forwarded.split(",")[0].trim();
  return req.socket?.remoteAddress || "local";
}

function limited(key, max, windowMs) {
  if (hits.size > 5000) hits.clear();
  const now = Date.now();
  const recent = (hits.get(key) || []).filter((time) => now - time < windowMs);
  if (recent.length >= max) {
    hits.set(key, recent);
    return true;
  }
  recent.push(now);
  hits.set(key, recent);
  return false;
}

function originAllowed(req) {
  const origin = req.headers.origin || req.headers.Origin;
  if (!origin) return true;
  const host = req.headers["x-forwarded-host"] || req.headers.host || req.headers.Host;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function json(status, body, extraHeaders = {}) {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

function cookieHeader(value, req, maxAge) {
  const proto = req.headers["x-forwarded-proto"] || "";
  const secure = proto === "https" || Boolean(process.env.VERCEL) ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

async function readJson(req) {
  if (req.body && typeof req.body === "object" && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") {
    if (!req.body) return {};
    return JSON.parse(req.body);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8000) {
      const error = new Error("That submission is too large.");
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (size === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function inboxAuth(req) {
  if (devInboxOpen()) return { ok: true, dev: true };
  if (!inboxToken()) {
    return { ok: false, result: json(503, { error: "The coaching inbox is not configured yet." }) };
  }
  if (safeEqual(cookieValue(req.headers, COOKIE), sessionValue(inboxToken()))) {
    return { ok: true, dev: false };
  }
  return { ok: false, result: json(401, { error: "Enter the coaching inbox token." }) };
}

function failure(error, audience) {
  if (error instanceof SyntaxError) return json(400, { error: "Send the assessment as JSON." });
  if (error.status) return json(error.status, { error: error.message });
  if (error.code === "database_unconfigured") {
    const message =
      audience === "athlete"
        ? "We could not save your assessment right now. Please try again, or message us on WhatsApp."
        : "Assessment storage is not configured yet.";
    return json(503, { error: message });
  }
  console.error("assessment api failed", error.code || "unknown");
  return json(500, { error: "Something went wrong. Please try again." });
}

export async function handleRequest(req, url) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  try {
    if (!originAllowed(req)) return json(403, { error: "This form can only be sent from the 7D Training website." });
    if (req.method === "POST" && path === "/api/assessments") return await postAssessment(req);
    if (req.method === "POST" && path === "/api/inbox/session") return await postSession(req);
    if (req.method === "DELETE" && path === "/api/inbox/session") return deleteSession(req);
    if (req.method === "GET" && path === "/api/inbox/inquiries") return await getInquiries(req);
    const match = path.match(/^\/api\/inbox\/inquiries\/([0-9a-f-]{36})$/i);
    if (req.method === 'POST' && (match || path === '/api/inbox/inquiries')) return await coachMail(req, match?.[1]);
    if (req.method === "PATCH" && match) return await patchInquiry(req, match[1]);
    if (path.startsWith("/api/")) return json(404, { error: "Not found." });
    return null;
  } catch (error) {
    return failure(error, "coach");
  }
}

async function coachingTransport(pass) {
  const { default: nodemailer } = await import('nodemailer');
  return nodemailer.createTransport({
    host: 'mail.privateemail.com', port: 465, secure: true,
    auth: { user: COACHING_EMAIL, pass },
    connectionTimeout: 8000, greetingTimeout: 8000, socketTimeout: 15000,
    disableFileAccess: true, disableUrlAccess: true
  });
}

// Send only to the coaching mailbox. Keep contact details in the private inbox.
async function notifyCoach() {
  const pass = process.env.COACHING_SMTP_PASSWORD?.trim();
  if (!pass) throw Object.assign(new Error('Mailbox not configured'), {code:'NO_SMTP_PASSWORD'});
  const smtp = await coachingTransport(pass);
  const inboxUrl = 'https://www.7dtraining.com/inbox.html';
  const time = new Intl.DateTimeFormat('es-CO', {
    timeZone:'America/Bogota', dateStyle:'medium', timeStyle:'medium'
  }).format(new Date());
  const subject = 'Nueva evaluación 7D Training · ' + time;
  const text = 'Un potencial cliente completó la evaluación en 7D Training.\n\n' + time + ' (Bogotá)\n\nAbre la bandeja para revisar sus respuestas y elegir el seguimiento.\n' + inboxUrl;
  const html = '<div lang="es" style="background:#eff4fc;padding:20px 10px;font:16px/1.5 Arial,sans-serif;color:#263752">' +
    '<div style="max-width:520px;margin:auto;background:#fff;border-radius:14px;padding:24px">' +
    '<img width="88" height="88" alt="7D Training" src="https://www.7dtraining.com/assets/images/photo_Logo_7d_Trainign-1757015790518.jpg">' +
    '<h1 style="color:#1e3a8a;font-size:24px;margin:0">Nueva evaluación recibida</h1>' +
    '<p style="color:#526581;font-size:14px">' + time + ' (Bogotá)</p>' +
    '<p>Un potencial cliente completó la evaluación en 7D Training. Revisa sus respuestas para recomendarle entrenamiento personal o Project Podium.</p>' +
    '<a style="display:inline-block;background:#c2410c;color:#fff;font-weight:bold;text-decoration:none;padding:13px 20px;border-radius:8px" href="' + inboxUrl + '">Ver evaluaciones</a></div></div>';
  const result = await smtp.sendMail({
    from: { name:'7D Training | Evaluaciones', address:COACHING_EMAIL },
    to: COACHING_EMAIL, envelope: {from:COACHING_EMAIL,to:[COACHING_EMAIL]},
    subject, text, html
  });
  if (!result.accepted?.length) throw Object.assign(new Error('No recipient accepted'),{code:'NOT_ACCEPTED'});
}

async function sendAthleteCopy(record, saved) {
  const address = record.email;
  if (!/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address) || /\.invalid$/i.test(address)) {
    throw Object.assign(new Error('Invalid recipient'), {code:'INVALID_RECIPIENT'});
  }
  const hash = createHash('sha256').update(address).digest('hex');
  if (limited('receipt:' + hash, 2, 60 * 60 * 1000)) {
    throw Object.assign(new Error('Receipt limit'), {code:'RECEIPT_LIMIT'});
  }
  const pass = process.env.COACHING_SMTP_PASSWORD?.trim();
  if (!pass) throw Object.assign(new Error('Mailbox not configured'), {code:'NO_SMTP_PASSWORD'});
  // Use only server-defined labels and recommendations, never arbitrary form text.
  const body = ['Thanks for completing your free assessment. Here is your copy.',
    [experienceLabel(record.experience), hoursLabel(record.weeklyHours), record.goals.map(goalLabel).join(', ')].filter(Boolean).join(' · '),
    saved.focus, saved.structure, saved.priorities, saved.nextSteps].join('\n\n');
  const content = renderEmail(saved.suggestedRoute, body);
  const smtp = await coachingTransport(pass);
  const info = await smtp.sendMail({
    from: {name:'7D Training', address:COACHING_EMAIL}, replyTo:COACHING_EMAIL,
    to: {name:'', address}, envelope:{from:COACHING_EMAIL, to:[address]},
    subject:'Your free assessment | 7D Training', ...content
  });
  if (!info.accepted?.length) throw Object.assign(new Error('No recipient accepted'), {code:'NOT_ACCEPTED'});
}

async function postAssessment(req) {
  try {
    const max = Number(process.env.ASSESSMENT_RATE_LIMIT || 8);
    if (limited(`assessment:${clientIp(req)}`, max, 60 * 60 * 1000)) {
      return json(429, {
        error: "Too many assessments from this network. Please try again later or message us on WhatsApp.",
      });
    }
    const input = await readJson(req);
    const record = parseInquiry(input);
    const saved = await createInquiry(input);
    // Independent deliveries. SMTP failure must not cause duplicate database submissions.
    const results = await Promise.allSettled([notifyCoach(), sendAthleteCopy(record, saved)]);
    results.forEach((result, index) => {
      const channel = index === 0 ? 'coach' : 'athlete';
      if (result.status === 'rejected') console.error('assessment mail failed', channel, result.reason?.code || 'unknown', result.reason?.responseCode || '');
      else console.info('assessment mail accepted', channel);
    });
    return json(201, saved);
  } catch (error) {
    return failure(error, "athlete");
  }
}

async function postSession(req) {
  try {
    if (limited(`inbox-login:${clientIp(req)}`, 8, 15 * 60 * 1000)) {
      return json(429, { error: "Too many sign-in attempts. Wait a few minutes and try again." });
    }
    if (devInboxOpen()) return json(200, { ok: true, dev: true });
    if (!inboxToken()) return json(503, { error: "The coaching inbox is not configured yet." });
    const body = await readJson(req);
    if (!safeEqual(String(body.token ?? ""), inboxToken())) {
      return json(401, { error: "That token was not accepted." });
    }
    return json(200, { ok: true }, { "set-cookie": cookieHeader(sessionValue(inboxToken()), req, 60 * 60 * 12) });
  } catch (error) {
    return failure(error, "coach");
  }
}

function deleteSession(req) {
  const auth = inboxAuth(req);
  if (!auth.ok && auth.result.status !== 401) return auth.result;
  return json(200, { ok: true }, { "set-cookie": cookieHeader("", req, 0) });
}

async function getInquiries(req) {
  const auth = inboxAuth(req);
  if (!auth.ok) return auth.result;
  try {
    const inquiries = await listInquiries();
    const history = inquiries.length ? await sql(
      'select inquiry_id, route, sent_at from assessment_emails where inquiry_id = any($1::text[])',
      [inquiries.map(item => item.id)]
    ) : [];
    for (const item of inquiries) item.emails = history.filter(row => row.inquiry_id === item.id);
    return json(200, { inquiries, devAccess: auth.dev, mailReady: !!process.env.COACHING_SMTP_PASSWORD?.trim() && !auth.dev });
  } catch (error) {
    return failure(error, "coach");
  }
}

async function patchInquiry(req, id) {
  const auth = inboxAuth(req);
  if (!auth.ok) return auth.result;
  try {
    const inquiry = await updateInquiry(id, await readJson(req));
    return json(200, { inquiry });
  } catch (error) {
    return failure(error, "coach");
  }
}

// A reservation prevents a second request from sending the same invitation.
// Keep it if SMTP acceptance is uncertain, including a crash after DATA.
async function coachMail(req, id) {
  const auth = inboxAuth(req);
  if (!auth.ok) return auth.result;
  const pass = process.env.COACHING_SMTP_PASSWORD?.trim();
  if (auth.dev || !pass) return json(503, { error: 'Connect the coaching mailbox in Vercel first.' });
  if (!req.headers.origin || !/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(403, {error:'Use the coaching inbox.'});
  if (limited('coach-mail', 25, 60000)) return json(429, {error:'Wait one minute before trying again.'});
  const smtp = await coachingTransport(pass);
  if (!id) {
    try { await smtp.verify(); return json(200, { ok: true }); }
    catch { return json(502, { error: 'Could not sign in to Private Email. Check the app password and SMTP access.' }); }
  }
  const { route, subject, text } = await readJson(req);
  if (!['short_assessment','project_podium'].includes(route) || typeof subject !== 'string' ||
      !subject.trim() || subject.length > 150 || /[\r\n\0]/.test(subject) || typeof text !== 'string' ||
      !text.trim() || text.length > 5000) return json(400, {error:'Review the subject and message.'});
  const content = renderEmail(route, text);
  const [row] = await sql('select email from assessment_inquiries where id=$1 and consent=true', [id]);
  if (!row || !/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(row.email) || /\.invalid$/i.test(row.email)) {
    return json(400, {error:'This test or invalid address cannot receive mail.'});
  }
  const key = [id, route];
  const claim = await sql('insert into assessment_emails (inquiry_id, route) values ($1,$2) on conflict do nothing returning inquiry_id', key);
  if (!claim.length) return json(409, {error:'Already sent or awaiting confirmation. Refresh the inbox.'});
  let info;
  try {
    info = await smtp.sendMail({ from: {name:'Diego | 7D Training', address:COACHING_EMAIL},
      to: {address:row.email, name:''}, envelope:{from:COACHING_EMAIL,to:[row.email]},
      replyTo:COACHING_EMAIL, subject:subject.trim(), html:content.html, text:content.text });
  } catch (err) {
    if (err.responseCode >= 400 || ['EAUTH','EDNS','ECONNECTION','EENVELOPE'].includes(err.code) || err.command === 'CONN') {
      await sql('delete from assessment_emails where inquiry_id=$1 and route=$2 and sent_at is null',key);
      return json(502,{error:err.code==='EAUTH' ? 'Mailbox sign-in failed. Check the app password.' : 'Email was not accepted. Check the address and mailbox connection.'});
    }
    return json(502,{error:'Delivery uncertain. Check with your email provider before retrying.'});
  }
  if (!info.accepted?.length) return json(502,{error:'No confirmation from the mail server.'});
  try {
    await sql('with sent as (update assessment_emails set sent_at=now(), message_id=$3 where inquiry_id=$1 and route=$2 returning inquiry_id) update assessment_inquiries set route=$2, updated_at=now() where id in (select inquiry_id from sent)', [...key, info.messageId]);
  } catch {
    return json(202,{warning:'Email accepted, but the status could not be saved. Do not resend.'});
  }
  return json(200,{ok:true});
}
