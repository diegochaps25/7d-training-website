import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const port = 4179;
const token = "test-inbox-token";
const dir = await mkdtemp(join(tmpdir(), "7d-assessments-"));
const root = fileURLToPath(new URL("..", import.meta.url));

const env = { ...process.env, PORT: String(port), HOST: "127.0.0.1", INBOX_TOKEN: token, PGLITE_DIR: dir };
delete env.DATABASE_URL;
delete env.DATABASE_URL_UNPOOLED;
delete env.VERCEL;
delete env.NODE_ENV;

const server = spawn(process.execPath, ["server.mjs"], { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] });
let logs = "";
server.stdout.on("data", (chunk) => { logs += chunk; });
server.stderr.on("data", (chunk) => { logs += chunk; });

const base = `http://127.0.0.1:${port}`;

function athlete(overrides = {}) {
  return {
    firstName: "Ada",
    lastName: "Rivera",
    email: "ada@example.com",
    phone: "+57 300 000 0000",
    experience: "beginner",
    goals: ["triathlon"],
    weeklyHours: "5-7",
    consent: true,
    ...overrides,
  };
}

try {
  await waitForServer();
  await expectStatus("GET", "/api/inbox/inquiries", 401);

  const beginner = await expectJson("POST", "/api/assessments", athlete(), 201);
  assert(beginner.suggestedRoute === "project_podium", "beginner with 5-7 hours should route to Project Podium");
  assert(beginner.followUp.includes("coaching@7dtraining.com"), "follow-up should name the coaching email");
  assert(!beginner.email, "public response should not echo a stored record");

  const advanced = await expectJson("POST", "/api/assessments", athlete({
    firstName: "Luis",
    lastName: "Gomez",
    email: "luis@example.com",
    experience: "advanced",
    goals: ["triathlon", "running"],
    weeklyHours: "13-18",
  }), 201);
  assert(advanced.suggestedRoute === "short_assessment", "advanced athletes should get a short assessment");

  await expectStatus("POST", "/api/assessments", athlete({ consent: false, email: "nope@example.com" }), 400);
  await expectStatus("POST", "/api/assessments", athlete({ email: "not-an-email" }), 400);

  await expectStatus("POST", "/api/inbox/session", { token: "wrong" }, 401);
  const login = await fetch(`${base}/api/inbox/session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token }),
  });
  assert(login.status === 200, `login status ${login.status}`);
  const cookie = login.headers.get("set-cookie")?.split(";")[0];
  assert(cookie?.startsWith("7d_inbox="), "login should set the inbox cookie");

  const inbox = await expectJson("GET", "/api/inbox/inquiries", null, 200, cookie);
  assert(inbox.inquiries.length === 2, `expected 2 inquiries, got ${inbox.inquiries.length}`);
  assert(inbox.devAccess === false, "token login is not dev access");
  const stored = inbox.inquiries.find((item) => item.email === "ada@example.com");
  assert(stored?.suggestedRoute === "project_podium", "stored suggestion should match");

  const updated = await expectJson("PATCH", `/api/inbox/inquiries/${stored.id}`, {
    route: "project_podium",
    coachNote: "Sent the Project Podium link from coaching@7dtraining.com",
  }, 200, cookie);
  assert(updated.inquiry.route === "project_podium", "route should update");
  assert(updated.inquiry.coachNote.includes("coaching@7dtraining.com"), "note should save");

  await expectStatus("PATCH", `/api/inbox/inquiries/${stored.id}`, { route: "nope" }, 400, cookie);
  await expectStatus("GET", "/api/_lib/db.mjs", 404);
  console.log("assessment inquiries ok");
} catch (error) {
  console.error(logs);
  throw error;
} finally {
  server.kill();
  await rm(dir, { recursive: true, force: true });
}

async function waitForServer() {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (server.exitCode != null) throw new Error(`server exited ${server.exitCode}\n${logs}`);
    try {
      const response = await fetch(`${base}/`);
      if (response.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  throw new Error(`server did not start\n${logs}`);
}

async function expectStatus(method, path, body, status = body, cookie) {
  const actualStatus = cookie === undefined && typeof status === "number" && typeof body === "number" ? body : status;
  const payload = typeof body === "number" ? null : body;
  const response = await send(method, path, payload, cookie);
  if (response.status !== actualStatus) {
    throw new Error(`${method} ${path} expected ${actualStatus}, got ${response.status}: ${await response.text()}`);
  }
}

async function expectJson(method, path, body, status, cookie) {
  const response = await send(method, path, body, cookie);
  const payload = await response.json();
  if (response.status !== status) {
    throw new Error(`${method} ${path} expected ${status}, got ${response.status}: ${JSON.stringify(payload)}`);
  }
  return payload;
}

function send(method, path, body, cookie) {
  return fetch(`${base}${path}`, {
    method,
    headers: {
      accept: "application/json",
      ...(body ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
