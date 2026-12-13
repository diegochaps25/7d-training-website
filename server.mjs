import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { attachLocalDatabase, databaseConfigured } from "./public/api/_lib/db.mjs";
import { handleRequest } from "./public/api/_lib/handlers.mjs";

if (!databaseConfigured()) {
  if (process.env.NODE_ENV === "production") {
    console.error("DATABASE_URL is not set. Assessment storage is disabled.");
  } else {
    const { localSql } = await import("./lib/local-db.mjs");
    attachLocalDatabase(localSql);
    console.log("Assessment storage is using the local database.");
  }
} else {
  console.log("Assessment storage is using Postgres.");
}

const publicDir = fileURLToPath(new URL("./public/", import.meta.url));
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || "127.0.0.1";

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webp": "image/webp",
  ".webmanifest": "application/manifest+json",
};

function isInsidePublic(filePath) {
  const root = publicDir.endsWith(sep) ? publicDir : publicDir + sep;
  return filePath.startsWith(root);
}

function blocked(filePath) {
  const relative = filePath.slice(publicDir.length);
  return relative.startsWith(`${sep}api${sep}`) || relative.includes(`${sep}node_modules${sep}`);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || `${host}:${port}`}`);
    if (url.pathname.startsWith("/api/")) {
      const result = await handleRequest(req, url);
      res.writeHead(result?.status || 404, result?.headers || { "content-type": "application/json; charset=utf-8" });
      res.end(result?.body || JSON.stringify({ error: "Not found." }));
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname.endsWith("/")) pathname += "index.html";
    const filePath = normalize(join(publicDir, pathname));
    if (!isInsidePublic(filePath) || blocked(filePath)) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const info = await stat(filePath).catch(() => null);
    if (!info?.isFile()) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const headers = { "content-type": types[extname(filePath).toLowerCase()] || "application/octet-stream" };
    if (filePath.endsWith(`${sep}inbox.html`)) headers["x-robots-tag"] = "noindex";
    res.writeHead(200, headers);
    createReadStream(filePath).pipe(res);
  } catch (error) {
    console.error("request failed", error.code || "unknown");
    if (!res.headersSent) {
      res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("Something went wrong");
    }
  }
});

server.listen(port, host, () => {
  console.log(`7D Training site listening on http://${host}:${port}`);
});
