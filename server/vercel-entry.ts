/**
 * Source for the Vercel Node.js serverless function.
 *
 * All /api/* requests (and the legacy /auth/callback path) are rewritten here
 * by vercel.json. This file only adapts Vercel's Node (req, res) pair to the
 * Web Fetch handler in functions/auth/index.ts. It contains no business logic.
 *
 * Build it with `npm run build:api` to produce api/index.cjs.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleRequest } from "../functions/auth/index";

type VercelRequest = IncomingMessage & {
  /** Vercel parses JSON/urlencoded/text bodies into this property. */
  body?: unknown;
};

type VercelResponse = ServerResponse;

type HeadersWithSetCookie = Headers & {
  getSetCookie?: () => string[];
};

const HOP_BY_HOP_HEADERS = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

/** Legacy MNR ID callback path, mapped to the existing handler route. */
const LEGACY_CALLBACK_PATH = "/auth/callback";
const CALLBACK_HANDLER_PATH = "/api/auth/mnr/callback";

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const first = raw?.split(",")[0]?.trim();
  return first ? first : undefined;
}

function buildRequestHeaders(req: VercelRequest): Headers {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}

/**
 * Keeps the raw bytes when Vercel leaves the body as a Buffer. When Vercel
 * already parsed JSON/form data, re-serialize it; the handler reads the same
 * format. If the stream is still unread, read it directly.
 */
async function readRequestBody(req: VercelRequest): Promise<BodyInit | undefined> {
  if (req.method === "GET" || req.method === "HEAD") return undefined;

  const pre = req.body;
  if (pre !== undefined) {
    if (Buffer.isBuffer(pre)) return new Uint8Array(pre);
    if (pre instanceof Uint8Array) return new Uint8Array(pre);
    if (pre instanceof ArrayBuffer) return pre;
    if (typeof pre === "string") return pre;
    if (pre instanceof URLSearchParams) return pre;
    try {
      return JSON.stringify(pre);
    } catch {
      return undefined;
    }
  }

  if (req.readableEnded || req.destroyed) return undefined;

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string));
  }
  if (chunks.length === 0) return undefined;
  return new Uint8Array(Buffer.concat(chunks));
}

async function sendResponse(
  req: VercelRequest,
  res: VercelResponse,
  response: Response
): Promise<void> {
  res.statusCode = response.status;
  if (response.statusText) res.statusMessage = response.statusText;

  response.headers.forEach((value, key) => {
    const name = key.toLowerCase();
    if (name === "set-cookie" || HOP_BY_HOP_HEADERS.has(name)) return;
    res.setHeader(key, value);
  });

  // Preserve every Set-Cookie header instead of joining them into one value.
  const headers = response.headers as HeadersWithSetCookie;
  const cookies =
    typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  if (cookies.length > 0) {
    res.setHeader("set-cookie", cookies);
  } else {
    const single = response.headers.get("set-cookie");
    if (single) res.setHeader("set-cookie", single);
  }

  const hasNoBody =
    response.body === null ||
    req.method === "HEAD" ||
    response.status === 204 ||
    response.status === 205 ||
    response.status === 304;
  if (hasNoBody) {
    res.end();
    return;
  }

  const payload = Buffer.from(await response.arrayBuffer());
  res.end(payload);
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
): Promise<void> {
  try {
    const protocol =
      firstHeaderValue(req.headers["x-forwarded-proto"]) ??
      ((req.socket as { encrypted?: boolean }).encrypted ? "https" : "http");
    const host =
      firstHeaderValue(req.headers["x-forwarded-host"]) ??
      firstHeaderValue(req.headers.host) ??
      "localhost";

    const url = new URL(req.url ?? "/", `${protocol}://${host}`);

    // A legacy callback that was registered with the MNR ID provider at
    // /auth/callback reaches the function with that path. The handler only
    // knows /api/auth/mnr/callback, so map the path and keep the query.
    if (url.pathname === LEGACY_CALLBACK_PATH) {
      url.pathname = CALLBACK_HANDLER_PATH;
    }

    const method = req.method ?? "GET";
    const body = await readRequestBody(req);
    const request = new Request(url, {
      method,
      headers: buildRequestHeaders(req),
      body,
    });

    const response = await handleRequest(request);
    await sendResponse(req, res, response);
  } catch (error) {
    console.error(
      "[vercel-api] request failed:",
      error instanceof Error ? error.name : "unknown"
    );
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("content-type", "application/json; charset=utf-8");
    }
    res.end(JSON.stringify({ error: "internal_error" }));
  }
}
