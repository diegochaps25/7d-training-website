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
    if (req.method === "PATCH" && match) return await patchInquiry(req, match[1]);
    if (path.startsWith("/api/")) return json(404, { error: "Not found." });
    return null;
  } catch (error) {
    return failure(error, "coach");
  }
}

async function postAssessment(req) {
  try {
    const max = Number(process.env.ASSESSMENT_RATE_LIMIT || 8);
    if (limited(`assessment:${clientIp(req)}`, max, 60 * 60 * 1000)) {
      return json(429, {
        error: "Too many assessments from this network. Please try again later or message us on WhatsApp.",
      });
    }
    const saved = await createInquiry(await readJson(req));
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
    return json(200, { inquiries, devAccess: auth.dev });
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
