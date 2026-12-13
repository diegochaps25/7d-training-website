import { handleRequest } from "./handlers.mjs";

export function vercelHandler() {
  return async function handler(req, res) {
    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
    const proto = req.headers["x-forwarded-proto"] || "https";
    let url = new URL(req.url || "/", `${proto}://${host}`);
    if (req.query?.id && !url.pathname.includes(String(req.query.id))) {
      url = new URL(`/api/inbox/inquiries/${req.query.id}`, `${proto}://${host}`);
    }
    const result = await handleRequest(req, url);
    res.writeHead(result?.status || 404, result?.headers || { "content-type": "application/json; charset=utf-8" });
    res.end(result?.body || JSON.stringify({ error: "Not found." }));
  };
}
