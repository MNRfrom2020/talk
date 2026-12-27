/**
 * Local dev server for the Neon Functions handler in functions/auth/index.ts.
 * Listens on 127.0.0.1:8787. Vite proxies /api/* here (see vite.config.ts).
 * Run: npm run dev:functions
 * Env values come from .env.local via tsx --env-file-if-exists.
 */
import { createServer } from "node:http";
import process from "node:process";
import { handleRequest } from "../functions/auth/index";

const requestedPort = Number(process.env.FUNCTIONS_PORT?.trim() || 8787);
const port =
  Number.isInteger(requestedPort) && requestedPort > 0 && requestedPort < 65536
    ? requestedPort
    : 8787;
const host = "127.0.0.1";

const server = createServer(async (req, res) => {
  try {
    const url = new URL(
      req.url ?? "/",
      `http://${req.headers.host ?? `${host}:${port}`}`
    );

    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const item of value) headers.append(key, item);
      } else {
        headers.set(key, value);
      }
    }

    let body: BodyInit | undefined;
    if (req.method !== "GET" && req.method !== "HEAD") {
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      body = Buffer.concat(chunks);
    }

    const request = new Request(url, { method: req.method, headers, body });
    const response = await handleRequest(request);

    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      const name = key.toLowerCase();
      if (name === "set-cookie" || name === "transfer-encoding") return;
      res.setHeader(key, value);
    });

    const cookies =
      typeof response.headers.getSetCookie === "function"
        ? response.headers.getSetCookie()
        : [];
    if (cookies.length > 0) {
      res.setHeader("set-cookie", cookies);
    } else {
      const single = response.headers.get("set-cookie");
      if (single) res.setHeader("set-cookie", single);
    }

    const payload = Buffer.from(await response.arrayBuffer());
    res.end(payload);
  } catch (error) {
    console.error(
      "[dev-functions] request failed:",
      error instanceof Error ? error.name : "unknown"
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json");
    }
    res.end(JSON.stringify({ error: "internal_error" }));
  }
});

server.listen(port, host, () => {
  console.log(`[dev-functions] listening on http://${host}:${port}`);
});
