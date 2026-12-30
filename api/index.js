"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// server/vercel-entry.ts
var vercel_entry_exports = {};
__export(vercel_entry_exports, {
  default: () => handler
});
module.exports = __toCommonJS(vercel_entry_exports);

// functions/api/admin.ts
var import_node_crypto2 = require("node:crypto");

// functions/auth/db.ts
var import_node_process2 = __toESM(require("node:process"));
var import_pg = require("pg");

// functions/auth/config.ts
var import_node_process = __toESM(require("node:process"));
var DEFAULT_MNR_ID_URL = "https://id.mnr.bd";
var REQUIRED_RUNTIME_ROLE = "app_app_runtime";
var ConfigError = class extends Error {
  code;
  constructor(code) {
    super(code);
    this.name = "ConfigError";
    this.code = code;
  }
};
function requireString(env, name, code) {
  const raw = env[name];
  if (typeof raw !== "string" || raw.trim() === "") {
    throw new ConfigError(code);
  }
  return raw;
}
function validateRoleDatabaseUrl(raw, requiredRole, codes) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) throw new ConfigError(codes.missing);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError(codes.invalid);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new ConfigError(codes.invalid);
  }
  if (!parsed.hostname || parsed.hash) {
    throw new ConfigError(codes.invalid);
  }
  let username;
  try {
    username = decodeURIComponent(parsed.username);
  } catch {
    throw new ConfigError(codes.invalid);
  }
  const queryUsers = parsed.searchParams.getAll("user");
  if (username !== requiredRole || queryUsers.some((user) => user !== requiredRole)) {
    throw new ConfigError(codes.role);
  }
  return value;
}
function validateRuntimeDatabaseUrl(raw) {
  return validateRoleDatabaseUrl(raw, REQUIRED_RUNTIME_ROLE, {
    missing: "DATABASE_URL_RUNTIME_MISSING",
    invalid: "DATABASE_URL_RUNTIME_INVALID",
    role: "DATABASE_URL_RUNTIME_ROLE"
  });
}
function normalizeMnrIdUrl(raw) {
  const value = (raw ?? "").trim() || DEFAULT_MNR_ID_URL;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError("MNR_ID_URL_INVALID");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError("MNR_ID_URL_INVALID");
  }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new ConfigError("MNR_ID_URL_INVALID");
  }
  const path = parsed.pathname.replace(/\/+$/, "");
  return {
    baseUrl: `${parsed.origin}${path}`,
    issuer: parsed.origin
  };
}
function parseAbsoluteHttpUrl(raw, missingCode, invalidCode) {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) throw new ConfigError(missingCode);
  if (/\s/.test(value)) throw new ConfigError(invalidCode);
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError(invalidCode);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ConfigError(invalidCode);
  }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.hash) {
    throw new ConfigError(invalidCode);
  }
  return parsed;
}
function parseAppOrigin(raw) {
  const parsed = parseAbsoluteHttpUrl(
    raw,
    "APP_ORIGIN_MISSING",
    "APP_ORIGIN_INVALID"
  );
  if (parsed.search || parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new ConfigError("APP_ORIGIN_INVALID");
  }
  return parsed.origin;
}
function parseRedirectUri(raw) {
  parseAbsoluteHttpUrl(
    raw,
    "MNR_REDIRECT_URI_MISSING",
    "MNR_REDIRECT_URI_INVALID"
  );
  return (raw ?? "").trim();
}
function loadAppOrigin(env = import_node_process.default.env) {
  return parseAppOrigin(env.APP_ORIGIN);
}
function loadConfig(env = import_node_process.default.env) {
  const databaseUrlRuntime = validateRuntimeDatabaseUrl(
    env.DATABASE_URL_RUNTIME
  );
  const { baseUrl: mnrIdUrl, issuer: mnrIssuer } = normalizeMnrIdUrl(
    env.MNR_ID_URL
  );
  const clientId = requireString(
    env,
    "MNR_CLIENT_ID",
    "MNR_CLIENT_ID_MISSING"
  ).trim();
  if (clientId.length > 1024 || /[\r\n]/.test(clientId)) {
    throw new ConfigError("MNR_CLIENT_ID_INVALID");
  }
  const clientSecret = requireString(
    env,
    "MNR_CLIENT_SECRET",
    "MNR_CLIENT_SECRET_MISSING"
  );
  return {
    databaseUrlRuntime,
    mnrIdUrl,
    mnrIssuer,
    mnrClientId: clientId,
    mnrClientSecret: clientSecret,
    mnrRedirectUri: parseRedirectUri(env.MNR_REDIRECT_URI),
    appOrigin: parseAppOrigin(env.APP_ORIGIN)
  };
}

// functions/auth/http.ts
var AuthError = class extends Error {
  status;
  code;
  constructor(status, code) {
    super(code);
    this.name = "AuthError";
    this.status = status;
    this.code = code;
  }
};
var MAX_RETURN_TO_LENGTH = 2048;
function hasControlChars(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
function appendVary(headers, value) {
  const current = headers.get("Vary");
  if (!current) {
    headers.set("Vary", value);
    return;
  }
  const entries = current.split(",").map((entry) => entry.trim().toLowerCase());
  if (!entries.includes(value.toLowerCase())) {
    headers.set("Vary", `${current}, ${value}`);
  }
}
function applyCorsHeaders(headers, request, appOrigin) {
  appendVary(headers, "Origin");
  const origin = request.headers.get("origin");
  if (origin && origin === appOrigin) {
    headers.set("Access-Control-Allow-Origin", appOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
  }
}
function jsonResponse(request, appOrigin, body, status = 200, extraHeaders) {
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "application/json; charset=utf-8");
  if (!headers.has("Cache-Control")) headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  appendVary(headers, "Origin");
  if (appOrigin) applyCorsHeaders(headers, request, appOrigin);
  return new Response(JSON.stringify(body), { status, headers });
}
function redirectResponse(request, appOrigin, location, status = 302, extraHeaders) {
  const headers = new Headers(extraHeaders);
  headers.set("Location", location);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  applyCorsHeaders(headers, request, appOrigin);
  return new Response(null, { status, headers });
}
function noContentResponse(request, appOrigin, extraHeaders) {
  const headers = new Headers(extraHeaders);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  applyCorsHeaders(headers, request, appOrigin);
  return new Response(null, { status: 204, headers });
}
function preflightResponse(request, appOrigin) {
  const headers = new Headers();
  headers.set("Cache-Control", "no-store");
  headers.set(
    "Access-Control-Allow-Methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  );
  headers.set("Access-Control-Allow-Headers", "Content-Type, X-Request-Id");
  headers.set("Access-Control-Max-Age", "600");
  appendVary(headers, "Origin");
  if (appOrigin) applyCorsHeaders(headers, request, appOrigin);
  return new Response(null, { status: 204, headers });
}
function methodNotAllowed(request, appOrigin, allow) {
  return jsonResponse(
    request,
    appOrigin,
    { error: "method_not_allowed" },
    405,
    { Allow: allow }
  );
}
function normalizeReturnTo(raw, appOrigin) {
  if (raw === null || raw === "") return "/";
  if (typeof raw !== "string") return null;
  if (raw.length > MAX_RETURN_TO_LENGTH) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || raw.includes("\\") || hasControlChars(raw)) {
    return null;
  }
  let decoded = raw;
  for (let i = 0; i < 3; i += 1) {
    let next;
    try {
      next = decodeURIComponent(decoded);
    } catch {
      break;
    }
    if (next === decoded) break;
    decoded = next;
    if (decoded.startsWith("//") || decoded.includes("\\") || hasControlChars(decoded)) {
      return null;
    }
  }
  let parsed;
  try {
    parsed = new URL(raw, appOrigin);
  } catch {
    return null;
  }
  if (parsed.origin !== appOrigin) return null;
  const normalized = `${parsed.pathname}${parsed.search}${parsed.hash}`;
  if (!normalized.startsWith("/") || normalized.startsWith("//") || normalized.includes("\\") || hasControlChars(normalized)) {
    return null;
  }
  return normalized;
}
function sanitizeErrorCode(raw) {
  if (!raw) return "oauth_error";
  const trimmed = raw.trim();
  if (/^[A-Za-z0-9._-]{1,64}$/.test(trimmed)) return trimmed;
  return "oauth_error";
}
function safeErrorCode(error) {
  if (error && typeof error === "object") {
    const code = error.code;
    if (typeof code === "string" && /^[A-Za-z0-9_.-]{1,32}$/.test(code)) {
      return code;
    }
    const name = error.name;
    if (typeof name === "string" && /^(TypeError|RangeError|SyntaxError|Error|AbortError)$/.test(name)) {
      return name;
    }
  }
  return "unknown";
}
function logAuthEvent(event, details) {
  const safeEvent = /^[A-Za-z0-9_.-]{1,64}$/.test(event) ? event : "auth_event";
  if (!details) {
    console.error(`[auth] ${safeEvent}`);
    return;
  }
  const safeDetails = {};
  for (const [key, value] of Object.entries(details)) {
    if (!/^[A-Za-z0-9_]{1,32}$/.test(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) {
      safeDetails[key] = value;
    } else if (typeof value === "boolean" || value === null) {
      safeDetails[key] = value;
    } else if (typeof value === "string" && /^[A-Za-z0-9_.-]{1,64}$/.test(value)) {
      safeDetails[key] = value;
    }
  }
  console.error(`[auth] ${safeEvent}`, JSON.stringify(safeDetails));
}

// functions/auth/db.ts
var pool = null;
var poolConnectionString = null;
function getPoolInstance(env = import_node_process2.default.env) {
  const connectionString = validateRuntimeDatabaseUrl(env.DATABASE_URL_RUNTIME);
  if (!pool || poolConnectionString !== connectionString) {
    const created = new import_pg.Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 3e4,
      connectionTimeoutMillis: 5e3
    });
    created.on("error", (error) => {
      logAuthEvent("db_pool_error", { code: safeErrorCode(error) });
    });
    pool = created;
    poolConnectionString = connectionString;
  }
  return pool;
}
function getPool(env = import_node_process2.default.env) {
  return getPoolInstance(env);
}
async function withTransaction(work, options = {}) {
  const source = options.connectable ?? getPoolInstance(options.env);
  const client = await source.connect();
  let began = false;
  try {
    await client.query("BEGIN");
    began = true;
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (began) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        logAuthEvent("db_rollback_failed", {
          code: safeErrorCode(rollbackError)
        });
      }
    }
    throw error;
  } finally {
    try {
      client.release?.();
    } catch {
    }
  }
}

// functions/auth/session.ts
var import_node_process4 = __toESM(require("node:process"));

// functions/auth/cookies.ts
var import_node_process3 = __toESM(require("node:process"));
var SESSION_COOKIE_NAME = "session";
var PRODUCTION_SESSION_COOKIE_NAME = "__Host-session";
var LOGIN_COOKIE_NAME = "mnr_login";
var PRODUCTION_LOGIN_COOKIE_NAME = "__Host-mnr_login";
var LOGIN_COOKIE_MAX_AGE_SECONDS = 600;
var MAX_COOKIE_HEADER_LENGTH = 16384;
function getSessionCookieName(env = import_node_process3.default.env) {
  return env.NODE_ENV === "production" ? PRODUCTION_SESSION_COOKIE_NAME : SESSION_COOKIE_NAME;
}
function isSecureLoginCookie(appOrigin, env = import_node_process3.default.env) {
  if (env.NODE_ENV === "production") return true;
  try {
    const url = new URL(appOrigin);
    return !(url.protocol === "http:" && url.hostname === "localhost");
  } catch {
    return true;
  }
}
function getLoginCookieName(appOrigin, env = import_node_process3.default.env) {
  return isSecureLoginCookie(appOrigin, env) ? PRODUCTION_LOGIN_COOKIE_NAME : LOGIN_COOKIE_NAME;
}
function serializeLoginCookie(name, value, secure) {
  const securePart = secure ? " Secure;" : "";
  return `${name}=${value}; Path=/; HttpOnly;${securePart} SameSite=Lax; Max-Age=${LOGIN_COOKIE_MAX_AGE_SECONDS}`;
}
function serializeClearedLoginCookie(name, secure) {
  const securePart = secure ? " Secure;" : "";
  return `${name}=; Path=/; HttpOnly;${securePart} SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
function parseCookieHeader(header) {
  const cookies = /* @__PURE__ */ new Map();
  if (!header || header.length > MAX_COOKIE_HEADER_LENGTH) return cookies;
  for (const part of header.split(";")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    if (!name || cookies.has(name)) continue;
    let value = trimmed.slice(separator + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    cookies.set(name, value);
  }
  return cookies;
}
function serializeSessionCookie(name, token, maxAgeSeconds) {
  const maxAge = Math.max(0, Math.floor(maxAgeSeconds));
  return `${name}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function serializeClearedSessionCookie(name) {
  return `${name}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

// functions/auth/crypto.ts
var import_node_crypto = require("node:crypto");
var TOKEN_BYTES = 32;
var PKCE_VERIFIER_BYTES = 32;
function randomToken() {
  return (0, import_node_crypto.randomBytes)(TOKEN_BYTES).toString("base64url");
}
function randomUuid() {
  return (0, import_node_crypto.randomUUID)();
}
function sha256(input) {
  return (0, import_node_crypto.createHash)("sha256").update(input).digest();
}
function createPkceChallenge(verifier) {
  return sha256(verifier).toString("base64url");
}
function createPkcePair() {
  const verifier = (0, import_node_crypto.randomBytes)(PKCE_VERIFIER_BYTES).toString("base64url");
  return { verifier, challenge: createPkceChallenge(verifier) };
}
function timingSafeEqualString(left, right) {
  const leftDigest = sha256(left);
  const rightDigest = sha256(right);
  return (0, import_node_crypto.timingSafeEqual)(leftDigest, rightDigest);
}

// functions/auth/session.ts
var ALLOWED_ADMIN_ROLES = ["super_admin", "editor"];
var NORMAL_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
var ADMIN_SESSION_TTL_SECONDS = 24 * 60 * 60;
var MAX_SESSION_TOKEN_LENGTH = 4096;
var SESSION_LOOKUP_SQL = `
  SELECT
    u.id::text AS id,
    u.email,
    u.display_name,
    u.avatar_url,
    m.role AS admin_role
  FROM app_sessions s
  JOIN app_users u ON u.id = s.user_id
  LEFT JOIN LATERAL (
    SELECT am.role
    FROM admin_memberships am
    WHERE am.user_id = u.id
      AND am.active = true
      AND am.revoked_at IS NULL
      AND (am.expires_at IS NULL OR am.expires_at > now())
      AND am.role IN ('super_admin', 'editor')
    ORDER BY
      CASE WHEN am.role = 'super_admin' THEN 0 ELSE 1 END,
      am.created_at ASC
    LIMIT 1
  ) m ON true
  WHERE s.token_hash = $1
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND u.status = 'active'
  LIMIT 1
`;
function isAdminRole(value) {
  return typeof value === "string" && ALLOWED_ADMIN_ROLES.includes(value);
}
function stringOrNull(value) {
  return typeof value === "string" ? value : null;
}
function readSessionToken(request, env = import_node_process4.default.env) {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const token = cookies.get(getSessionCookieName(env));
  if (!token || token.length > MAX_SESSION_TOKEN_LENGTH) return null;
  return token;
}
async function getSessionUser(request, options = {}) {
  const env = options.env ?? import_node_process4.default.env;
  const token = readSessionToken(request, env);
  if (!token) return null;
  const db = options.db ?? getPool(env);
  const tokenHash = sha256(token);
  const result = await db.query(SESSION_LOOKUP_SQL, [tokenHash]);
  const row = result.rows[0];
  if (!row) return null;
  const adminRole = isAdminRole(row.admin_role) ? row.admin_role : null;
  return {
    id: String(row.id),
    email: stringOrNull(row.email),
    displayName: stringOrNull(row.display_name),
    avatarUrl: stringOrNull(row.avatar_url),
    isAdmin: adminRole !== null,
    adminRole
  };
}
async function requireAdminSession(request, options = {}) {
  const user = await getSessionUser(request, options);
  if (!user) throw new AuthError(401, "unauthorized");
  if (!user.isAdmin || !user.adminRole) {
    throw new AuthError(403, "forbidden");
  }
  return {
    ...user,
    isAdmin: true,
    adminRole: user.adminRole
  };
}
async function handleMe(request, appOrigin, db, env = import_node_process4.default.env) {
  const user = await getSessionUser(request, { db, env });
  if (!user) {
    return jsonResponse(request, appOrigin, { error: "unauthorized" }, 401);
  }
  return jsonResponse(request, appOrigin, user, 200);
}
async function handleLogout(request, appOrigin, db, env = import_node_process4.default.env) {
  if (request.headers.get("origin") !== appOrigin) {
    return jsonResponse(
      request,
      appOrigin,
      { error: "origin_not_allowed" },
      403
    );
  }
  const cookieName = getSessionCookieName(env);
  const token = readSessionToken(request, env);
  if (token) {
    const tokenHash = sha256(token);
    await db.query(
      `
        UPDATE app_sessions
        SET revoked_at = now(), revoked_reason = 'user_logout'
        WHERE token_hash = $1
          AND revoked_at IS NULL
      `,
      [tokenHash]
    );
  }
  return noContentResponse(request, appOrigin, {
    "Set-Cookie": serializeClearedSessionCookie(cookieName)
  });
}

// functions/api/http.ts
var MUTATING_METHODS = /* @__PURE__ */ new Set(["POST", "PUT", "PATCH", "DELETE"]);
var MAX_JSON_BODY_BYTES = 1e6;
var ApiError = class extends Error {
  status;
  code;
  constructor(status, code) {
    super(code);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
};
function errorCode(error) {
  if (!error || typeof error !== "object") return null;
  const code = error.code;
  return typeof code === "string" ? code : null;
}
function mapDatabaseError(error) {
  switch (errorCode(error)) {
    case "23505":
      return { status: 409, code: "conflict" };
    case "23503":
      return { status: 400, code: "invalid_reference" };
    case "23502":
    case "23514":
      return { status: 400, code: "invalid_request" };
    case "22P02":
      return { status: 400, code: "invalid_input" };
    default:
      return null;
  }
}
function apiErrorResponse(request, appOrigin, error, event = "api_request_failed") {
  if (error instanceof ConfigError) {
    logAuthEvent("api_config_error", { code: error.code });
    return jsonResponse(
      request,
      appOrigin,
      { error: "server_configuration_error" },
      500
    );
  }
  if (error instanceof ApiError) {
    return jsonResponse(request, appOrigin, { error: error.code }, error.status);
  }
  if (error instanceof AuthError) {
    return jsonResponse(request, appOrigin, { error: error.code }, error.status);
  }
  const databaseError = mapDatabaseError(error);
  if (databaseError) {
    logAuthEvent(event, { code: errorCode(error) ?? "database" });
    return jsonResponse(
      request,
      appOrigin,
      { error: databaseError.code },
      databaseError.status
    );
  }
  logAuthEvent(event, { code: safeErrorCode(error) });
  return jsonResponse(request, appOrigin, { error: "internal_error" }, 500);
}
async function readJsonBody(request, maxBytes = MAX_JSON_BODY_BYTES) {
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      throw new ApiError(413, "payload_too_large");
    }
  }
  let text;
  try {
    text = await request.text();
  } catch {
    throw new ApiError(400, "invalid_json");
  }
  if (text.length > maxBytes) throw new ApiError(413, "payload_too_large");
  if (!text.trim()) throw new ApiError(400, "invalid_json");
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, "invalid_json");
  }
}
function decodePathSegments(pathname) {
  return pathname.split("/").filter(Boolean).map((segment) => {
    try {
      return decodeURIComponent(segment);
    } catch {
      throw new ApiError(400, "invalid_path");
    }
  });
}

// functions/api/mappers.ts
function normalizeStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => typeof entry === "string" ? entry.trim() : "").filter((entry) => entry.length > 0);
}
function stringOr(value, fallback) {
  return typeof value === "string" ? value : fallback;
}
function nullableString(value) {
  return typeof value === "string" ? value : null;
}
function toIsoString(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : value.toISOString();
  }
  return typeof value === "string" ? value : "";
}
function toDuration(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}
function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function extractRelations(row, key) {
  const legacyKey = key === "artists" ? "podcast_artists" : key === "categories" ? "podcast_categories" : "podcast_platforms";
  const raw = row[key] ?? row[legacyKey];
  const entries = parseJsonArray(raw);
  if (!entries) return [];
  const result = [];
  for (const entry of entries) {
    if (typeof entry === "string") {
      const name2 = entry.trim();
      if (name2) result.push({ uuid: "", name: name2 });
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry;
    const nested = record[key];
    const target = nested && typeof nested === "object" && !Array.isArray(nested) ? nested : record;
    const name = stringOr(target.name, "").trim();
    if (!name) continue;
    const uuid = typeof target.uuid === "string" ? target.uuid : typeof target.id === "string" ? target.id : "";
    result.push({ uuid, name });
  }
  return result;
}
function mapPublicPodcast(row) {
  const artists = extractRelations(row, "artists");
  const categories = extractRelations(row, "categories");
  const platforms = extractRelations(row, "platforms");
  const coverArt = stringOr(row.cover_art, "");
  const audioUrl = stringOr(row.audio_url, "");
  const audioSources = normalizeStringArray(row.audio_sources);
  const coverArtSources = normalizeStringArray(row.cover_art_sources);
  return {
    id: String(row.id ?? ""),
    title: stringOr(row.title, ""),
    cover_art: coverArt,
    audio_url: audioUrl,
    audio_sources: audioSources,
    cover_art_sources: coverArtSources,
    duration: toDuration(row.duration),
    created_at: toIsoString(row.created_at),
    artist: artists.map((entry) => entry.name),
    categories: categories.map((entry) => entry.name),
    platforms: platforms.map((entry) => entry.name),
    language: nullableString(row.language),
    // Camel-case aliases used by src/lib/data.ts / src/lib/types.ts.
    coverArt,
    audioUrl,
    audioSources,
    coverArtSources
  };
}
function mapPublicPlaylist(row, podcasts) {
  const id = String(row.id ?? "");
  const name = stringOr(row.name, "");
  const description = nullableString(row.description);
  const coverArt = nullableString(row.cover_art);
  const createdAt = toIsoString(row.created_at);
  const podcastIds = podcasts.map((podcast) => podcast.id);
  const audioCount = typeof row.audio_count === "number" && Number.isFinite(row.audio_count) ? Math.max(0, Math.floor(row.audio_count)) : typeof row.audioCount === "number" && Number.isFinite(row.audioCount) ? Math.max(0, Math.floor(row.audioCount)) : podcastIds.length;
  return {
    id,
    name,
    description,
    cover_art: coverArt,
    coverArt,
    created_at: createdAt,
    createdAt,
    podcast_ids: podcastIds,
    podcastIds,
    is_predefined: true,
    isPredefined: true,
    audioCount,
    podcasts
  };
}
function mapPublicTaxonomy(row, podcasts) {
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at),
    podcast_count: podcasts.length,
    podcasts
  };
}
function mapAdminPodcast(row) {
  const artists = extractRelations(row, "artists");
  const categories = extractRelations(row, "categories");
  const platforms = extractRelations(row, "platforms");
  return {
    id: String(row.id ?? ""),
    title: stringOr(row.title, ""),
    artist: artists.map((entry) => entry.name),
    artist_uuids: artists.map((entry) => entry.uuid).filter(Boolean),
    categories: categories.map((entry) => entry.name),
    category_uuids: categories.map((entry) => entry.uuid).filter(Boolean),
    platforms: platforms.map((entry) => entry.name),
    platform_ids: platforms.map((entry) => entry.uuid).filter(Boolean),
    language: nullableString(row.language),
    coverArt: stringOr(row.cover_art, ""),
    audioUrl: stringOr(row.audio_url, ""),
    duration: toDuration(row.duration),
    audioSources: normalizeStringArray(row.audio_sources),
    coverArtSources: normalizeStringArray(row.cover_art_sources),
    created_at: toIsoString(row.created_at)
  };
}
function mapAdminPlaylist(row, items) {
  const podcastIds = [...items].sort((left, right) => {
    const leftOrder = Number(left.sort_order ?? 0);
    const rightOrder = Number(right.sort_order ?? 0);
    return (Number.isFinite(leftOrder) ? leftOrder : 0) - (Number.isFinite(rightOrder) ? rightOrder : 0);
  }).map((item) => String(item.podcast_id ?? "")).filter(Boolean);
  return {
    id: String(row.id ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    podcast_ids: podcastIds,
    created_at: toIsoString(row.created_at),
    coverArt: nullableString(row.cover_art)
  };
}
function mapAdminTaxonomy(row) {
  const count = toDuration(row.podcast_count);
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at),
    podcast_count: count ?? 0
  };
}
function mapAdminPlatform(row) {
  return {
    uuid: String(row.uuid ?? ""),
    name: stringOr(row.name, ""),
    description: stringOr(row.description, ""),
    image_url: nullableString(row.image_url),
    created_at: toIsoString(row.created_at)
  };
}

// node_modules/zod/lib/index.mjs
var util;
(function(util2) {
  util2.assertEqual = (val) => val;
  function assertIs(_arg) {
  }
  util2.assertIs = assertIs;
  function assertNever(_x) {
    throw new Error();
  }
  util2.assertNever = assertNever;
  util2.arrayToEnum = (items) => {
    const obj = {};
    for (const item of items) {
      obj[item] = item;
    }
    return obj;
  };
  util2.getValidEnumValues = (obj) => {
    const validKeys = util2.objectKeys(obj).filter((k) => typeof obj[obj[k]] !== "number");
    const filtered = {};
    for (const k of validKeys) {
      filtered[k] = obj[k];
    }
    return util2.objectValues(filtered);
  };
  util2.objectValues = (obj) => {
    return util2.objectKeys(obj).map(function(e) {
      return obj[e];
    });
  };
  util2.objectKeys = typeof Object.keys === "function" ? (obj) => Object.keys(obj) : (object) => {
    const keys = [];
    for (const key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key)) {
        keys.push(key);
      }
    }
    return keys;
  };
  util2.find = (arr, checker) => {
    for (const item of arr) {
      if (checker(item))
        return item;
    }
    return void 0;
  };
  util2.isInteger = typeof Number.isInteger === "function" ? (val) => Number.isInteger(val) : (val) => typeof val === "number" && isFinite(val) && Math.floor(val) === val;
  function joinValues(array, separator = " | ") {
    return array.map((val) => typeof val === "string" ? `'${val}'` : val).join(separator);
  }
  util2.joinValues = joinValues;
  util2.jsonStringifyReplacer = (_, value) => {
    if (typeof value === "bigint") {
      return value.toString();
    }
    return value;
  };
})(util || (util = {}));
var objectUtil;
(function(objectUtil2) {
  objectUtil2.mergeShapes = (first, second) => {
    return {
      ...first,
      ...second
      // second overwrites first
    };
  };
})(objectUtil || (objectUtil = {}));
var ZodParsedType = util.arrayToEnum([
  "string",
  "nan",
  "number",
  "integer",
  "float",
  "boolean",
  "date",
  "bigint",
  "symbol",
  "function",
  "undefined",
  "null",
  "array",
  "object",
  "unknown",
  "promise",
  "void",
  "never",
  "map",
  "set"
]);
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return ZodParsedType.undefined;
    case "string":
      return ZodParsedType.string;
    case "number":
      return isNaN(data) ? ZodParsedType.nan : ZodParsedType.number;
    case "boolean":
      return ZodParsedType.boolean;
    case "function":
      return ZodParsedType.function;
    case "bigint":
      return ZodParsedType.bigint;
    case "symbol":
      return ZodParsedType.symbol;
    case "object":
      if (Array.isArray(data)) {
        return ZodParsedType.array;
      }
      if (data === null) {
        return ZodParsedType.null;
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return ZodParsedType.promise;
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return ZodParsedType.map;
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return ZodParsedType.set;
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return ZodParsedType.date;
      }
      return ZodParsedType.object;
    default:
      return ZodParsedType.unknown;
  }
};
var ZodIssueCode = util.arrayToEnum([
  "invalid_type",
  "invalid_literal",
  "custom",
  "invalid_union",
  "invalid_union_discriminator",
  "invalid_enum_value",
  "unrecognized_keys",
  "invalid_arguments",
  "invalid_return_type",
  "invalid_date",
  "invalid_string",
  "too_small",
  "too_big",
  "invalid_intersection_types",
  "not_multiple_of",
  "not_finite"
]);
var quotelessJson = (obj) => {
  const json = JSON.stringify(obj, null, 2);
  return json.replace(/"([^"]+)":/g, "$1:");
};
var ZodError = class _ZodError extends Error {
  get errors() {
    return this.issues;
  }
  constructor(issues) {
    super();
    this.issues = [];
    this.addIssue = (sub) => {
      this.issues = [...this.issues, sub];
    };
    this.addIssues = (subs = []) => {
      this.issues = [...this.issues, ...subs];
    };
    const actualProto = new.target.prototype;
    if (Object.setPrototypeOf) {
      Object.setPrototypeOf(this, actualProto);
    } else {
      this.__proto__ = actualProto;
    }
    this.name = "ZodError";
    this.issues = issues;
  }
  format(_mapper) {
    const mapper = _mapper || function(issue) {
      return issue.message;
    };
    const fieldErrors = { _errors: [] };
    const processError = (error) => {
      for (const issue of error.issues) {
        if (issue.code === "invalid_union") {
          issue.unionErrors.map(processError);
        } else if (issue.code === "invalid_return_type") {
          processError(issue.returnTypeError);
        } else if (issue.code === "invalid_arguments") {
          processError(issue.argumentsError);
        } else if (issue.path.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < issue.path.length) {
            const el = issue.path[i];
            const terminal = i === issue.path.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    };
    processError(this);
    return fieldErrors;
  }
  static assert(value) {
    if (!(value instanceof _ZodError)) {
      throw new Error(`Not a ZodError: ${value}`);
    }
  }
  toString() {
    return this.message;
  }
  get message() {
    return JSON.stringify(this.issues, util.jsonStringifyReplacer, 2);
  }
  get isEmpty() {
    return this.issues.length === 0;
  }
  flatten(mapper = (issue) => issue.message) {
    const fieldErrors = {};
    const formErrors = [];
    for (const sub of this.issues) {
      if (sub.path.length > 0) {
        fieldErrors[sub.path[0]] = fieldErrors[sub.path[0]] || [];
        fieldErrors[sub.path[0]].push(mapper(sub));
      } else {
        formErrors.push(mapper(sub));
      }
    }
    return { formErrors, fieldErrors };
  }
  get formErrors() {
    return this.flatten();
  }
};
ZodError.create = (issues) => {
  const error = new ZodError(issues);
  return error;
};
var errorMap = (issue, _ctx) => {
  let message;
  switch (issue.code) {
    case ZodIssueCode.invalid_type:
      if (issue.received === ZodParsedType.undefined) {
        message = "Required";
      } else {
        message = `Expected ${issue.expected}, received ${issue.received}`;
      }
      break;
    case ZodIssueCode.invalid_literal:
      message = `Invalid literal value, expected ${JSON.stringify(issue.expected, util.jsonStringifyReplacer)}`;
      break;
    case ZodIssueCode.unrecognized_keys:
      message = `Unrecognized key(s) in object: ${util.joinValues(issue.keys, ", ")}`;
      break;
    case ZodIssueCode.invalid_union:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_union_discriminator:
      message = `Invalid discriminator value. Expected ${util.joinValues(issue.options)}`;
      break;
    case ZodIssueCode.invalid_enum_value:
      message = `Invalid enum value. Expected ${util.joinValues(issue.options)}, received '${issue.received}'`;
      break;
    case ZodIssueCode.invalid_arguments:
      message = `Invalid function arguments`;
      break;
    case ZodIssueCode.invalid_return_type:
      message = `Invalid function return type`;
      break;
    case ZodIssueCode.invalid_date:
      message = `Invalid date`;
      break;
    case ZodIssueCode.invalid_string:
      if (typeof issue.validation === "object") {
        if ("includes" in issue.validation) {
          message = `Invalid input: must include "${issue.validation.includes}"`;
          if (typeof issue.validation.position === "number") {
            message = `${message} at one or more positions greater than or equal to ${issue.validation.position}`;
          }
        } else if ("startsWith" in issue.validation) {
          message = `Invalid input: must start with "${issue.validation.startsWith}"`;
        } else if ("endsWith" in issue.validation) {
          message = `Invalid input: must end with "${issue.validation.endsWith}"`;
        } else {
          util.assertNever(issue.validation);
        }
      } else if (issue.validation !== "regex") {
        message = `Invalid ${issue.validation}`;
      } else {
        message = "Invalid";
      }
      break;
    case ZodIssueCode.too_small:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `more than`} ${issue.minimum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? "exactly" : issue.inclusive ? `at least` : `over`} ${issue.minimum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${issue.minimum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly equal to ` : issue.inclusive ? `greater than or equal to ` : `greater than `}${new Date(Number(issue.minimum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.too_big:
      if (issue.type === "array")
        message = `Array must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `less than`} ${issue.maximum} element(s)`;
      else if (issue.type === "string")
        message = `String must contain ${issue.exact ? `exactly` : issue.inclusive ? `at most` : `under`} ${issue.maximum} character(s)`;
      else if (issue.type === "number")
        message = `Number must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "bigint")
        message = `BigInt must be ${issue.exact ? `exactly` : issue.inclusive ? `less than or equal to` : `less than`} ${issue.maximum}`;
      else if (issue.type === "date")
        message = `Date must be ${issue.exact ? `exactly` : issue.inclusive ? `smaller than or equal to` : `smaller than`} ${new Date(Number(issue.maximum))}`;
      else
        message = "Invalid input";
      break;
    case ZodIssueCode.custom:
      message = `Invalid input`;
      break;
    case ZodIssueCode.invalid_intersection_types:
      message = `Intersection results could not be merged`;
      break;
    case ZodIssueCode.not_multiple_of:
      message = `Number must be a multiple of ${issue.multipleOf}`;
      break;
    case ZodIssueCode.not_finite:
      message = "Number must be finite";
      break;
    default:
      message = _ctx.defaultError;
      util.assertNever(issue);
  }
  return { message };
};
var overrideErrorMap = errorMap;
function setErrorMap(map) {
  overrideErrorMap = map;
}
function getErrorMap() {
  return overrideErrorMap;
}
var makeIssue = (params) => {
  const { data, path, errorMaps, issueData } = params;
  const fullPath = [...path, ...issueData.path || []];
  const fullIssue = {
    ...issueData,
    path: fullPath
  };
  if (issueData.message !== void 0) {
    return {
      ...issueData,
      path: fullPath,
      message: issueData.message
    };
  }
  let errorMessage = "";
  const maps = errorMaps.filter((m) => !!m).slice().reverse();
  for (const map of maps) {
    errorMessage = map(fullIssue, { data, defaultError: errorMessage }).message;
  }
  return {
    ...issueData,
    path: fullPath,
    message: errorMessage
  };
};
var EMPTY_PATH = [];
function addIssueToContext(ctx, issueData) {
  const overrideMap = getErrorMap();
  const issue = makeIssue({
    issueData,
    data: ctx.data,
    path: ctx.path,
    errorMaps: [
      ctx.common.contextualErrorMap,
      // contextual error map is first priority
      ctx.schemaErrorMap,
      // then schema-bound map if available
      overrideMap,
      // then global override map
      overrideMap === errorMap ? void 0 : errorMap
      // then global default map
    ].filter((x) => !!x)
  });
  ctx.common.issues.push(issue);
}
var ParseStatus = class _ParseStatus {
  constructor() {
    this.value = "valid";
  }
  dirty() {
    if (this.value === "valid")
      this.value = "dirty";
  }
  abort() {
    if (this.value !== "aborted")
      this.value = "aborted";
  }
  static mergeArray(status, results) {
    const arrayValue = [];
    for (const s of results) {
      if (s.status === "aborted")
        return INVALID;
      if (s.status === "dirty")
        status.dirty();
      arrayValue.push(s.value);
    }
    return { status: status.value, value: arrayValue };
  }
  static async mergeObjectAsync(status, pairs) {
    const syncPairs = [];
    for (const pair of pairs) {
      const key = await pair.key;
      const value = await pair.value;
      syncPairs.push({
        key,
        value
      });
    }
    return _ParseStatus.mergeObjectSync(status, syncPairs);
  }
  static mergeObjectSync(status, pairs) {
    const finalObject = {};
    for (const pair of pairs) {
      const { key, value } = pair;
      if (key.status === "aborted")
        return INVALID;
      if (value.status === "aborted")
        return INVALID;
      if (key.status === "dirty")
        status.dirty();
      if (value.status === "dirty")
        status.dirty();
      if (key.value !== "__proto__" && (typeof value.value !== "undefined" || pair.alwaysSet)) {
        finalObject[key.value] = value.value;
      }
    }
    return { status: status.value, value: finalObject };
  }
};
var INVALID = Object.freeze({
  status: "aborted"
});
var DIRTY = (value) => ({ status: "dirty", value });
var OK = (value) => ({ status: "valid", value });
var isAborted = (x) => x.status === "aborted";
var isDirty = (x) => x.status === "dirty";
var isValid = (x) => x.status === "valid";
var isAsync = (x) => typeof Promise !== "undefined" && x instanceof Promise;
function __classPrivateFieldGet(receiver, state, kind, f) {
  if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a getter");
  if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot read private member from an object whose class did not declare it");
  return kind === "m" ? f : kind === "a" ? f.call(receiver) : f ? f.value : state.get(receiver);
}
function __classPrivateFieldSet(receiver, state, value, kind, f) {
  if (kind === "m") throw new TypeError("Private method is not writable");
  if (kind === "a" && !f) throw new TypeError("Private accessor was defined without a setter");
  if (typeof state === "function" ? receiver !== state || !f : !state.has(receiver)) throw new TypeError("Cannot write private member to an object whose class did not declare it");
  return kind === "a" ? f.call(receiver, value) : f ? f.value = value : state.set(receiver, value), value;
}
var errorUtil;
(function(errorUtil2) {
  errorUtil2.errToObj = (message) => typeof message === "string" ? { message } : message || {};
  errorUtil2.toString = (message) => typeof message === "string" ? message : message === null || message === void 0 ? void 0 : message.message;
})(errorUtil || (errorUtil = {}));
var _ZodEnum_cache;
var _ZodNativeEnum_cache;
var ParseInputLazyPath = class {
  constructor(parent, value, path, key) {
    this._cachedPath = [];
    this.parent = parent;
    this.data = value;
    this._path = path;
    this._key = key;
  }
  get path() {
    if (!this._cachedPath.length) {
      if (this._key instanceof Array) {
        this._cachedPath.push(...this._path, ...this._key);
      } else {
        this._cachedPath.push(...this._path, this._key);
      }
    }
    return this._cachedPath;
  }
};
var handleResult = (ctx, result) => {
  if (isValid(result)) {
    return { success: true, data: result.value };
  } else {
    if (!ctx.common.issues.length) {
      throw new Error("Validation failed but no issues detected.");
    }
    return {
      success: false,
      get error() {
        if (this._error)
          return this._error;
        const error = new ZodError(ctx.common.issues);
        this._error = error;
        return this._error;
      }
    };
  }
};
function processCreateParams(params) {
  if (!params)
    return {};
  const { errorMap: errorMap2, invalid_type_error, required_error, description } = params;
  if (errorMap2 && (invalid_type_error || required_error)) {
    throw new Error(`Can't use "invalid_type_error" or "required_error" in conjunction with custom error map.`);
  }
  if (errorMap2)
    return { errorMap: errorMap2, description };
  const customMap = (iss, ctx) => {
    var _a, _b;
    const { message } = params;
    if (iss.code === "invalid_enum_value") {
      return { message: message !== null && message !== void 0 ? message : ctx.defaultError };
    }
    if (typeof ctx.data === "undefined") {
      return { message: (_a = message !== null && message !== void 0 ? message : required_error) !== null && _a !== void 0 ? _a : ctx.defaultError };
    }
    if (iss.code !== "invalid_type")
      return { message: ctx.defaultError };
    return { message: (_b = message !== null && message !== void 0 ? message : invalid_type_error) !== null && _b !== void 0 ? _b : ctx.defaultError };
  };
  return { errorMap: customMap, description };
}
var ZodType = class {
  get description() {
    return this._def.description;
  }
  _getType(input) {
    return getParsedType(input.data);
  }
  _getOrReturnCtx(input, ctx) {
    return ctx || {
      common: input.parent.common,
      data: input.data,
      parsedType: getParsedType(input.data),
      schemaErrorMap: this._def.errorMap,
      path: input.path,
      parent: input.parent
    };
  }
  _processInputParams(input) {
    return {
      status: new ParseStatus(),
      ctx: {
        common: input.parent.common,
        data: input.data,
        parsedType: getParsedType(input.data),
        schemaErrorMap: this._def.errorMap,
        path: input.path,
        parent: input.parent
      }
    };
  }
  _parseSync(input) {
    const result = this._parse(input);
    if (isAsync(result)) {
      throw new Error("Synchronous parse encountered promise.");
    }
    return result;
  }
  _parseAsync(input) {
    const result = this._parse(input);
    return Promise.resolve(result);
  }
  parse(data, params) {
    const result = this.safeParse(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  safeParse(data, params) {
    var _a;
    const ctx = {
      common: {
        issues: [],
        async: (_a = params === null || params === void 0 ? void 0 : params.async) !== null && _a !== void 0 ? _a : false,
        contextualErrorMap: params === null || params === void 0 ? void 0 : params.errorMap
      },
      path: (params === null || params === void 0 ? void 0 : params.path) || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const result = this._parseSync({ data, path: ctx.path, parent: ctx });
    return handleResult(ctx, result);
  }
  "~validate"(data) {
    var _a, _b;
    const ctx = {
      common: {
        issues: [],
        async: !!this["~standard"].async
      },
      path: [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    if (!this["~standard"].async) {
      try {
        const result = this._parseSync({ data, path: [], parent: ctx });
        return isValid(result) ? {
          value: result.value
        } : {
          issues: ctx.common.issues
        };
      } catch (err) {
        if ((_b = (_a = err === null || err === void 0 ? void 0 : err.message) === null || _a === void 0 ? void 0 : _a.toLowerCase()) === null || _b === void 0 ? void 0 : _b.includes("encountered")) {
          this["~standard"].async = true;
        }
        ctx.common = {
          issues: [],
          async: true
        };
      }
    }
    return this._parseAsync({ data, path: [], parent: ctx }).then((result) => isValid(result) ? {
      value: result.value
    } : {
      issues: ctx.common.issues
    });
  }
  async parseAsync(data, params) {
    const result = await this.safeParseAsync(data, params);
    if (result.success)
      return result.data;
    throw result.error;
  }
  async safeParseAsync(data, params) {
    const ctx = {
      common: {
        issues: [],
        contextualErrorMap: params === null || params === void 0 ? void 0 : params.errorMap,
        async: true
      },
      path: (params === null || params === void 0 ? void 0 : params.path) || [],
      schemaErrorMap: this._def.errorMap,
      parent: null,
      data,
      parsedType: getParsedType(data)
    };
    const maybeAsyncResult = this._parse({ data, path: ctx.path, parent: ctx });
    const result = await (isAsync(maybeAsyncResult) ? maybeAsyncResult : Promise.resolve(maybeAsyncResult));
    return handleResult(ctx, result);
  }
  refine(check, message) {
    const getIssueProperties = (val) => {
      if (typeof message === "string" || typeof message === "undefined") {
        return { message };
      } else if (typeof message === "function") {
        return message(val);
      } else {
        return message;
      }
    };
    return this._refinement((val, ctx) => {
      const result = check(val);
      const setError = () => ctx.addIssue({
        code: ZodIssueCode.custom,
        ...getIssueProperties(val)
      });
      if (typeof Promise !== "undefined" && result instanceof Promise) {
        return result.then((data) => {
          if (!data) {
            setError();
            return false;
          } else {
            return true;
          }
        });
      }
      if (!result) {
        setError();
        return false;
      } else {
        return true;
      }
    });
  }
  refinement(check, refinementData) {
    return this._refinement((val, ctx) => {
      if (!check(val)) {
        ctx.addIssue(typeof refinementData === "function" ? refinementData(val, ctx) : refinementData);
        return false;
      } else {
        return true;
      }
    });
  }
  _refinement(refinement) {
    return new ZodEffects({
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "refinement", refinement }
    });
  }
  superRefine(refinement) {
    return this._refinement(refinement);
  }
  constructor(def) {
    this.spa = this.safeParseAsync;
    this._def = def;
    this.parse = this.parse.bind(this);
    this.safeParse = this.safeParse.bind(this);
    this.parseAsync = this.parseAsync.bind(this);
    this.safeParseAsync = this.safeParseAsync.bind(this);
    this.spa = this.spa.bind(this);
    this.refine = this.refine.bind(this);
    this.refinement = this.refinement.bind(this);
    this.superRefine = this.superRefine.bind(this);
    this.optional = this.optional.bind(this);
    this.nullable = this.nullable.bind(this);
    this.nullish = this.nullish.bind(this);
    this.array = this.array.bind(this);
    this.promise = this.promise.bind(this);
    this.or = this.or.bind(this);
    this.and = this.and.bind(this);
    this.transform = this.transform.bind(this);
    this.brand = this.brand.bind(this);
    this.default = this.default.bind(this);
    this.catch = this.catch.bind(this);
    this.describe = this.describe.bind(this);
    this.pipe = this.pipe.bind(this);
    this.readonly = this.readonly.bind(this);
    this.isNullable = this.isNullable.bind(this);
    this.isOptional = this.isOptional.bind(this);
    this["~standard"] = {
      version: 1,
      vendor: "zod",
      validate: (data) => this["~validate"](data)
    };
  }
  optional() {
    return ZodOptional.create(this, this._def);
  }
  nullable() {
    return ZodNullable.create(this, this._def);
  }
  nullish() {
    return this.nullable().optional();
  }
  array() {
    return ZodArray.create(this);
  }
  promise() {
    return ZodPromise.create(this, this._def);
  }
  or(option) {
    return ZodUnion.create([this, option], this._def);
  }
  and(incoming) {
    return ZodIntersection.create(this, incoming, this._def);
  }
  transform(transform) {
    return new ZodEffects({
      ...processCreateParams(this._def),
      schema: this,
      typeName: ZodFirstPartyTypeKind.ZodEffects,
      effect: { type: "transform", transform }
    });
  }
  default(def) {
    const defaultValueFunc = typeof def === "function" ? def : () => def;
    return new ZodDefault({
      ...processCreateParams(this._def),
      innerType: this,
      defaultValue: defaultValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodDefault
    });
  }
  brand() {
    return new ZodBranded({
      typeName: ZodFirstPartyTypeKind.ZodBranded,
      type: this,
      ...processCreateParams(this._def)
    });
  }
  catch(def) {
    const catchValueFunc = typeof def === "function" ? def : () => def;
    return new ZodCatch({
      ...processCreateParams(this._def),
      innerType: this,
      catchValue: catchValueFunc,
      typeName: ZodFirstPartyTypeKind.ZodCatch
    });
  }
  describe(description) {
    const This = this.constructor;
    return new This({
      ...this._def,
      description
    });
  }
  pipe(target) {
    return ZodPipeline.create(this, target);
  }
  readonly() {
    return ZodReadonly.create(this);
  }
  isOptional() {
    return this.safeParse(void 0).success;
  }
  isNullable() {
    return this.safeParse(null).success;
  }
};
var cuidRegex = /^c[^\s-]{8,}$/i;
var cuid2Regex = /^[0-9a-z]+$/;
var ulidRegex = /^[0-9A-HJKMNP-TV-Z]{26}$/i;
var uuidRegex = /^[0-9a-fA-F]{8}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{4}\b-[0-9a-fA-F]{12}$/i;
var nanoidRegex = /^[a-z0-9_-]{21}$/i;
var jwtRegex = /^[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]*$/;
var durationRegex = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var emailRegex = /^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$/i;
var _emojiRegex = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
var emojiRegex;
var ipv4Regex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv4CidrRegex = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/(3[0-2]|[12]?[0-9])$/;
var ipv6Regex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))$/;
var ipv6CidrRegex = /^(([0-9a-fA-F]{1,4}:){7,7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:)|fe80:(:[0-9a-fA-F]{0,4}){0,4}%[0-9a-zA-Z]{1,}|::(ffff(:0{1,4}){0,1}:){0,1}((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])|([0-9a-fA-F]{1,4}:){1,4}:((25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9])\.){3,3}(25[0-5]|(2[0-4]|1{0,1}[0-9]){0,1}[0-9]))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64Regex = /^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$/;
var base64urlRegex = /^([0-9a-zA-Z-_]{4})*(([0-9a-zA-Z-_]{2}(==)?)|([0-9a-zA-Z-_]{3}(=)?))?$/;
var dateRegexSource = `((\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-((0[13578]|1[02])-(0[1-9]|[12]\\d|3[01])|(0[469]|11)-(0[1-9]|[12]\\d|30)|(02)-(0[1-9]|1\\d|2[0-8])))`;
var dateRegex = new RegExp(`^${dateRegexSource}$`);
function timeRegexSource(args) {
  let regex = `([01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d`;
  if (args.precision) {
    regex = `${regex}\\.\\d{${args.precision}}`;
  } else if (args.precision == null) {
    regex = `${regex}(\\.\\d+)?`;
  }
  return regex;
}
function timeRegex(args) {
  return new RegExp(`^${timeRegexSource(args)}$`);
}
function datetimeRegex(args) {
  let regex = `${dateRegexSource}T${timeRegexSource(args)}`;
  const opts = [];
  opts.push(args.local ? `Z?` : `Z`);
  if (args.offset)
    opts.push(`([+-]\\d{2}:?\\d{2})`);
  regex = `${regex}(${opts.join("|")})`;
  return new RegExp(`^${regex}$`);
}
function isValidIP(ip, version) {
  if ((version === "v4" || !version) && ipv4Regex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6Regex.test(ip)) {
    return true;
  }
  return false;
}
function isValidJWT(jwt, alg) {
  if (!jwtRegex.test(jwt))
    return false;
  try {
    const [header] = jwt.split(".");
    const base64 = header.replace(/-/g, "+").replace(/_/g, "/").padEnd(header.length + (4 - header.length % 4) % 4, "=");
    const decoded = JSON.parse(atob(base64));
    if (typeof decoded !== "object" || decoded === null)
      return false;
    if (!decoded.typ || !decoded.alg)
      return false;
    if (alg && decoded.alg !== alg)
      return false;
    return true;
  } catch (_a) {
    return false;
  }
}
function isValidCidr(ip, version) {
  if ((version === "v4" || !version) && ipv4CidrRegex.test(ip)) {
    return true;
  }
  if ((version === "v6" || !version) && ipv6CidrRegex.test(ip)) {
    return true;
  }
  return false;
}
var ZodString = class _ZodString extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = String(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.string) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.string,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.length < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.length > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "string",
            inclusive: true,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "length") {
        const tooBig = input.data.length > check.value;
        const tooSmall = input.data.length < check.value;
        if (tooBig || tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          if (tooBig) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_big,
              maximum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          } else if (tooSmall) {
            addIssueToContext(ctx, {
              code: ZodIssueCode.too_small,
              minimum: check.value,
              type: "string",
              inclusive: true,
              exact: true,
              message: check.message
            });
          }
          status.dirty();
        }
      } else if (check.kind === "email") {
        if (!emailRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "email",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "emoji") {
        if (!emojiRegex) {
          emojiRegex = new RegExp(_emojiRegex, "u");
        }
        if (!emojiRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "emoji",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "uuid") {
        if (!uuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "uuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "nanoid") {
        if (!nanoidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "nanoid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid") {
        if (!cuidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cuid2") {
        if (!cuid2Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cuid2",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ulid") {
        if (!ulidRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ulid",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "url") {
        try {
          new URL(input.data);
        } catch (_a) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "regex") {
        check.regex.lastIndex = 0;
        const testResult = check.regex.test(input.data);
        if (!testResult) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "regex",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "trim") {
        input.data = input.data.trim();
      } else if (check.kind === "includes") {
        if (!input.data.includes(check.value, check.position)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { includes: check.value, position: check.position },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "toLowerCase") {
        input.data = input.data.toLowerCase();
      } else if (check.kind === "toUpperCase") {
        input.data = input.data.toUpperCase();
      } else if (check.kind === "startsWith") {
        if (!input.data.startsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { startsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "endsWith") {
        if (!input.data.endsWith(check.value)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: { endsWith: check.value },
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "datetime") {
        const regex = datetimeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "datetime",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "date") {
        const regex = dateRegex;
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "date",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "time") {
        const regex = timeRegex(check);
        if (!regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_string,
            validation: "time",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "duration") {
        if (!durationRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "duration",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "ip") {
        if (!isValidIP(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "ip",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "jwt") {
        if (!isValidJWT(input.data, check.alg)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "jwt",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "cidr") {
        if (!isValidCidr(input.data, check.version)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "cidr",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64") {
        if (!base64Regex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "base64url") {
        if (!base64urlRegex.test(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            validation: "base64url",
            code: ZodIssueCode.invalid_string,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _regex(regex, validation, message) {
    return this.refinement((data) => regex.test(data), {
      validation,
      code: ZodIssueCode.invalid_string,
      ...errorUtil.errToObj(message)
    });
  }
  _addCheck(check) {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  email(message) {
    return this._addCheck({ kind: "email", ...errorUtil.errToObj(message) });
  }
  url(message) {
    return this._addCheck({ kind: "url", ...errorUtil.errToObj(message) });
  }
  emoji(message) {
    return this._addCheck({ kind: "emoji", ...errorUtil.errToObj(message) });
  }
  uuid(message) {
    return this._addCheck({ kind: "uuid", ...errorUtil.errToObj(message) });
  }
  nanoid(message) {
    return this._addCheck({ kind: "nanoid", ...errorUtil.errToObj(message) });
  }
  cuid(message) {
    return this._addCheck({ kind: "cuid", ...errorUtil.errToObj(message) });
  }
  cuid2(message) {
    return this._addCheck({ kind: "cuid2", ...errorUtil.errToObj(message) });
  }
  ulid(message) {
    return this._addCheck({ kind: "ulid", ...errorUtil.errToObj(message) });
  }
  base64(message) {
    return this._addCheck({ kind: "base64", ...errorUtil.errToObj(message) });
  }
  base64url(message) {
    return this._addCheck({
      kind: "base64url",
      ...errorUtil.errToObj(message)
    });
  }
  jwt(options) {
    return this._addCheck({ kind: "jwt", ...errorUtil.errToObj(options) });
  }
  ip(options) {
    return this._addCheck({ kind: "ip", ...errorUtil.errToObj(options) });
  }
  cidr(options) {
    return this._addCheck({ kind: "cidr", ...errorUtil.errToObj(options) });
  }
  datetime(options) {
    var _a, _b;
    if (typeof options === "string") {
      return this._addCheck({
        kind: "datetime",
        precision: null,
        offset: false,
        local: false,
        message: options
      });
    }
    return this._addCheck({
      kind: "datetime",
      precision: typeof (options === null || options === void 0 ? void 0 : options.precision) === "undefined" ? null : options === null || options === void 0 ? void 0 : options.precision,
      offset: (_a = options === null || options === void 0 ? void 0 : options.offset) !== null && _a !== void 0 ? _a : false,
      local: (_b = options === null || options === void 0 ? void 0 : options.local) !== null && _b !== void 0 ? _b : false,
      ...errorUtil.errToObj(options === null || options === void 0 ? void 0 : options.message)
    });
  }
  date(message) {
    return this._addCheck({ kind: "date", message });
  }
  time(options) {
    if (typeof options === "string") {
      return this._addCheck({
        kind: "time",
        precision: null,
        message: options
      });
    }
    return this._addCheck({
      kind: "time",
      precision: typeof (options === null || options === void 0 ? void 0 : options.precision) === "undefined" ? null : options === null || options === void 0 ? void 0 : options.precision,
      ...errorUtil.errToObj(options === null || options === void 0 ? void 0 : options.message)
    });
  }
  duration(message) {
    return this._addCheck({ kind: "duration", ...errorUtil.errToObj(message) });
  }
  regex(regex, message) {
    return this._addCheck({
      kind: "regex",
      regex,
      ...errorUtil.errToObj(message)
    });
  }
  includes(value, options) {
    return this._addCheck({
      kind: "includes",
      value,
      position: options === null || options === void 0 ? void 0 : options.position,
      ...errorUtil.errToObj(options === null || options === void 0 ? void 0 : options.message)
    });
  }
  startsWith(value, message) {
    return this._addCheck({
      kind: "startsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  endsWith(value, message) {
    return this._addCheck({
      kind: "endsWith",
      value,
      ...errorUtil.errToObj(message)
    });
  }
  min(minLength, message) {
    return this._addCheck({
      kind: "min",
      value: minLength,
      ...errorUtil.errToObj(message)
    });
  }
  max(maxLength, message) {
    return this._addCheck({
      kind: "max",
      value: maxLength,
      ...errorUtil.errToObj(message)
    });
  }
  length(len, message) {
    return this._addCheck({
      kind: "length",
      value: len,
      ...errorUtil.errToObj(message)
    });
  }
  /**
   * Equivalent to `.min(1)`
   */
  nonempty(message) {
    return this.min(1, errorUtil.errToObj(message));
  }
  trim() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "trim" }]
    });
  }
  toLowerCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toLowerCase" }]
    });
  }
  toUpperCase() {
    return new _ZodString({
      ...this._def,
      checks: [...this._def.checks, { kind: "toUpperCase" }]
    });
  }
  get isDatetime() {
    return !!this._def.checks.find((ch) => ch.kind === "datetime");
  }
  get isDate() {
    return !!this._def.checks.find((ch) => ch.kind === "date");
  }
  get isTime() {
    return !!this._def.checks.find((ch) => ch.kind === "time");
  }
  get isDuration() {
    return !!this._def.checks.find((ch) => ch.kind === "duration");
  }
  get isEmail() {
    return !!this._def.checks.find((ch) => ch.kind === "email");
  }
  get isURL() {
    return !!this._def.checks.find((ch) => ch.kind === "url");
  }
  get isEmoji() {
    return !!this._def.checks.find((ch) => ch.kind === "emoji");
  }
  get isUUID() {
    return !!this._def.checks.find((ch) => ch.kind === "uuid");
  }
  get isNANOID() {
    return !!this._def.checks.find((ch) => ch.kind === "nanoid");
  }
  get isCUID() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid");
  }
  get isCUID2() {
    return !!this._def.checks.find((ch) => ch.kind === "cuid2");
  }
  get isULID() {
    return !!this._def.checks.find((ch) => ch.kind === "ulid");
  }
  get isIP() {
    return !!this._def.checks.find((ch) => ch.kind === "ip");
  }
  get isCIDR() {
    return !!this._def.checks.find((ch) => ch.kind === "cidr");
  }
  get isBase64() {
    return !!this._def.checks.find((ch) => ch.kind === "base64");
  }
  get isBase64url() {
    return !!this._def.checks.find((ch) => ch.kind === "base64url");
  }
  get minLength() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxLength() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodString.create = (params) => {
  var _a;
  return new ZodString({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodString,
    coerce: (_a = params === null || params === void 0 ? void 0 : params.coerce) !== null && _a !== void 0 ? _a : false,
    ...processCreateParams(params)
  });
};
function floatSafeRemainder(val, step) {
  const valDecCount = (val.toString().split(".")[1] || "").length;
  const stepDecCount = (step.toString().split(".")[1] || "").length;
  const decCount = valDecCount > stepDecCount ? valDecCount : stepDecCount;
  const valInt = parseInt(val.toFixed(decCount).replace(".", ""));
  const stepInt = parseInt(step.toFixed(decCount).replace(".", ""));
  return valInt % stepInt / Math.pow(10, decCount);
}
var ZodNumber = class _ZodNumber extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
    this.step = this.multipleOf;
  }
  _parse(input) {
    if (this._def.coerce) {
      input.data = Number(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.number) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.number,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "int") {
        if (!util.isInteger(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.invalid_type,
            expected: "integer",
            received: "float",
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            minimum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            maximum: check.value,
            type: "number",
            inclusive: check.inclusive,
            exact: false,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (floatSafeRemainder(input.data, check.value) !== 0) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "finite") {
        if (!Number.isFinite(input.data)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_finite,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodNumber({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodNumber({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  int(message) {
    return this._addCheck({
      kind: "int",
      message: errorUtil.toString(message)
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: 0,
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  finite(message) {
    return this._addCheck({
      kind: "finite",
      message: errorUtil.toString(message)
    });
  }
  safe(message) {
    return this._addCheck({
      kind: "min",
      inclusive: true,
      value: Number.MIN_SAFE_INTEGER,
      message: errorUtil.toString(message)
    })._addCheck({
      kind: "max",
      inclusive: true,
      value: Number.MAX_SAFE_INTEGER,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
  get isInt() {
    return !!this._def.checks.find((ch) => ch.kind === "int" || ch.kind === "multipleOf" && util.isInteger(ch.value));
  }
  get isFinite() {
    let max = null, min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "finite" || ch.kind === "int" || ch.kind === "multipleOf") {
        return true;
      } else if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      } else if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return Number.isFinite(min) && Number.isFinite(max);
  }
};
ZodNumber.create = (params) => {
  return new ZodNumber({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodNumber,
    coerce: (params === null || params === void 0 ? void 0 : params.coerce) || false,
    ...processCreateParams(params)
  });
};
var ZodBigInt = class _ZodBigInt extends ZodType {
  constructor() {
    super(...arguments);
    this.min = this.gte;
    this.max = this.lte;
  }
  _parse(input) {
    if (this._def.coerce) {
      try {
        input.data = BigInt(input.data);
      } catch (_a) {
        return this._getInvalidInput(input);
      }
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.bigint) {
      return this._getInvalidInput(input);
    }
    let ctx = void 0;
    const status = new ParseStatus();
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        const tooSmall = check.inclusive ? input.data < check.value : input.data <= check.value;
        if (tooSmall) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            type: "bigint",
            minimum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        const tooBig = check.inclusive ? input.data > check.value : input.data >= check.value;
        if (tooBig) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            type: "bigint",
            maximum: check.value,
            inclusive: check.inclusive,
            message: check.message
          });
          status.dirty();
        }
      } else if (check.kind === "multipleOf") {
        if (input.data % check.value !== BigInt(0)) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.not_multiple_of,
            multipleOf: check.value,
            message: check.message
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return { status: status.value, value: input.data };
  }
  _getInvalidInput(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.bigint,
      received: ctx.parsedType
    });
    return INVALID;
  }
  gte(value, message) {
    return this.setLimit("min", value, true, errorUtil.toString(message));
  }
  gt(value, message) {
    return this.setLimit("min", value, false, errorUtil.toString(message));
  }
  lte(value, message) {
    return this.setLimit("max", value, true, errorUtil.toString(message));
  }
  lt(value, message) {
    return this.setLimit("max", value, false, errorUtil.toString(message));
  }
  setLimit(kind, value, inclusive, message) {
    return new _ZodBigInt({
      ...this._def,
      checks: [
        ...this._def.checks,
        {
          kind,
          value,
          inclusive,
          message: errorUtil.toString(message)
        }
      ]
    });
  }
  _addCheck(check) {
    return new _ZodBigInt({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  positive(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  negative(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: false,
      message: errorUtil.toString(message)
    });
  }
  nonpositive(message) {
    return this._addCheck({
      kind: "max",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  nonnegative(message) {
    return this._addCheck({
      kind: "min",
      value: BigInt(0),
      inclusive: true,
      message: errorUtil.toString(message)
    });
  }
  multipleOf(value, message) {
    return this._addCheck({
      kind: "multipleOf",
      value,
      message: errorUtil.toString(message)
    });
  }
  get minValue() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min;
  }
  get maxValue() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max;
  }
};
ZodBigInt.create = (params) => {
  var _a;
  return new ZodBigInt({
    checks: [],
    typeName: ZodFirstPartyTypeKind.ZodBigInt,
    coerce: (_a = params === null || params === void 0 ? void 0 : params.coerce) !== null && _a !== void 0 ? _a : false,
    ...processCreateParams(params)
  });
};
var ZodBoolean = class extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = Boolean(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.boolean) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.boolean,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodBoolean.create = (params) => {
  return new ZodBoolean({
    typeName: ZodFirstPartyTypeKind.ZodBoolean,
    coerce: (params === null || params === void 0 ? void 0 : params.coerce) || false,
    ...processCreateParams(params)
  });
};
var ZodDate = class _ZodDate extends ZodType {
  _parse(input) {
    if (this._def.coerce) {
      input.data = new Date(input.data);
    }
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.date) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.date,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    if (isNaN(input.data.getTime())) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_date
      });
      return INVALID;
    }
    const status = new ParseStatus();
    let ctx = void 0;
    for (const check of this._def.checks) {
      if (check.kind === "min") {
        if (input.data.getTime() < check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_small,
            message: check.message,
            inclusive: true,
            exact: false,
            minimum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else if (check.kind === "max") {
        if (input.data.getTime() > check.value) {
          ctx = this._getOrReturnCtx(input, ctx);
          addIssueToContext(ctx, {
            code: ZodIssueCode.too_big,
            message: check.message,
            inclusive: true,
            exact: false,
            maximum: check.value,
            type: "date"
          });
          status.dirty();
        }
      } else {
        util.assertNever(check);
      }
    }
    return {
      status: status.value,
      value: new Date(input.data.getTime())
    };
  }
  _addCheck(check) {
    return new _ZodDate({
      ...this._def,
      checks: [...this._def.checks, check]
    });
  }
  min(minDate, message) {
    return this._addCheck({
      kind: "min",
      value: minDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  max(maxDate, message) {
    return this._addCheck({
      kind: "max",
      value: maxDate.getTime(),
      message: errorUtil.toString(message)
    });
  }
  get minDate() {
    let min = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "min") {
        if (min === null || ch.value > min)
          min = ch.value;
      }
    }
    return min != null ? new Date(min) : null;
  }
  get maxDate() {
    let max = null;
    for (const ch of this._def.checks) {
      if (ch.kind === "max") {
        if (max === null || ch.value < max)
          max = ch.value;
      }
    }
    return max != null ? new Date(max) : null;
  }
};
ZodDate.create = (params) => {
  return new ZodDate({
    checks: [],
    coerce: (params === null || params === void 0 ? void 0 : params.coerce) || false,
    typeName: ZodFirstPartyTypeKind.ZodDate,
    ...processCreateParams(params)
  });
};
var ZodSymbol = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.symbol) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.symbol,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodSymbol.create = (params) => {
  return new ZodSymbol({
    typeName: ZodFirstPartyTypeKind.ZodSymbol,
    ...processCreateParams(params)
  });
};
var ZodUndefined = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.undefined,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodUndefined.create = (params) => {
  return new ZodUndefined({
    typeName: ZodFirstPartyTypeKind.ZodUndefined,
    ...processCreateParams(params)
  });
};
var ZodNull = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.null) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.null,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodNull.create = (params) => {
  return new ZodNull({
    typeName: ZodFirstPartyTypeKind.ZodNull,
    ...processCreateParams(params)
  });
};
var ZodAny = class extends ZodType {
  constructor() {
    super(...arguments);
    this._any = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodAny.create = (params) => {
  return new ZodAny({
    typeName: ZodFirstPartyTypeKind.ZodAny,
    ...processCreateParams(params)
  });
};
var ZodUnknown = class extends ZodType {
  constructor() {
    super(...arguments);
    this._unknown = true;
  }
  _parse(input) {
    return OK(input.data);
  }
};
ZodUnknown.create = (params) => {
  return new ZodUnknown({
    typeName: ZodFirstPartyTypeKind.ZodUnknown,
    ...processCreateParams(params)
  });
};
var ZodNever = class extends ZodType {
  _parse(input) {
    const ctx = this._getOrReturnCtx(input);
    addIssueToContext(ctx, {
      code: ZodIssueCode.invalid_type,
      expected: ZodParsedType.never,
      received: ctx.parsedType
    });
    return INVALID;
  }
};
ZodNever.create = (params) => {
  return new ZodNever({
    typeName: ZodFirstPartyTypeKind.ZodNever,
    ...processCreateParams(params)
  });
};
var ZodVoid = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.undefined) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.void,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return OK(input.data);
  }
};
ZodVoid.create = (params) => {
  return new ZodVoid({
    typeName: ZodFirstPartyTypeKind.ZodVoid,
    ...processCreateParams(params)
  });
};
var ZodArray = class _ZodArray extends ZodType {
  _parse(input) {
    const { ctx, status } = this._processInputParams(input);
    const def = this._def;
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (def.exactLength !== null) {
      const tooBig = ctx.data.length > def.exactLength.value;
      const tooSmall = ctx.data.length < def.exactLength.value;
      if (tooBig || tooSmall) {
        addIssueToContext(ctx, {
          code: tooBig ? ZodIssueCode.too_big : ZodIssueCode.too_small,
          minimum: tooSmall ? def.exactLength.value : void 0,
          maximum: tooBig ? def.exactLength.value : void 0,
          type: "array",
          inclusive: true,
          exact: true,
          message: def.exactLength.message
        });
        status.dirty();
      }
    }
    if (def.minLength !== null) {
      if (ctx.data.length < def.minLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.minLength.message
        });
        status.dirty();
      }
    }
    if (def.maxLength !== null) {
      if (ctx.data.length > def.maxLength.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxLength.value,
          type: "array",
          inclusive: true,
          exact: false,
          message: def.maxLength.message
        });
        status.dirty();
      }
    }
    if (ctx.common.async) {
      return Promise.all([...ctx.data].map((item, i) => {
        return def.type._parseAsync(new ParseInputLazyPath(ctx, item, ctx.path, i));
      })).then((result2) => {
        return ParseStatus.mergeArray(status, result2);
      });
    }
    const result = [...ctx.data].map((item, i) => {
      return def.type._parseSync(new ParseInputLazyPath(ctx, item, ctx.path, i));
    });
    return ParseStatus.mergeArray(status, result);
  }
  get element() {
    return this._def.type;
  }
  min(minLength, message) {
    return new _ZodArray({
      ...this._def,
      minLength: { value: minLength, message: errorUtil.toString(message) }
    });
  }
  max(maxLength, message) {
    return new _ZodArray({
      ...this._def,
      maxLength: { value: maxLength, message: errorUtil.toString(message) }
    });
  }
  length(len, message) {
    return new _ZodArray({
      ...this._def,
      exactLength: { value: len, message: errorUtil.toString(message) }
    });
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodArray.create = (schema, params) => {
  return new ZodArray({
    type: schema,
    minLength: null,
    maxLength: null,
    exactLength: null,
    typeName: ZodFirstPartyTypeKind.ZodArray,
    ...processCreateParams(params)
  });
};
function deepPartialify(schema) {
  if (schema instanceof ZodObject) {
    const newShape = {};
    for (const key in schema.shape) {
      const fieldSchema = schema.shape[key];
      newShape[key] = ZodOptional.create(deepPartialify(fieldSchema));
    }
    return new ZodObject({
      ...schema._def,
      shape: () => newShape
    });
  } else if (schema instanceof ZodArray) {
    return new ZodArray({
      ...schema._def,
      type: deepPartialify(schema.element)
    });
  } else if (schema instanceof ZodOptional) {
    return ZodOptional.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodNullable) {
    return ZodNullable.create(deepPartialify(schema.unwrap()));
  } else if (schema instanceof ZodTuple) {
    return ZodTuple.create(schema.items.map((item) => deepPartialify(item)));
  } else {
    return schema;
  }
}
var ZodObject = class _ZodObject extends ZodType {
  constructor() {
    super(...arguments);
    this._cached = null;
    this.nonstrict = this.passthrough;
    this.augment = this.extend;
  }
  _getCached() {
    if (this._cached !== null)
      return this._cached;
    const shape = this._def.shape();
    const keys = util.objectKeys(shape);
    return this._cached = { shape, keys };
  }
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.object) {
      const ctx2 = this._getOrReturnCtx(input);
      addIssueToContext(ctx2, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx2.parsedType
      });
      return INVALID;
    }
    const { status, ctx } = this._processInputParams(input);
    const { shape, keys: shapeKeys } = this._getCached();
    const extraKeys = [];
    if (!(this._def.catchall instanceof ZodNever && this._def.unknownKeys === "strip")) {
      for (const key in ctx.data) {
        if (!shapeKeys.includes(key)) {
          extraKeys.push(key);
        }
      }
    }
    const pairs = [];
    for (const key of shapeKeys) {
      const keyValidator = shape[key];
      const value = ctx.data[key];
      pairs.push({
        key: { status: "valid", value: key },
        value: keyValidator._parse(new ParseInputLazyPath(ctx, value, ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (this._def.catchall instanceof ZodNever) {
      const unknownKeys = this._def.unknownKeys;
      if (unknownKeys === "passthrough") {
        for (const key of extraKeys) {
          pairs.push({
            key: { status: "valid", value: key },
            value: { status: "valid", value: ctx.data[key] }
          });
        }
      } else if (unknownKeys === "strict") {
        if (extraKeys.length > 0) {
          addIssueToContext(ctx, {
            code: ZodIssueCode.unrecognized_keys,
            keys: extraKeys
          });
          status.dirty();
        }
      } else if (unknownKeys === "strip") ;
      else {
        throw new Error(`Internal ZodObject error: invalid unknownKeys value.`);
      }
    } else {
      const catchall = this._def.catchall;
      for (const key of extraKeys) {
        const value = ctx.data[key];
        pairs.push({
          key: { status: "valid", value: key },
          value: catchall._parse(
            new ParseInputLazyPath(ctx, value, ctx.path, key)
            //, ctx.child(key), value, getParsedType(value)
          ),
          alwaysSet: key in ctx.data
        });
      }
    }
    if (ctx.common.async) {
      return Promise.resolve().then(async () => {
        const syncPairs = [];
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          syncPairs.push({
            key,
            value,
            alwaysSet: pair.alwaysSet
          });
        }
        return syncPairs;
      }).then((syncPairs) => {
        return ParseStatus.mergeObjectSync(status, syncPairs);
      });
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get shape() {
    return this._def.shape();
  }
  strict(message) {
    errorUtil.errToObj;
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strict",
      ...message !== void 0 ? {
        errorMap: (issue, ctx) => {
          var _a, _b, _c, _d;
          const defaultError = (_c = (_b = (_a = this._def).errorMap) === null || _b === void 0 ? void 0 : _b.call(_a, issue, ctx).message) !== null && _c !== void 0 ? _c : ctx.defaultError;
          if (issue.code === "unrecognized_keys")
            return {
              message: (_d = errorUtil.errToObj(message).message) !== null && _d !== void 0 ? _d : defaultError
            };
          return {
            message: defaultError
          };
        }
      } : {}
    });
  }
  strip() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "strip"
    });
  }
  passthrough() {
    return new _ZodObject({
      ...this._def,
      unknownKeys: "passthrough"
    });
  }
  // const AugmentFactory =
  //   <Def extends ZodObjectDef>(def: Def) =>
  //   <Augmentation extends ZodRawShape>(
  //     augmentation: Augmentation
  //   ): ZodObject<
  //     extendShape<ReturnType<Def["shape"]>, Augmentation>,
  //     Def["unknownKeys"],
  //     Def["catchall"]
  //   > => {
  //     return new ZodObject({
  //       ...def,
  //       shape: () => ({
  //         ...def.shape(),
  //         ...augmentation,
  //       }),
  //     }) as any;
  //   };
  extend(augmentation) {
    return new _ZodObject({
      ...this._def,
      shape: () => ({
        ...this._def.shape(),
        ...augmentation
      })
    });
  }
  /**
   * Prior to zod@1.0.12 there was a bug in the
   * inferred type of merged objects. Please
   * upgrade if you are experiencing issues.
   */
  merge(merging) {
    const merged = new _ZodObject({
      unknownKeys: merging._def.unknownKeys,
      catchall: merging._def.catchall,
      shape: () => ({
        ...this._def.shape(),
        ...merging._def.shape()
      }),
      typeName: ZodFirstPartyTypeKind.ZodObject
    });
    return merged;
  }
  // merge<
  //   Incoming extends AnyZodObject,
  //   Augmentation extends Incoming["shape"],
  //   NewOutput extends {
  //     [k in keyof Augmentation | keyof Output]: k extends keyof Augmentation
  //       ? Augmentation[k]["_output"]
  //       : k extends keyof Output
  //       ? Output[k]
  //       : never;
  //   },
  //   NewInput extends {
  //     [k in keyof Augmentation | keyof Input]: k extends keyof Augmentation
  //       ? Augmentation[k]["_input"]
  //       : k extends keyof Input
  //       ? Input[k]
  //       : never;
  //   }
  // >(
  //   merging: Incoming
  // ): ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"],
  //   NewOutput,
  //   NewInput
  // > {
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  setKey(key, schema) {
    return this.augment({ [key]: schema });
  }
  // merge<Incoming extends AnyZodObject>(
  //   merging: Incoming
  // ): //ZodObject<T & Incoming["_shape"], UnknownKeys, Catchall> = (merging) => {
  // ZodObject<
  //   extendShape<T, ReturnType<Incoming["_def"]["shape"]>>,
  //   Incoming["_def"]["unknownKeys"],
  //   Incoming["_def"]["catchall"]
  // > {
  //   // const mergedShape = objectUtil.mergeShapes(
  //   //   this._def.shape(),
  //   //   merging._def.shape()
  //   // );
  //   const merged: any = new ZodObject({
  //     unknownKeys: merging._def.unknownKeys,
  //     catchall: merging._def.catchall,
  //     shape: () =>
  //       objectUtil.mergeShapes(this._def.shape(), merging._def.shape()),
  //     typeName: ZodFirstPartyTypeKind.ZodObject,
  //   }) as any;
  //   return merged;
  // }
  catchall(index) {
    return new _ZodObject({
      ...this._def,
      catchall: index
    });
  }
  pick(mask) {
    const shape = {};
    util.objectKeys(mask).forEach((key) => {
      if (mask[key] && this.shape[key]) {
        shape[key] = this.shape[key];
      }
    });
    return new _ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  omit(mask) {
    const shape = {};
    util.objectKeys(this.shape).forEach((key) => {
      if (!mask[key]) {
        shape[key] = this.shape[key];
      }
    });
    return new _ZodObject({
      ...this._def,
      shape: () => shape
    });
  }
  /**
   * @deprecated
   */
  deepPartial() {
    return deepPartialify(this);
  }
  partial(mask) {
    const newShape = {};
    util.objectKeys(this.shape).forEach((key) => {
      const fieldSchema = this.shape[key];
      if (mask && !mask[key]) {
        newShape[key] = fieldSchema;
      } else {
        newShape[key] = fieldSchema.optional();
      }
    });
    return new _ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  required(mask) {
    const newShape = {};
    util.objectKeys(this.shape).forEach((key) => {
      if (mask && !mask[key]) {
        newShape[key] = this.shape[key];
      } else {
        const fieldSchema = this.shape[key];
        let newField = fieldSchema;
        while (newField instanceof ZodOptional) {
          newField = newField._def.innerType;
        }
        newShape[key] = newField;
      }
    });
    return new _ZodObject({
      ...this._def,
      shape: () => newShape
    });
  }
  keyof() {
    return createZodEnum(util.objectKeys(this.shape));
  }
};
ZodObject.create = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.strictCreate = (shape, params) => {
  return new ZodObject({
    shape: () => shape,
    unknownKeys: "strict",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
ZodObject.lazycreate = (shape, params) => {
  return new ZodObject({
    shape,
    unknownKeys: "strip",
    catchall: ZodNever.create(),
    typeName: ZodFirstPartyTypeKind.ZodObject,
    ...processCreateParams(params)
  });
};
var ZodUnion = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const options = this._def.options;
    function handleResults(results) {
      for (const result of results) {
        if (result.result.status === "valid") {
          return result.result;
        }
      }
      for (const result of results) {
        if (result.result.status === "dirty") {
          ctx.common.issues.push(...result.ctx.common.issues);
          return result.result;
        }
      }
      const unionErrors = results.map((result) => new ZodError(result.ctx.common.issues));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return Promise.all(options.map(async (option) => {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        return {
          result: await option._parseAsync({
            data: ctx.data,
            path: ctx.path,
            parent: childCtx
          }),
          ctx: childCtx
        };
      })).then(handleResults);
    } else {
      let dirty = void 0;
      const issues = [];
      for (const option of options) {
        const childCtx = {
          ...ctx,
          common: {
            ...ctx.common,
            issues: []
          },
          parent: null
        };
        const result = option._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: childCtx
        });
        if (result.status === "valid") {
          return result;
        } else if (result.status === "dirty" && !dirty) {
          dirty = { result, ctx: childCtx };
        }
        if (childCtx.common.issues.length) {
          issues.push(childCtx.common.issues);
        }
      }
      if (dirty) {
        ctx.common.issues.push(...dirty.ctx.common.issues);
        return dirty.result;
      }
      const unionErrors = issues.map((issues2) => new ZodError(issues2));
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union,
        unionErrors
      });
      return INVALID;
    }
  }
  get options() {
    return this._def.options;
  }
};
ZodUnion.create = (types, params) => {
  return new ZodUnion({
    options: types,
    typeName: ZodFirstPartyTypeKind.ZodUnion,
    ...processCreateParams(params)
  });
};
var getDiscriminator = (type) => {
  if (type instanceof ZodLazy) {
    return getDiscriminator(type.schema);
  } else if (type instanceof ZodEffects) {
    return getDiscriminator(type.innerType());
  } else if (type instanceof ZodLiteral) {
    return [type.value];
  } else if (type instanceof ZodEnum) {
    return type.options;
  } else if (type instanceof ZodNativeEnum) {
    return util.objectValues(type.enum);
  } else if (type instanceof ZodDefault) {
    return getDiscriminator(type._def.innerType);
  } else if (type instanceof ZodUndefined) {
    return [void 0];
  } else if (type instanceof ZodNull) {
    return [null];
  } else if (type instanceof ZodOptional) {
    return [void 0, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodNullable) {
    return [null, ...getDiscriminator(type.unwrap())];
  } else if (type instanceof ZodBranded) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodReadonly) {
    return getDiscriminator(type.unwrap());
  } else if (type instanceof ZodCatch) {
    return getDiscriminator(type._def.innerType);
  } else {
    return [];
  }
};
var ZodDiscriminatedUnion = class _ZodDiscriminatedUnion extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const discriminator = this.discriminator;
    const discriminatorValue = ctx.data[discriminator];
    const option = this.optionsMap.get(discriminatorValue);
    if (!option) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_union_discriminator,
        options: Array.from(this.optionsMap.keys()),
        path: [discriminator]
      });
      return INVALID;
    }
    if (ctx.common.async) {
      return option._parseAsync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    } else {
      return option._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
    }
  }
  get discriminator() {
    return this._def.discriminator;
  }
  get options() {
    return this._def.options;
  }
  get optionsMap() {
    return this._def.optionsMap;
  }
  /**
   * The constructor of the discriminated union schema. Its behaviour is very similar to that of the normal z.union() constructor.
   * However, it only allows a union of objects, all of which need to share a discriminator property. This property must
   * have a different value for each object in the union.
   * @param discriminator the name of the discriminator property
   * @param types an array of object schemas
   * @param params
   */
  static create(discriminator, options, params) {
    const optionsMap = /* @__PURE__ */ new Map();
    for (const type of options) {
      const discriminatorValues = getDiscriminator(type.shape[discriminator]);
      if (!discriminatorValues.length) {
        throw new Error(`A discriminator value for key \`${discriminator}\` could not be extracted from all schema options`);
      }
      for (const value of discriminatorValues) {
        if (optionsMap.has(value)) {
          throw new Error(`Discriminator property ${String(discriminator)} has duplicate value ${String(value)}`);
        }
        optionsMap.set(value, type);
      }
    }
    return new _ZodDiscriminatedUnion({
      typeName: ZodFirstPartyTypeKind.ZodDiscriminatedUnion,
      discriminator,
      options,
      optionsMap,
      ...processCreateParams(params)
    });
  }
};
function mergeValues(a, b) {
  const aType = getParsedType(a);
  const bType = getParsedType(b);
  if (a === b) {
    return { valid: true, data: a };
  } else if (aType === ZodParsedType.object && bType === ZodParsedType.object) {
    const bKeys = util.objectKeys(b);
    const sharedKeys = util.objectKeys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  } else if (aType === ZodParsedType.array && bType === ZodParsedType.array) {
    if (a.length !== b.length) {
      return { valid: false };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return { valid: false };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  } else if (aType === ZodParsedType.date && bType === ZodParsedType.date && +a === +b) {
    return { valid: true, data: a };
  } else {
    return { valid: false };
  }
}
var ZodIntersection = class extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const handleParsed = (parsedLeft, parsedRight) => {
      if (isAborted(parsedLeft) || isAborted(parsedRight)) {
        return INVALID;
      }
      const merged = mergeValues(parsedLeft.value, parsedRight.value);
      if (!merged.valid) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.invalid_intersection_types
        });
        return INVALID;
      }
      if (isDirty(parsedLeft) || isDirty(parsedRight)) {
        status.dirty();
      }
      return { status: status.value, value: merged.data };
    };
    if (ctx.common.async) {
      return Promise.all([
        this._def.left._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        }),
        this._def.right._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        })
      ]).then(([left, right]) => handleParsed(left, right));
    } else {
      return handleParsed(this._def.left._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }), this._def.right._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      }));
    }
  }
};
ZodIntersection.create = (left, right, params) => {
  return new ZodIntersection({
    left,
    right,
    typeName: ZodFirstPartyTypeKind.ZodIntersection,
    ...processCreateParams(params)
  });
};
var ZodTuple = class _ZodTuple extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.array) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.array,
        received: ctx.parsedType
      });
      return INVALID;
    }
    if (ctx.data.length < this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_small,
        minimum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      return INVALID;
    }
    const rest = this._def.rest;
    if (!rest && ctx.data.length > this._def.items.length) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.too_big,
        maximum: this._def.items.length,
        inclusive: true,
        exact: false,
        type: "array"
      });
      status.dirty();
    }
    const items = [...ctx.data].map((item, itemIndex) => {
      const schema = this._def.items[itemIndex] || this._def.rest;
      if (!schema)
        return null;
      return schema._parse(new ParseInputLazyPath(ctx, item, ctx.path, itemIndex));
    }).filter((x) => !!x);
    if (ctx.common.async) {
      return Promise.all(items).then((results) => {
        return ParseStatus.mergeArray(status, results);
      });
    } else {
      return ParseStatus.mergeArray(status, items);
    }
  }
  get items() {
    return this._def.items;
  }
  rest(rest) {
    return new _ZodTuple({
      ...this._def,
      rest
    });
  }
};
ZodTuple.create = (schemas, params) => {
  if (!Array.isArray(schemas)) {
    throw new Error("You must pass an array of schemas to z.tuple([ ... ])");
  }
  return new ZodTuple({
    items: schemas,
    typeName: ZodFirstPartyTypeKind.ZodTuple,
    rest: null,
    ...processCreateParams(params)
  });
};
var ZodRecord = class _ZodRecord extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.object) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.object,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const pairs = [];
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    for (const key in ctx.data) {
      pairs.push({
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, key)),
        value: valueType._parse(new ParseInputLazyPath(ctx, ctx.data[key], ctx.path, key)),
        alwaysSet: key in ctx.data
      });
    }
    if (ctx.common.async) {
      return ParseStatus.mergeObjectAsync(status, pairs);
    } else {
      return ParseStatus.mergeObjectSync(status, pairs);
    }
  }
  get element() {
    return this._def.valueType;
  }
  static create(first, second, third) {
    if (second instanceof ZodType) {
      return new _ZodRecord({
        keyType: first,
        valueType: second,
        typeName: ZodFirstPartyTypeKind.ZodRecord,
        ...processCreateParams(third)
      });
    }
    return new _ZodRecord({
      keyType: ZodString.create(),
      valueType: first,
      typeName: ZodFirstPartyTypeKind.ZodRecord,
      ...processCreateParams(second)
    });
  }
};
var ZodMap = class extends ZodType {
  get keySchema() {
    return this._def.keyType;
  }
  get valueSchema() {
    return this._def.valueType;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.map) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.map,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const keyType = this._def.keyType;
    const valueType = this._def.valueType;
    const pairs = [...ctx.data.entries()].map(([key, value], index) => {
      return {
        key: keyType._parse(new ParseInputLazyPath(ctx, key, ctx.path, [index, "key"])),
        value: valueType._parse(new ParseInputLazyPath(ctx, value, ctx.path, [index, "value"]))
      };
    });
    if (ctx.common.async) {
      const finalMap = /* @__PURE__ */ new Map();
      return Promise.resolve().then(async () => {
        for (const pair of pairs) {
          const key = await pair.key;
          const value = await pair.value;
          if (key.status === "aborted" || value.status === "aborted") {
            return INVALID;
          }
          if (key.status === "dirty" || value.status === "dirty") {
            status.dirty();
          }
          finalMap.set(key.value, value.value);
        }
        return { status: status.value, value: finalMap };
      });
    } else {
      const finalMap = /* @__PURE__ */ new Map();
      for (const pair of pairs) {
        const key = pair.key;
        const value = pair.value;
        if (key.status === "aborted" || value.status === "aborted") {
          return INVALID;
        }
        if (key.status === "dirty" || value.status === "dirty") {
          status.dirty();
        }
        finalMap.set(key.value, value.value);
      }
      return { status: status.value, value: finalMap };
    }
  }
};
ZodMap.create = (keyType, valueType, params) => {
  return new ZodMap({
    valueType,
    keyType,
    typeName: ZodFirstPartyTypeKind.ZodMap,
    ...processCreateParams(params)
  });
};
var ZodSet = class _ZodSet extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.set) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.set,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const def = this._def;
    if (def.minSize !== null) {
      if (ctx.data.size < def.minSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_small,
          minimum: def.minSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.minSize.message
        });
        status.dirty();
      }
    }
    if (def.maxSize !== null) {
      if (ctx.data.size > def.maxSize.value) {
        addIssueToContext(ctx, {
          code: ZodIssueCode.too_big,
          maximum: def.maxSize.value,
          type: "set",
          inclusive: true,
          exact: false,
          message: def.maxSize.message
        });
        status.dirty();
      }
    }
    const valueType = this._def.valueType;
    function finalizeSet(elements2) {
      const parsedSet = /* @__PURE__ */ new Set();
      for (const element of elements2) {
        if (element.status === "aborted")
          return INVALID;
        if (element.status === "dirty")
          status.dirty();
        parsedSet.add(element.value);
      }
      return { status: status.value, value: parsedSet };
    }
    const elements = [...ctx.data.values()].map((item, i) => valueType._parse(new ParseInputLazyPath(ctx, item, ctx.path, i)));
    if (ctx.common.async) {
      return Promise.all(elements).then((elements2) => finalizeSet(elements2));
    } else {
      return finalizeSet(elements);
    }
  }
  min(minSize, message) {
    return new _ZodSet({
      ...this._def,
      minSize: { value: minSize, message: errorUtil.toString(message) }
    });
  }
  max(maxSize, message) {
    return new _ZodSet({
      ...this._def,
      maxSize: { value: maxSize, message: errorUtil.toString(message) }
    });
  }
  size(size, message) {
    return this.min(size, message).max(size, message);
  }
  nonempty(message) {
    return this.min(1, message);
  }
};
ZodSet.create = (valueType, params) => {
  return new ZodSet({
    valueType,
    minSize: null,
    maxSize: null,
    typeName: ZodFirstPartyTypeKind.ZodSet,
    ...processCreateParams(params)
  });
};
var ZodFunction = class _ZodFunction extends ZodType {
  constructor() {
    super(...arguments);
    this.validate = this.implement;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.function) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.function,
        received: ctx.parsedType
      });
      return INVALID;
    }
    function makeArgsIssue(args, error) {
      return makeIssue({
        data: args,
        path: ctx.path,
        errorMaps: [
          ctx.common.contextualErrorMap,
          ctx.schemaErrorMap,
          getErrorMap(),
          errorMap
        ].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_arguments,
          argumentsError: error
        }
      });
    }
    function makeReturnsIssue(returns, error) {
      return makeIssue({
        data: returns,
        path: ctx.path,
        errorMaps: [
          ctx.common.contextualErrorMap,
          ctx.schemaErrorMap,
          getErrorMap(),
          errorMap
        ].filter((x) => !!x),
        issueData: {
          code: ZodIssueCode.invalid_return_type,
          returnTypeError: error
        }
      });
    }
    const params = { errorMap: ctx.common.contextualErrorMap };
    const fn = ctx.data;
    if (this._def.returns instanceof ZodPromise) {
      const me = this;
      return OK(async function(...args) {
        const error = new ZodError([]);
        const parsedArgs = await me._def.args.parseAsync(args, params).catch((e) => {
          error.addIssue(makeArgsIssue(args, e));
          throw error;
        });
        const result = await Reflect.apply(fn, this, parsedArgs);
        const parsedReturns = await me._def.returns._def.type.parseAsync(result, params).catch((e) => {
          error.addIssue(makeReturnsIssue(result, e));
          throw error;
        });
        return parsedReturns;
      });
    } else {
      const me = this;
      return OK(function(...args) {
        const parsedArgs = me._def.args.safeParse(args, params);
        if (!parsedArgs.success) {
          throw new ZodError([makeArgsIssue(args, parsedArgs.error)]);
        }
        const result = Reflect.apply(fn, this, parsedArgs.data);
        const parsedReturns = me._def.returns.safeParse(result, params);
        if (!parsedReturns.success) {
          throw new ZodError([makeReturnsIssue(result, parsedReturns.error)]);
        }
        return parsedReturns.data;
      });
    }
  }
  parameters() {
    return this._def.args;
  }
  returnType() {
    return this._def.returns;
  }
  args(...items) {
    return new _ZodFunction({
      ...this._def,
      args: ZodTuple.create(items).rest(ZodUnknown.create())
    });
  }
  returns(returnType) {
    return new _ZodFunction({
      ...this._def,
      returns: returnType
    });
  }
  implement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  strictImplement(func) {
    const validatedFunc = this.parse(func);
    return validatedFunc;
  }
  static create(args, returns, params) {
    return new _ZodFunction({
      args: args ? args : ZodTuple.create([]).rest(ZodUnknown.create()),
      returns: returns || ZodUnknown.create(),
      typeName: ZodFirstPartyTypeKind.ZodFunction,
      ...processCreateParams(params)
    });
  }
};
var ZodLazy = class extends ZodType {
  get schema() {
    return this._def.getter();
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const lazySchema = this._def.getter();
    return lazySchema._parse({ data: ctx.data, path: ctx.path, parent: ctx });
  }
};
ZodLazy.create = (getter, params) => {
  return new ZodLazy({
    getter,
    typeName: ZodFirstPartyTypeKind.ZodLazy,
    ...processCreateParams(params)
  });
};
var ZodLiteral = class extends ZodType {
  _parse(input) {
    if (input.data !== this._def.value) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_literal,
        expected: this._def.value
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
  get value() {
    return this._def.value;
  }
};
ZodLiteral.create = (value, params) => {
  return new ZodLiteral({
    value,
    typeName: ZodFirstPartyTypeKind.ZodLiteral,
    ...processCreateParams(params)
  });
};
function createZodEnum(values, params) {
  return new ZodEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodEnum,
    ...processCreateParams(params)
  });
}
var ZodEnum = class _ZodEnum extends ZodType {
  constructor() {
    super(...arguments);
    _ZodEnum_cache.set(this, void 0);
  }
  _parse(input) {
    if (typeof input.data !== "string") {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!__classPrivateFieldGet(this, _ZodEnum_cache, "f")) {
      __classPrivateFieldSet(this, _ZodEnum_cache, new Set(this._def.values), "f");
    }
    if (!__classPrivateFieldGet(this, _ZodEnum_cache, "f").has(input.data)) {
      const ctx = this._getOrReturnCtx(input);
      const expectedValues = this._def.values;
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get options() {
    return this._def.values;
  }
  get enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Values() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  get Enum() {
    const enumValues = {};
    for (const val of this._def.values) {
      enumValues[val] = val;
    }
    return enumValues;
  }
  extract(values, newDef = this._def) {
    return _ZodEnum.create(values, {
      ...this._def,
      ...newDef
    });
  }
  exclude(values, newDef = this._def) {
    return _ZodEnum.create(this.options.filter((opt) => !values.includes(opt)), {
      ...this._def,
      ...newDef
    });
  }
};
_ZodEnum_cache = /* @__PURE__ */ new WeakMap();
ZodEnum.create = createZodEnum;
var ZodNativeEnum = class extends ZodType {
  constructor() {
    super(...arguments);
    _ZodNativeEnum_cache.set(this, void 0);
  }
  _parse(input) {
    const nativeEnumValues = util.getValidEnumValues(this._def.values);
    const ctx = this._getOrReturnCtx(input);
    if (ctx.parsedType !== ZodParsedType.string && ctx.parsedType !== ZodParsedType.number) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        expected: util.joinValues(expectedValues),
        received: ctx.parsedType,
        code: ZodIssueCode.invalid_type
      });
      return INVALID;
    }
    if (!__classPrivateFieldGet(this, _ZodNativeEnum_cache, "f")) {
      __classPrivateFieldSet(this, _ZodNativeEnum_cache, new Set(util.getValidEnumValues(this._def.values)), "f");
    }
    if (!__classPrivateFieldGet(this, _ZodNativeEnum_cache, "f").has(input.data)) {
      const expectedValues = util.objectValues(nativeEnumValues);
      addIssueToContext(ctx, {
        received: ctx.data,
        code: ZodIssueCode.invalid_enum_value,
        options: expectedValues
      });
      return INVALID;
    }
    return OK(input.data);
  }
  get enum() {
    return this._def.values;
  }
};
_ZodNativeEnum_cache = /* @__PURE__ */ new WeakMap();
ZodNativeEnum.create = (values, params) => {
  return new ZodNativeEnum({
    values,
    typeName: ZodFirstPartyTypeKind.ZodNativeEnum,
    ...processCreateParams(params)
  });
};
var ZodPromise = class extends ZodType {
  unwrap() {
    return this._def.type;
  }
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    if (ctx.parsedType !== ZodParsedType.promise && ctx.common.async === false) {
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.promise,
        received: ctx.parsedType
      });
      return INVALID;
    }
    const promisified = ctx.parsedType === ZodParsedType.promise ? ctx.data : Promise.resolve(ctx.data);
    return OK(promisified.then((data) => {
      return this._def.type.parseAsync(data, {
        path: ctx.path,
        errorMap: ctx.common.contextualErrorMap
      });
    }));
  }
};
ZodPromise.create = (schema, params) => {
  return new ZodPromise({
    type: schema,
    typeName: ZodFirstPartyTypeKind.ZodPromise,
    ...processCreateParams(params)
  });
};
var ZodEffects = class extends ZodType {
  innerType() {
    return this._def.schema;
  }
  sourceType() {
    return this._def.schema._def.typeName === ZodFirstPartyTypeKind.ZodEffects ? this._def.schema.sourceType() : this._def.schema;
  }
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    const effect = this._def.effect || null;
    const checkCtx = {
      addIssue: (arg) => {
        addIssueToContext(ctx, arg);
        if (arg.fatal) {
          status.abort();
        } else {
          status.dirty();
        }
      },
      get path() {
        return ctx.path;
      }
    };
    checkCtx.addIssue = checkCtx.addIssue.bind(checkCtx);
    if (effect.type === "preprocess") {
      const processed = effect.transform(ctx.data, checkCtx);
      if (ctx.common.async) {
        return Promise.resolve(processed).then(async (processed2) => {
          if (status.value === "aborted")
            return INVALID;
          const result = await this._def.schema._parseAsync({
            data: processed2,
            path: ctx.path,
            parent: ctx
          });
          if (result.status === "aborted")
            return INVALID;
          if (result.status === "dirty")
            return DIRTY(result.value);
          if (status.value === "dirty")
            return DIRTY(result.value);
          return result;
        });
      } else {
        if (status.value === "aborted")
          return INVALID;
        const result = this._def.schema._parseSync({
          data: processed,
          path: ctx.path,
          parent: ctx
        });
        if (result.status === "aborted")
          return INVALID;
        if (result.status === "dirty")
          return DIRTY(result.value);
        if (status.value === "dirty")
          return DIRTY(result.value);
        return result;
      }
    }
    if (effect.type === "refinement") {
      const executeRefinement = (acc) => {
        const result = effect.refinement(acc, checkCtx);
        if (ctx.common.async) {
          return Promise.resolve(result);
        }
        if (result instanceof Promise) {
          throw new Error("Async refinement encountered during synchronous parse operation. Use .parseAsync instead.");
        }
        return acc;
      };
      if (ctx.common.async === false) {
        const inner = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inner.status === "aborted")
          return INVALID;
        if (inner.status === "dirty")
          status.dirty();
        executeRefinement(inner.value);
        return { status: status.value, value: inner.value };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((inner) => {
          if (inner.status === "aborted")
            return INVALID;
          if (inner.status === "dirty")
            status.dirty();
          return executeRefinement(inner.value).then(() => {
            return { status: status.value, value: inner.value };
          });
        });
      }
    }
    if (effect.type === "transform") {
      if (ctx.common.async === false) {
        const base = this._def.schema._parseSync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (!isValid(base))
          return base;
        const result = effect.transform(base.value, checkCtx);
        if (result instanceof Promise) {
          throw new Error(`Asynchronous transform encountered during synchronous parse operation. Use .parseAsync instead.`);
        }
        return { status: status.value, value: result };
      } else {
        return this._def.schema._parseAsync({ data: ctx.data, path: ctx.path, parent: ctx }).then((base) => {
          if (!isValid(base))
            return base;
          return Promise.resolve(effect.transform(base.value, checkCtx)).then((result) => ({ status: status.value, value: result }));
        });
      }
    }
    util.assertNever(effect);
  }
};
ZodEffects.create = (schema, effect, params) => {
  return new ZodEffects({
    schema,
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    effect,
    ...processCreateParams(params)
  });
};
ZodEffects.createWithPreprocess = (preprocess, schema, params) => {
  return new ZodEffects({
    schema,
    effect: { type: "preprocess", transform: preprocess },
    typeName: ZodFirstPartyTypeKind.ZodEffects,
    ...processCreateParams(params)
  });
};
var ZodOptional = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.undefined) {
      return OK(void 0);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodOptional.create = (type, params) => {
  return new ZodOptional({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodOptional,
    ...processCreateParams(params)
  });
};
var ZodNullable = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType === ZodParsedType.null) {
      return OK(null);
    }
    return this._def.innerType._parse(input);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodNullable.create = (type, params) => {
  return new ZodNullable({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodNullable,
    ...processCreateParams(params)
  });
};
var ZodDefault = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    let data = ctx.data;
    if (ctx.parsedType === ZodParsedType.undefined) {
      data = this._def.defaultValue();
    }
    return this._def.innerType._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  removeDefault() {
    return this._def.innerType;
  }
};
ZodDefault.create = (type, params) => {
  return new ZodDefault({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodDefault,
    defaultValue: typeof params.default === "function" ? params.default : () => params.default,
    ...processCreateParams(params)
  });
};
var ZodCatch = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const newCtx = {
      ...ctx,
      common: {
        ...ctx.common,
        issues: []
      }
    };
    const result = this._def.innerType._parse({
      data: newCtx.data,
      path: newCtx.path,
      parent: {
        ...newCtx
      }
    });
    if (isAsync(result)) {
      return result.then((result2) => {
        return {
          status: "valid",
          value: result2.status === "valid" ? result2.value : this._def.catchValue({
            get error() {
              return new ZodError(newCtx.common.issues);
            },
            input: newCtx.data
          })
        };
      });
    } else {
      return {
        status: "valid",
        value: result.status === "valid" ? result.value : this._def.catchValue({
          get error() {
            return new ZodError(newCtx.common.issues);
          },
          input: newCtx.data
        })
      };
    }
  }
  removeCatch() {
    return this._def.innerType;
  }
};
ZodCatch.create = (type, params) => {
  return new ZodCatch({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodCatch,
    catchValue: typeof params.catch === "function" ? params.catch : () => params.catch,
    ...processCreateParams(params)
  });
};
var ZodNaN = class extends ZodType {
  _parse(input) {
    const parsedType = this._getType(input);
    if (parsedType !== ZodParsedType.nan) {
      const ctx = this._getOrReturnCtx(input);
      addIssueToContext(ctx, {
        code: ZodIssueCode.invalid_type,
        expected: ZodParsedType.nan,
        received: ctx.parsedType
      });
      return INVALID;
    }
    return { status: "valid", value: input.data };
  }
};
ZodNaN.create = (params) => {
  return new ZodNaN({
    typeName: ZodFirstPartyTypeKind.ZodNaN,
    ...processCreateParams(params)
  });
};
var BRAND = /* @__PURE__ */ Symbol("zod_brand");
var ZodBranded = class extends ZodType {
  _parse(input) {
    const { ctx } = this._processInputParams(input);
    const data = ctx.data;
    return this._def.type._parse({
      data,
      path: ctx.path,
      parent: ctx
    });
  }
  unwrap() {
    return this._def.type;
  }
};
var ZodPipeline = class _ZodPipeline extends ZodType {
  _parse(input) {
    const { status, ctx } = this._processInputParams(input);
    if (ctx.common.async) {
      const handleAsync = async () => {
        const inResult = await this._def.in._parseAsync({
          data: ctx.data,
          path: ctx.path,
          parent: ctx
        });
        if (inResult.status === "aborted")
          return INVALID;
        if (inResult.status === "dirty") {
          status.dirty();
          return DIRTY(inResult.value);
        } else {
          return this._def.out._parseAsync({
            data: inResult.value,
            path: ctx.path,
            parent: ctx
          });
        }
      };
      return handleAsync();
    } else {
      const inResult = this._def.in._parseSync({
        data: ctx.data,
        path: ctx.path,
        parent: ctx
      });
      if (inResult.status === "aborted")
        return INVALID;
      if (inResult.status === "dirty") {
        status.dirty();
        return {
          status: "dirty",
          value: inResult.value
        };
      } else {
        return this._def.out._parseSync({
          data: inResult.value,
          path: ctx.path,
          parent: ctx
        });
      }
    }
  }
  static create(a, b) {
    return new _ZodPipeline({
      in: a,
      out: b,
      typeName: ZodFirstPartyTypeKind.ZodPipeline
    });
  }
};
var ZodReadonly = class extends ZodType {
  _parse(input) {
    const result = this._def.innerType._parse(input);
    const freeze = (data) => {
      if (isValid(data)) {
        data.value = Object.freeze(data.value);
      }
      return data;
    };
    return isAsync(result) ? result.then((data) => freeze(data)) : freeze(result);
  }
  unwrap() {
    return this._def.innerType;
  }
};
ZodReadonly.create = (type, params) => {
  return new ZodReadonly({
    innerType: type,
    typeName: ZodFirstPartyTypeKind.ZodReadonly,
    ...processCreateParams(params)
  });
};
function cleanParams(params, data) {
  const p = typeof params === "function" ? params(data) : typeof params === "string" ? { message: params } : params;
  const p2 = typeof p === "string" ? { message: p } : p;
  return p2;
}
function custom(check, _params = {}, fatal) {
  if (check)
    return ZodAny.create().superRefine((data, ctx) => {
      var _a, _b;
      const r = check(data);
      if (r instanceof Promise) {
        return r.then((r2) => {
          var _a2, _b2;
          if (!r2) {
            const params = cleanParams(_params, data);
            const _fatal = (_b2 = (_a2 = params.fatal) !== null && _a2 !== void 0 ? _a2 : fatal) !== null && _b2 !== void 0 ? _b2 : true;
            ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
          }
        });
      }
      if (!r) {
        const params = cleanParams(_params, data);
        const _fatal = (_b = (_a = params.fatal) !== null && _a !== void 0 ? _a : fatal) !== null && _b !== void 0 ? _b : true;
        ctx.addIssue({ code: "custom", ...params, fatal: _fatal });
      }
      return;
    });
  return ZodAny.create();
}
var late = {
  object: ZodObject.lazycreate
};
var ZodFirstPartyTypeKind;
(function(ZodFirstPartyTypeKind2) {
  ZodFirstPartyTypeKind2["ZodString"] = "ZodString";
  ZodFirstPartyTypeKind2["ZodNumber"] = "ZodNumber";
  ZodFirstPartyTypeKind2["ZodNaN"] = "ZodNaN";
  ZodFirstPartyTypeKind2["ZodBigInt"] = "ZodBigInt";
  ZodFirstPartyTypeKind2["ZodBoolean"] = "ZodBoolean";
  ZodFirstPartyTypeKind2["ZodDate"] = "ZodDate";
  ZodFirstPartyTypeKind2["ZodSymbol"] = "ZodSymbol";
  ZodFirstPartyTypeKind2["ZodUndefined"] = "ZodUndefined";
  ZodFirstPartyTypeKind2["ZodNull"] = "ZodNull";
  ZodFirstPartyTypeKind2["ZodAny"] = "ZodAny";
  ZodFirstPartyTypeKind2["ZodUnknown"] = "ZodUnknown";
  ZodFirstPartyTypeKind2["ZodNever"] = "ZodNever";
  ZodFirstPartyTypeKind2["ZodVoid"] = "ZodVoid";
  ZodFirstPartyTypeKind2["ZodArray"] = "ZodArray";
  ZodFirstPartyTypeKind2["ZodObject"] = "ZodObject";
  ZodFirstPartyTypeKind2["ZodUnion"] = "ZodUnion";
  ZodFirstPartyTypeKind2["ZodDiscriminatedUnion"] = "ZodDiscriminatedUnion";
  ZodFirstPartyTypeKind2["ZodIntersection"] = "ZodIntersection";
  ZodFirstPartyTypeKind2["ZodTuple"] = "ZodTuple";
  ZodFirstPartyTypeKind2["ZodRecord"] = "ZodRecord";
  ZodFirstPartyTypeKind2["ZodMap"] = "ZodMap";
  ZodFirstPartyTypeKind2["ZodSet"] = "ZodSet";
  ZodFirstPartyTypeKind2["ZodFunction"] = "ZodFunction";
  ZodFirstPartyTypeKind2["ZodLazy"] = "ZodLazy";
  ZodFirstPartyTypeKind2["ZodLiteral"] = "ZodLiteral";
  ZodFirstPartyTypeKind2["ZodEnum"] = "ZodEnum";
  ZodFirstPartyTypeKind2["ZodEffects"] = "ZodEffects";
  ZodFirstPartyTypeKind2["ZodNativeEnum"] = "ZodNativeEnum";
  ZodFirstPartyTypeKind2["ZodOptional"] = "ZodOptional";
  ZodFirstPartyTypeKind2["ZodNullable"] = "ZodNullable";
  ZodFirstPartyTypeKind2["ZodDefault"] = "ZodDefault";
  ZodFirstPartyTypeKind2["ZodCatch"] = "ZodCatch";
  ZodFirstPartyTypeKind2["ZodPromise"] = "ZodPromise";
  ZodFirstPartyTypeKind2["ZodBranded"] = "ZodBranded";
  ZodFirstPartyTypeKind2["ZodPipeline"] = "ZodPipeline";
  ZodFirstPartyTypeKind2["ZodReadonly"] = "ZodReadonly";
})(ZodFirstPartyTypeKind || (ZodFirstPartyTypeKind = {}));
var instanceOfType = (cls, params = {
  message: `Input not instance of ${cls.name}`
}) => custom((data) => data instanceof cls, params);
var stringType = ZodString.create;
var numberType = ZodNumber.create;
var nanType = ZodNaN.create;
var bigIntType = ZodBigInt.create;
var booleanType = ZodBoolean.create;
var dateType = ZodDate.create;
var symbolType = ZodSymbol.create;
var undefinedType = ZodUndefined.create;
var nullType = ZodNull.create;
var anyType = ZodAny.create;
var unknownType = ZodUnknown.create;
var neverType = ZodNever.create;
var voidType = ZodVoid.create;
var arrayType = ZodArray.create;
var objectType = ZodObject.create;
var strictObjectType = ZodObject.strictCreate;
var unionType = ZodUnion.create;
var discriminatedUnionType = ZodDiscriminatedUnion.create;
var intersectionType = ZodIntersection.create;
var tupleType = ZodTuple.create;
var recordType = ZodRecord.create;
var mapType = ZodMap.create;
var setType = ZodSet.create;
var functionType = ZodFunction.create;
var lazyType = ZodLazy.create;
var literalType = ZodLiteral.create;
var enumType = ZodEnum.create;
var nativeEnumType = ZodNativeEnum.create;
var promiseType = ZodPromise.create;
var effectsType = ZodEffects.create;
var optionalType = ZodOptional.create;
var nullableType = ZodNullable.create;
var preprocessType = ZodEffects.createWithPreprocess;
var pipelineType = ZodPipeline.create;
var ostring = () => stringType().optional();
var onumber = () => numberType().optional();
var oboolean = () => booleanType().optional();
var coerce = {
  string: ((arg) => ZodString.create({ ...arg, coerce: true })),
  number: ((arg) => ZodNumber.create({ ...arg, coerce: true })),
  boolean: ((arg) => ZodBoolean.create({
    ...arg,
    coerce: true
  })),
  bigint: ((arg) => ZodBigInt.create({ ...arg, coerce: true })),
  date: ((arg) => ZodDate.create({ ...arg, coerce: true }))
};
var NEVER = INVALID;
var z = /* @__PURE__ */ Object.freeze({
  __proto__: null,
  defaultErrorMap: errorMap,
  setErrorMap,
  getErrorMap,
  makeIssue,
  EMPTY_PATH,
  addIssueToContext,
  ParseStatus,
  INVALID,
  DIRTY,
  OK,
  isAborted,
  isDirty,
  isValid,
  isAsync,
  get util() {
    return util;
  },
  get objectUtil() {
    return objectUtil;
  },
  ZodParsedType,
  getParsedType,
  ZodType,
  datetimeRegex,
  ZodString,
  ZodNumber,
  ZodBigInt,
  ZodBoolean,
  ZodDate,
  ZodSymbol,
  ZodUndefined,
  ZodNull,
  ZodAny,
  ZodUnknown,
  ZodNever,
  ZodVoid,
  ZodArray,
  ZodObject,
  ZodUnion,
  ZodDiscriminatedUnion,
  ZodIntersection,
  ZodTuple,
  ZodRecord,
  ZodMap,
  ZodSet,
  ZodFunction,
  ZodLazy,
  ZodLiteral,
  ZodEnum,
  ZodNativeEnum,
  ZodPromise,
  ZodEffects,
  ZodTransformer: ZodEffects,
  ZodOptional,
  ZodNullable,
  ZodDefault,
  ZodCatch,
  ZodNaN,
  BRAND,
  ZodBranded,
  ZodPipeline,
  ZodReadonly,
  custom,
  Schema: ZodType,
  ZodSchema: ZodType,
  late,
  get ZodFirstPartyTypeKind() {
    return ZodFirstPartyTypeKind;
  },
  coerce,
  any: anyType,
  array: arrayType,
  bigint: bigIntType,
  boolean: booleanType,
  date: dateType,
  discriminatedUnion: discriminatedUnionType,
  effect: effectsType,
  "enum": enumType,
  "function": functionType,
  "instanceof": instanceOfType,
  intersection: intersectionType,
  lazy: lazyType,
  literal: literalType,
  map: mapType,
  nan: nanType,
  nativeEnum: nativeEnumType,
  never: neverType,
  "null": nullType,
  nullable: nullableType,
  number: numberType,
  object: objectType,
  oboolean,
  onumber,
  optional: optionalType,
  ostring,
  pipeline: pipelineType,
  preprocess: preprocessType,
  promise: promiseType,
  record: recordType,
  set: setType,
  strictObject: strictObjectType,
  string: stringType,
  symbol: symbolType,
  transformer: effectsType,
  tuple: tupleType,
  "undefined": undefinedType,
  union: unionType,
  unknown: unknownType,
  "void": voidType,
  NEVER,
  ZodIssueCode,
  quotelessJson,
  ZodError
});

// functions/api/validation.ts
var UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
var uuidSchema = z.string().trim().regex(UUID_PATTERN, "Invalid UUID");
var POSITIVE_INTEGER_ID_PATTERN = /^[1-9]\d{0,17}$/;
function isPositiveIntegerId(value) {
  return typeof value === "string" && POSITIVE_INTEGER_ID_PATTERN.test(value);
}
var positiveIntegerIdSchema = z.string().trim().regex(POSITIVE_INTEGER_ID_PATTERN, "Invalid ID");
var bulkDeleteAuditLogsSchema = z.object({
  ids: z.array(positiveIntegerIdSchema).min(1).max(500)
}).strict();
var deleteAllAuditLogsSchema = z.object({ confirm: z.literal(true) }).strict();
function hasUnsafeUrlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 32 || code === 127) return true;
  }
  return false;
}
function isHttpsUrl(value) {
  if (value.length === 0 || value.length > 2048 || hasUnsafeUrlCharacters(value)) {
    return false;
  }
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  return parsed.protocol === "https:" && parsed.hostname.length > 0 && parsed.username === "" && parsed.password === "";
}
var httpsUrlSchema = z.string().trim().min(1, "URL is required").max(2048).refine(isHttpsUrl, "Must be a valid https URL");
function hasJoinedUrl(value) {
  const lower = value.toLowerCase();
  return lower.indexOf("https://", 8) !== -1 || lower.includes("http://");
}
function isValidMirrorUrl(value) {
  return isHttpsUrl(value) && !hasJoinedUrl(value);
}
function normalizeMirrorUrlList(values, primaryUrl) {
  if (values === void 0) return void 0;
  const primary = primaryUrl?.trim() ?? "";
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const raw of values) {
    const value = raw.trim();
    if (!value) continue;
    if (primary && value === primary) continue;
    if (seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}
var descriptionSchema = z.string().max(1e4).nullish();
var durationSchema = z.number().int().min(0).max(2147483647).nullish();
var optionalHttpsUrlSchema = z.union([z.literal(""), z.null(), httpsUrlSchema]).optional();
var dateStringSchema = z.string().trim().min(1).max(64).refine((value) => !Number.isNaN(new Date(value).getTime()), {
  message: "Invalid date"
});
var optionalDateStringSchema = z.union([z.literal(""), z.null(), dateStringSchema]).optional();
function uniqueUuidListSchema(min) {
  return z.array(uuidSchema).min(min).max(500).refine((ids) => new Set(ids).size === ids.length, {
    message: "Duplicate IDs are not allowed"
  });
}
var optionalUuidListSchema = uniqueUuidListSchema(0);
var requiredArtistUuidListSchema = uniqueUuidListSchema(1);
var requiredCategoryUuidListSchema = uniqueUuidListSchema(1);
var requiredPlatformIdListSchema = uniqueUuidListSchema(1);
function normalizePodcastMirrors(data, ctx) {
  const audioSources = data.audio_sources !== void 0 ? normalizeMirrorUrlList(data.audio_sources, data.audio_url) : void 0;
  const coverArtSources = data.cover_art_sources !== void 0 ? normalizeMirrorUrlList(data.cover_art_sources, data.cover_art) : void 0;
  const result = { ...data };
  if (audioSources !== void 0) result.audio_sources = audioSources;
  if (coverArtSources !== void 0) result.cover_art_sources = coverArtSources;
  const validateMirrors = (field, values) => {
    if (values === void 0) return;
    if (values.length > 100) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [field],
        message: `${field} cannot contain more than 100 URLs`
      });
    }
    values.forEach((value, index) => {
      if (!isValidMirrorUrl(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field, index],
          message: `${field} must contain only valid https URLs`
        });
      }
    });
  };
  validateMirrors("audio_sources", audioSources);
  validateMirrors("cover_art_sources", coverArtSources);
  return result;
}
var podcastShape = {
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(500),
  artist_uuids: requiredArtistUuidListSchema,
  category_uuids: requiredCategoryUuidListSchema,
  platform_ids: requiredPlatformIdListSchema,
  cover_art: httpsUrlSchema,
  audio_url: httpsUrlSchema,
  audio_sources: z.array(z.string()).optional(),
  cover_art_sources: z.array(z.string()).optional(),
  duration: durationSchema,
  language: z.string().trim().min(1).max(10).optional().nullish(),
  created_at: optionalDateStringSchema
};
var createPodcastSchema = z.object(podcastShape).strict().transform((data, ctx) => normalizePodcastMirrors(data, ctx));
var updatePodcastSchema = z.object({
  id: uuidSchema.optional(),
  title: z.string().trim().min(1, "Title is required").max(500).optional(),
  artist_uuids: optionalUuidListSchema.optional(),
  category_uuids: optionalUuidListSchema.optional(),
  platform_ids: optionalUuidListSchema.optional(),
  cover_art: httpsUrlSchema.optional(),
  audio_url: httpsUrlSchema.optional(),
  audio_sources: z.array(z.string()).optional(),
  cover_art_sources: z.array(z.string()).optional(),
  duration: durationSchema,
  language: z.string().trim().min(1).max(10).optional().nullish(),
  created_at: optionalDateStringSchema
}).strict().transform((data, ctx) => normalizePodcastMirrors(data, ctx));
var playlistShape = {
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500),
  description: descriptionSchema,
  podcast_ids: optionalUuidListSchema.optional(),
  cover_art: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
};
var createPlaylistSchema = z.object(playlistShape).strict();
var updatePlaylistSchema = z.object({
  id: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500).optional(),
  description: descriptionSchema,
  podcast_ids: optionalUuidListSchema.optional(),
  cover_art: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
}).strict();
var reorderPlaylistSchema = z.object({
  podcast_ids: optionalUuidListSchema.optional(),
  podcastIds: optionalUuidListSchema.optional()
}).strict().refine(
  (data) => data.podcast_ids !== void 0 || data.podcastIds !== void 0,
  { message: "podcast_ids is required" }
);
var entityShape = {
  name: z.string().trim().min(1, "Name is required").max(500),
  description: descriptionSchema,
  image_url: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
};
var createArtistSchema = z.object({ uuid: uuidSchema.optional(), ...entityShape }).strict();
var updateArtistSchema = z.object({
  uuid: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500).optional(),
  description: descriptionSchema,
  image_url: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
}).strict();
var createCategorySchema = z.object({ uuid: uuidSchema.optional(), ...entityShape }).strict();
var updateCategorySchema = z.object({
  uuid: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500).optional(),
  description: descriptionSchema,
  image_url: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
}).strict();
var createPlatformSchema = z.object({ uuid: uuidSchema.optional(), ...entityShape }).strict();
var updatePlatformSchema = z.object({
  uuid: uuidSchema.optional(),
  name: z.string().trim().min(1, "Name is required").max(500).optional(),
  description: descriptionSchema,
  image_url: optionalHttpsUrlSchema,
  created_at: optionalDateStringSchema
}).strict();
function parseOptionalDateToIso(value) {
  if (value === null || value === void 0 || value.trim() === "") return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

// functions/api/query.ts
function parseInteger(raw, label) {
  if (!/^\d+$/.test(raw)) {
    throw new ApiError(400, "invalid_query");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new ApiError(400, "invalid_query");
  }
  void label;
  return value;
}
function parsePagination(url, defaultLimit, maxLimit) {
  const params = url.searchParams;
  const paginated = params.has("page") || params.has("limit") || params.has("offset");
  let limit = defaultLimit;
  const limitRaw = params.get("limit");
  if (limitRaw !== null) {
    const parsed = parseInteger(limitRaw, "limit");
    if (parsed < 1 || parsed > maxLimit) {
      throw new ApiError(400, "invalid_query");
    }
    limit = parsed;
  }
  let offset = 0;
  const offsetRaw = params.get("offset");
  if (offsetRaw !== null) {
    offset = parseInteger(offsetRaw, "offset");
  } else {
    const pageRaw = params.get("page");
    if (pageRaw !== null) {
      const page = parseInteger(pageRaw, "page");
      if (page < 1) throw new ApiError(400, "invalid_query");
      offset = (page - 1) * limit;
      if (!Number.isSafeInteger(offset) || offset < 0) {
        throw new ApiError(400, "invalid_query");
      }
    }
  }
  return { limit, offset, paginated };
}
function parseSearch(url, names = ["search", "q"]) {
  for (const name of names) {
    const raw = url.searchParams.get(name);
    if (raw === null) continue;
    const trimmed = raw.trim();
    if (trimmed.length > 200) {
      throw new ApiError(400, "invalid_query");
    }
    if (trimmed) return trimmed.normalize("NFC").replace(/\s+/g, " ");
  }
  return null;
}
function parseSort(url, columns) {
  const raw = (url.searchParams.get("sort_by") ?? url.searchParams.get("sort") ?? "created_at").trim();
  const column = columns[raw];
  if (!column) throw new ApiError(400, "invalid_query");
  const rawOrder = (url.searchParams.get("order") ?? "desc").trim().toLowerCase();
  if (rawOrder !== "asc" && rawOrder !== "desc") {
    throw new ApiError(400, "invalid_query");
  }
  return `${column} ${rawOrder.toUpperCase()}`;
}
function parseOptionalUuidParam(url, name) {
  const raw = url.searchParams.get(name);
  if (raw === null) return null;
  const value = raw.trim();
  if (!value) throw new ApiError(400, "invalid_query");
  if (!isUuid(value)) throw new ApiError(400, "invalid_query");
  return value;
}
function parseStringParam(url, name, maxLength = 500) {
  const raw = url.searchParams.get(name);
  if (raw === null) return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.length > maxLength) throw new ApiError(400, "invalid_query");
  return value;
}
function parseUuidCsvParam(url, name) {
  const raw = url.searchParams.get(name);
  if (raw === null) return null;
  const entries = raw.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (entries.length > 500) throw new ApiError(400, "invalid_query");
  for (const entry of entries) {
    if (!isUuid(entry)) throw new ApiError(400, "invalid_query");
  }
  return entries;
}
function resultCount(rows, fallback) {
  const raw = rows[0]?.count;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

// functions/api/sql.ts
function podcastSelectColumns(publicOnly) {
  const artistFilter = publicOnly ? "AND a.created_at <= now()" : "";
  const categoryFilter = publicOnly ? "AND c.created_at <= now()" : "";
  const platformFilter = publicOnly ? "AND pf.created_at <= now()" : "";
  return `
    p.id::text AS id,
    p.title,
    p.cover_art,
    p.audio_url,
    p.audio_sources,
    p.cover_art_sources,
    p.duration,
    p.language,
    p.created_at,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', a.uuid::text, 'name', a.name)
        ORDER BY a.name ASC, a.uuid ASC
      )
      FROM podcast_artists pa
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.podcast_id = p.id
        ${artistFilter}
    ), '[]'::jsonb) AS artists,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', c.uuid::text, 'name', c.name)
        ORDER BY c.name ASC, c.uuid ASC
      )
      FROM podcast_categories pc
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.podcast_id = p.id
        ${categoryFilter}
    ), '[]'::jsonb) AS categories,
    COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object('uuid', pf.uuid::text, 'name', pf.name)
        ORDER BY pf.name ASC, pf.uuid ASC
      )
      FROM podcast_platforms pp
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.podcast_id = p.id
        ${platformFilter}
    ), '[]'::jsonb) AS platforms
  `;
}
var PODCAST_SELECT_COLUMNS = podcastSelectColumns(false);
var PUBLIC_PODCAST_SELECT_COLUMNS = podcastSelectColumns(true);

// functions/api/admin.ts
var ADMIN_DEFAULT_LIMIT = 1e3;
var ADMIN_MAX_LIMIT = 2e3;
function affectedCount(result) {
  return typeof result.rowCount === "number" ? result.rowCount : result.rows.length;
}
function expectAffected(result, expected) {
  if (affectedCount(result) !== expected) {
    throw new ApiError(500, "write_failed");
  }
}
function parseBody(schema, input) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError(400, "invalid_request");
  return parsed.data;
}
function addParam(values, value) {
  values.push(value);
  return `$${values.length}`;
}
function sameStringList(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}
function requestIdFor(request) {
  const raw = request.headers.get("x-request-id");
  if (raw && UUID_PATTERN.test(raw)) return raw;
  return (0, import_node_crypto2.randomUUID)();
}
function sortedDirection(orderBy) {
  return orderBy.endsWith(" ASC") ? "ASC" : "DESC";
}
function listResponse(request, appOrigin, key, result) {
  if (result.paginated) {
    return jsonResponse(
      request,
      appOrigin,
      { [key]: result.items, count: result.count },
      200
    );
  }
  return jsonResponse(request, appOrigin, result.items, 200);
}
function buildTransactionRunner(db, options) {
  if (options.transaction) return options.transaction;
  if (typeof db.connect === "function") {
    return (work) => withTransaction(work, {
      env: options.env,
      connectable: db
    });
  }
  return async (work) => {
    let began = false;
    try {
      await db.query("BEGIN");
      began = true;
      const result = await work(db);
      await db.query("COMMIT");
      return result;
    } catch (error) {
      if (began) {
        try {
          await db.query("ROLLBACK");
        } catch (rollbackError) {
          logAuthEvent("db_rollback_failed", {
            code: safeErrorCode(rollbackError)
          });
        }
      }
      throw error;
    }
  };
}
function parseAdminList(url, sortColumns) {
  return {
    pagination: parsePagination(url, ADMIN_DEFAULT_LIMIT, ADMIN_MAX_LIMIT),
    search: parseSearch(url),
    orderBy: parseSort(url, sortColumns)
  };
}
async function appendAuditLog(tx, admin, action, targetTable, targetId, beforeSummary, afterSummary, requestId) {
  const result = await tx.query(
    `
      INSERT INTO admin_audit_log
        (actor_user_id, action, target_table, target_id,
         before_summary, after_summary, request_id)
      VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
    `,
    [
      admin.id,
      action,
      targetTable,
      targetId,
      beforeSummary === null ? null : JSON.stringify(beforeSummary),
      afterSummary === null ? null : JSON.stringify(afterSummary),
      requestId
    ]
  );
  expectAffected(result, 1);
}
var AUDIT_LOG_DEFAULT_LIMIT = 25;
var AUDIT_LOG_MAX_LIMIT = 100;
function textOrNull(value) {
  if (value === null || value === void 0) return null;
  if (typeof value === "string") return value;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}
function jsonSummary(value) {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
function mapAuditLogRow(row) {
  return {
    id: String(row.id ?? ""),
    actor_user_id: textOrNull(row.actor_user_id),
    actor_name: textOrNull(row.actor_name),
    actor_email: textOrNull(row.actor_email),
    action: String(row.action ?? ""),
    target_table: String(row.target_table ?? ""),
    target_id: String(row.target_id ?? ""),
    before_summary: jsonSummary(row.before_summary),
    after_summary: jsonSummary(row.after_summary),
    request_id: textOrNull(row.request_id),
    created_at: textOrNull(row.created_at) ?? ""
  };
}
function requireSuperAdmin(admin) {
  if (admin.adminRole !== "super_admin") {
    throw new ApiError(403, "forbidden");
  }
}
function isInsufficientPrivilege(error) {
  if (error && typeof error === "object" && error.code === "42501") {
    return true;
  }
  return error instanceof Error && /permission denied/i.test(error.message);
}
async function runAuditDelete(work) {
  try {
    return await work();
  } catch (error) {
    if (isInsufficientPrivilege(error)) {
      throw new ApiError(500, "delete_not_permitted");
    }
    throw error;
  }
}
async function listAdminAuditLogs(db, url) {
  const pagination = parsePagination(
    url,
    AUDIT_LOG_DEFAULT_LIMIT,
    AUDIT_LOG_MAX_LIMIT
  );
  const whereValues = [];
  const clauses = [];
  const targetTable = parseStringParam(url, "target_table", 100);
  if (targetTable !== null) {
    const param = addParam(whereValues, targetTable);
    clauses.push(`al.target_table = ${param}`);
  }
  const action = parseStringParam(url, "action", 100);
  if (action !== null) {
    const param = addParam(whereValues, action);
    clauses.push(`al.action = ${param}`);
  }
  const search = parseSearch(url);
  if (search !== null) {
    const pattern = addParam(whereValues, `%${search}%`);
    clauses.push(`(al.target_id ILIKE ${pattern} OR al.action ILIKE ${pattern})`);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const listValues = [...whereValues];
  const limitParam = addParam(listValues, pagination.limit);
  const offsetParam = addParam(listValues, pagination.offset);
  const result = await db.query(
    `
      SELECT
        al.id::text AS id,
        al.actor_user_id::text AS actor_user_id,
        u.display_name AS actor_name,
        u.email AS actor_email,
        al.action,
        al.target_table,
        al.target_id,
        al.before_summary,
        al.after_summary,
        al.request_id,
        al.created_at
      FROM admin_audit_log al
      LEFT JOIN public.app_users u ON u.id = al.actor_user_id
      ${whereSql}
      ORDER BY al.created_at DESC, al.id DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const countResult = await db.query(
    `
      SELECT count(*)::int AS count
      FROM admin_audit_log al
      ${whereSql}
    `,
    whereValues
  );
  const total = resultCount(countResult.rows, result.rows.length);
  const page = Math.floor(pagination.offset / pagination.limit) + 1;
  return {
    items: result.rows.map(mapAuditLogRow),
    total,
    page,
    limit: pagination.limit
  };
}
async function deleteAdminAuditLog(db, id) {
  return runAuditDelete(async () => {
    const result = await db.query(
      "DELETE FROM admin_audit_log WHERE id = $1::bigint",
      [id]
    );
    return affectedCount(result);
  });
}
async function deleteAdminAuditLogs(db, ids) {
  return runAuditDelete(async () => {
    const result = await db.query(
      "DELETE FROM admin_audit_log WHERE id = ANY($1::bigint[])",
      [ids]
    );
    return affectedCount(result);
  });
}
async function deleteAllAdminAuditLogs(db) {
  return runAuditDelete(async () => {
    const result = await db.query("DELETE FROM admin_audit_log");
    return affectedCount(result);
  });
}
function mapPodcastList(rows) {
  return rows.map(mapAdminPodcast);
}
async function selectAdminPodcastById(db, id) {
  const result = await db.query(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE p.id = $1::uuid
      LIMIT 1
    `,
    [id]
  );
  const row = result.rows[0];
  return row ? mapAdminPodcast(row) : null;
}
async function listAdminPodcasts(db, url) {
  const query = parseAdminList(url, {
    created_at: "p.created_at",
    title: "p.title",
    duration: "p.duration"
  });
  const whereValues = [];
  const clauses = [];
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`);
    clauses.push(`(
      p.title ILIKE ${pattern}
      OR EXISTS (
        SELECT 1
        FROM podcast_artists pa_search
        JOIN artists a_search ON a_search.uuid = pa_search.artist_uuid
        WHERE pa_search.podcast_id = p.id
          AND a_search.name ILIKE ${pattern}
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_categories pc_search
        JOIN categories c_search ON c_search.uuid = pc_search.category_uuid
        WHERE pc_search.podcast_id = p.id
          AND c_search.name ILIKE ${pattern}
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_platforms pp_search
        JOIN platforms pf_search ON pf_search.uuid = pp_search.platform_id
        WHERE pp_search.podcast_id = p.id
          AND pf_search.name ILIKE ${pattern}
      )
    )`);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const listValues = [...whereValues];
  const limitParam = addParam(listValues, query.pagination.limit);
  const offsetParam = addParam(listValues, query.pagination.offset);
  const direction = sortedDirection(query.orderBy);
  const result = await db.query(
    `
      SELECT ${PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      ${whereSql}
      ORDER BY ${query.orderBy}, p.id ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const items = mapPodcastList(result.rows);
  let count = items.length;
  if (query.pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM podcasts p
        ${whereSql}
      `,
      whereValues
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: query.pagination.paginated };
}
async function insertPodcastArtistLinks(tx, podcastId, artistUuids) {
  const result = await tx.query(
    `
      INSERT INTO podcast_artists (podcast_id, artist_uuid)
      SELECT $1::uuid, t.artist_uuid
      FROM unnest($2::uuid[]) AS t(artist_uuid)
      RETURNING podcast_id
    `,
    [podcastId, artistUuids]
  );
  expectAffected(result, artistUuids.length);
}
async function insertPodcastCategoryLinks(tx, podcastId, categoryUuids) {
  const result = await tx.query(
    `
      INSERT INTO podcast_categories (podcast_id, category_uuid)
      SELECT $1::uuid, t.category_uuid
      FROM unnest($2::uuid[]) AS t(category_uuid)
      RETURNING podcast_id
    `,
    [podcastId, categoryUuids]
  );
  expectAffected(result, categoryUuids.length);
}
async function insertPodcastPlatformLinks(tx, podcastId, platformIds) {
  const result = await tx.query(
    `
      INSERT INTO podcast_platforms (podcast_id, platform_id)
      SELECT $1::uuid, t.platform_id
      FROM unnest($2::uuid[]) AS t(platform_id)
      RETURNING podcast_id
    `,
    [podcastId, platformIds]
  );
  expectAffected(result, platformIds.length);
}
async function createPodcastInTransaction(tx, admin, data, requestId) {
  const id = data.id ?? (0, import_node_crypto2.randomUUID)();
  const createdAt = parseOptionalDateToIso(data.created_at) ?? (/* @__PURE__ */ new Date()).toISOString();
  const insertResult = await tx.query(
    `
      INSERT INTO podcasts
        (id, title, cover_art, audio_url,
         audio_sources, cover_art_sources, duration, language, created_at)
      VALUES
        ($1::uuid, $2, $3, $4,
         $5::text[], $6::text[], $7, $8, $9::timestamptz)
      RETURNING id::text AS id
    `,
    [
      id,
      data.title,
      data.cover_art,
      data.audio_url,
      data.audio_sources ?? [],
      data.cover_art_sources ?? [],
      data.duration ?? null,
      data.language ?? null,
      createdAt
    ]
  );
  expectAffected(insertResult, 1);
  await insertPodcastArtistLinks(tx, id, data.artist_uuids);
  await insertPodcastCategoryLinks(tx, id, data.category_uuids);
  await insertPodcastPlatformLinks(tx, id, data.platform_ids);
  const created = await selectAdminPodcastById(tx, id);
  if (!created) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "create",
    "podcasts",
    id,
    null,
    created,
    requestId
  );
  return created;
}
function buildPodcastAssignments(data, values) {
  const assignments = [];
  const add = (column, value, cast = "") => {
    const param = addParam(values, value);
    assignments.push(`${column} = ${param}${cast}`);
  };
  if (data.title !== void 0) add("title", data.title);
  if (data.cover_art !== void 0) add("cover_art", data.cover_art);
  if (data.audio_url !== void 0) add("audio_url", data.audio_url);
  if (data.audio_sources !== void 0) {
    add("audio_sources", data.audio_sources, "::text[]");
  }
  if (data.cover_art_sources !== void 0) {
    add("cover_art_sources", data.cover_art_sources, "::text[]");
  }
  if (data.duration !== void 0) add("duration", data.duration ?? null);
  if (data.language !== void 0) add("language", data.language ?? null);
  if (data.created_at !== void 0) {
    const createdAt = parseOptionalDateToIso(data.created_at);
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz");
  }
  return assignments;
}
async function updatePodcastInTransaction(tx, admin, id, data, requestId) {
  const hasFieldUpdates = data.title !== void 0 || data.cover_art !== void 0 || data.audio_url !== void 0 || data.audio_sources !== void 0 || data.cover_art_sources !== void 0 || data.duration !== void 0 || data.created_at !== void 0 && parseOptionalDateToIso(data.created_at) !== null;
  const hasRelationUpdates = data.artist_uuids !== void 0 || data.category_uuids !== void 0 || data.platform_ids !== void 0;
  if (!hasFieldUpdates && !hasRelationUpdates) {
    throw new ApiError(400, "invalid_request");
  }
  const before = await selectAdminPodcastById(tx, id);
  if (!before) throw new ApiError(404, "not_found");
  const normalizedData = { ...data };
  if (data.audio_sources !== void 0) {
    normalizedData.audio_sources = normalizeMirrorUrlList(
      data.audio_sources,
      data.audio_url ?? before.audioUrl
    ) ?? [];
  } else if (data.audio_url !== void 0) {
    const cleaned = normalizeMirrorUrlList(before.audioSources, data.audio_url) ?? [];
    if (!sameStringList(cleaned, before.audioSources)) {
      normalizedData.audio_sources = cleaned;
    }
  }
  if (data.cover_art_sources !== void 0) {
    normalizedData.cover_art_sources = normalizeMirrorUrlList(
      data.cover_art_sources,
      data.cover_art ?? before.coverArt
    ) ?? [];
  } else if (data.cover_art !== void 0) {
    const cleaned = normalizeMirrorUrlList(before.coverArtSources, data.cover_art) ?? [];
    if (!sameStringList(cleaned, before.coverArtSources)) {
      normalizedData.cover_art_sources = cleaned;
    }
  }
  const values = [];
  const assignments = buildPodcastAssignments(normalizedData, values);
  const hasNormalizedFieldUpdates = assignments.length > 0;
  if (!hasNormalizedFieldUpdates && !hasRelationUpdates) {
    throw new ApiError(400, "invalid_request");
  }
  if (hasNormalizedFieldUpdates) {
    const idParam = addParam(values, id);
    const updateResult = await tx.query(
      `
        UPDATE podcasts
        SET ${assignments.join(", ")}
        WHERE id = ${idParam}::uuid
        RETURNING id::text AS id
      `,
      values
    );
    expectAffected(updateResult, 1);
  }
  if (normalizedData.artist_uuids !== void 0) {
    await tx.query("DELETE FROM podcast_artists WHERE podcast_id = $1::uuid", [
      id
    ]);
    if (normalizedData.artist_uuids.length > 0) {
      await insertPodcastArtistLinks(tx, id, normalizedData.artist_uuids);
    }
  }
  if (normalizedData.category_uuids !== void 0) {
    await tx.query(
      "DELETE FROM podcast_categories WHERE podcast_id = $1::uuid",
      [id]
    );
    if (normalizedData.category_uuids.length > 0) {
      await insertPodcastCategoryLinks(tx, id, normalizedData.category_uuids);
    }
  }
  if (normalizedData.platform_ids !== void 0) {
    await tx.query(
      "DELETE FROM podcast_platforms WHERE podcast_id = $1::uuid",
      [id]
    );
    if (normalizedData.platform_ids.length > 0) {
      await insertPodcastPlatformLinks(tx, id, normalizedData.platform_ids);
    }
  }
  const after = await selectAdminPodcastById(tx, id);
  if (!after) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "update",
    "podcasts",
    id,
    before,
    after,
    requestId
  );
  return after;
}
async function deletePodcastInTransaction(tx, admin, id, requestId) {
  const before = await selectAdminPodcastById(tx, id);
  if (!before) throw new ApiError(404, "not_found");
  await tx.query(
    "DELETE FROM admin_playlist_items WHERE podcast_id = $1::uuid",
    [id]
  );
  await tx.query("DELETE FROM podcast_artists WHERE podcast_id = $1::uuid", [
    id
  ]);
  await tx.query("DELETE FROM podcast_categories WHERE podcast_id = $1::uuid", [
    id
  ]);
  await tx.query("DELETE FROM podcast_platforms WHERE podcast_id = $1::uuid", [
    id
  ]);
  const deleteResult = await tx.query(
    "DELETE FROM podcasts WHERE id = $1::uuid RETURNING id::text AS id",
    [id]
  );
  expectAffected(deleteResult, 1);
  await appendAuditLog(
    tx,
    admin,
    "delete",
    "podcasts",
    id,
    before,
    null,
    requestId
  );
  return { success: true, id };
}
async function loadAdminPlaylistItems(db, playlistId) {
  const result = await db.query(
    `
      SELECT podcast_id::text AS podcast_id, sort_order
      FROM admin_playlist_items
      WHERE playlist_id = $1::uuid
      ORDER BY sort_order ASC, id ASC
    `,
    [playlistId]
  );
  return result.rows;
}
async function selectAdminPlaylistById(db, id) {
  const rowResult = await db.query(
    `
      SELECT
        id::text AS id,
        name,
        description,
        cover_art,
        created_at
      FROM playlists
      WHERE id = $1::uuid
      LIMIT 1
    `,
    [id]
  );
  const row = rowResult.rows[0];
  if (!row) return null;
  const items = await loadAdminPlaylistItems(db, id);
  return mapAdminPlaylist(row, items);
}
async function listAdminPlaylists(db, url) {
  const query = parseAdminList(url, {
    created_at: "pl.created_at",
    name: "pl.name"
  });
  const whereValues = [];
  const clauses = [];
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`);
    clauses.push(
      `(pl.name ILIKE ${pattern} OR pl.description ILIKE ${pattern})`
    );
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const listValues = [...whereValues];
  const limitParam = addParam(listValues, query.pagination.limit);
  const offsetParam = addParam(listValues, query.pagination.offset);
  const direction = sortedDirection(query.orderBy);
  const rowsResult = await db.query(
    `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      ${whereSql}
      ORDER BY ${query.orderBy}, pl.id ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const rows = rowsResult.rows;
  const itemsByPlaylist = /* @__PURE__ */ new Map();
  const playlistIds = rows.map((row) => typeof row.id === "string" ? row.id : String(row.id ?? "")).filter(Boolean);
  if (playlistIds.length > 0) {
    const itemsResult = await db.query(
      `
        SELECT
          api.playlist_id::text AS relation_uuid,
          api.playlist_id::text AS playlist_id,
          api.podcast_id::text AS podcast_id,
          api.sort_order
        FROM admin_playlist_items api
        WHERE api.playlist_id = ANY($1::uuid[])
        ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
      `,
      [playlistIds]
    );
    for (const item of itemsResult.rows) {
      const key = String(item.relation_uuid ?? item.playlist_id ?? "");
      if (!key) continue;
      const list = itemsByPlaylist.get(key);
      const entry = {
        podcast_id: item.podcast_id,
        sort_order: item.sort_order
      };
      if (list) {
        list.push(entry);
      } else {
        itemsByPlaylist.set(key, [entry]);
      }
    }
  }
  const items = rows.map(
    (row) => mapAdminPlaylist(row, itemsByPlaylist.get(String(row.id ?? "")) ?? [])
  );
  let count = items.length;
  if (query.pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM playlists pl
        ${whereSql}
      `,
      whereValues
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: query.pagination.paginated };
}
async function insertAdminPlaylistItems(tx, playlistId, podcastIds) {
  if (podcastIds.length === 0) return;
  const values = [];
  const tuples = podcastIds.map((podcastId, index) => {
    const idParam = addParam(values, (0, import_node_crypto2.randomUUID)());
    const playlistParam = addParam(values, playlistId);
    const podcastParam = addParam(values, podcastId);
    const orderParam = addParam(values, index + 1);
    return `(${idParam}::uuid, ${playlistParam}::uuid, ${podcastParam}::uuid, ${orderParam})`;
  });
  const result = await tx.query(
    `
      INSERT INTO admin_playlist_items
        (id, playlist_id, podcast_id, sort_order)
      VALUES ${tuples.join(", ")}
      RETURNING id
    `,
    values
  );
  expectAffected(result, podcastIds.length);
}
async function replaceAdminPlaylistItems(tx, playlistId, podcastIds) {
  await tx.query(
    "DELETE FROM admin_playlist_items WHERE playlist_id = $1::uuid",
    [playlistId]
  );
  await insertAdminPlaylistItems(tx, playlistId, podcastIds);
}
async function createPlaylistInTransaction(tx, admin, data, requestId) {
  const id = data.id ?? (0, import_node_crypto2.randomUUID)();
  const createdAt = parseOptionalDateToIso(data.created_at) ?? (/* @__PURE__ */ new Date()).toISOString();
  const insertResult = await tx.query(
    `
      INSERT INTO playlists
        (id, name, description, cover_art, created_at)
      VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
      RETURNING id::text AS id
    `,
    [
      id,
      data.name,
      data.description ?? "",
      data.cover_art ? data.cover_art : null,
      createdAt
    ]
  );
  expectAffected(insertResult, 1);
  if (data.podcast_ids !== void 0) {
    await insertAdminPlaylistItems(tx, id, data.podcast_ids);
  }
  const created = await selectAdminPlaylistById(tx, id);
  if (!created) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "create",
    "playlists",
    id,
    null,
    created,
    requestId
  );
  return created;
}
function buildPlaylistAssignments(data, values) {
  const assignments = [];
  const add = (column, value, cast = "") => {
    const param = addParam(values, value);
    assignments.push(`${column} = ${param}${cast}`);
  };
  if (data.name !== void 0) add("name", data.name);
  if (data.description !== void 0) {
    add("description", data.description ?? "");
  }
  if (data.cover_art !== void 0) {
    add("cover_art", data.cover_art ? data.cover_art : null);
  }
  if (data.created_at !== void 0) {
    const createdAt = parseOptionalDateToIso(data.created_at);
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz");
  }
  return assignments;
}
async function updatePlaylistInTransaction(tx, admin, id, data, requestId) {
  const values = [];
  const assignments = buildPlaylistAssignments(data, values);
  const hasFieldUpdates = assignments.length > 0;
  const hasItemUpdates = data.podcast_ids !== void 0;
  if (!hasFieldUpdates && !hasItemUpdates) {
    throw new ApiError(400, "invalid_request");
  }
  const before = await selectAdminPlaylistById(tx, id);
  if (!before) throw new ApiError(404, "not_found");
  if (hasFieldUpdates) {
    const idParam = addParam(values, id);
    const updateResult = await tx.query(
      `
        UPDATE playlists
        SET ${assignments.join(", ")}
        WHERE id = ${idParam}::uuid
        RETURNING id::text AS id
      `,
      values
    );
    expectAffected(updateResult, 1);
  }
  if (hasItemUpdates && data.podcast_ids !== void 0) {
    await replaceAdminPlaylistItems(tx, id, data.podcast_ids);
  }
  const after = await selectAdminPlaylistById(tx, id);
  if (!after) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "update",
    "playlists",
    id,
    before,
    after,
    requestId
  );
  return after;
}
async function reorderPlaylistInTransaction(tx, admin, id, data, requestId) {
  const podcastIds = data.podcast_ids ?? data.podcastIds;
  if (podcastIds === void 0) throw new ApiError(400, "invalid_request");
  const before = await selectAdminPlaylistById(tx, id);
  if (!before) throw new ApiError(404, "not_found");
  await replaceAdminPlaylistItems(tx, id, podcastIds);
  const after = {
    ...before,
    podcast_ids: [...podcastIds]
  };
  await appendAuditLog(
    tx,
    admin,
    "reorder",
    "playlists",
    id,
    before,
    after,
    requestId
  );
  return after;
}
async function deletePlaylistInTransaction(tx, admin, id, requestId) {
  const before = await selectAdminPlaylistById(tx, id);
  if (!before) throw new ApiError(404, "not_found");
  await tx.query(
    "DELETE FROM admin_playlist_items WHERE playlist_id = $1::uuid",
    [id]
  );
  const deleteResult = await tx.query(
    "DELETE FROM playlists WHERE id = $1::uuid RETURNING id::text AS id",
    [id]
  );
  expectAffected(deleteResult, 1);
  await appendAuditLog(
    tx,
    admin,
    "delete",
    "playlists",
    id,
    before,
    null,
    requestId
  );
  return { success: true, id };
}
var TAXONOMY = {
  artists: {
    resource: "artists",
    table: "artists",
    joinTable: "podcast_artists",
    joinColumn: "artist_uuid"
  },
  categories: {
    resource: "categories",
    table: "categories",
    joinTable: "podcast_categories",
    joinColumn: "category_uuid"
  }
};
function taxonomySelectSql(config) {
  return `
    SELECT
      t.uuid::text AS uuid,
      t.name,
      t.description,
      t.image_url,
      t.created_at,
      (
        SELECT count(*)::int
        FROM ${config.joinTable} jt
        WHERE jt.${config.joinColumn} = t.uuid
      ) AS podcast_count
    FROM ${config.table} t
  `;
}
async function selectAdminTaxonomyById(db, resource, uuid) {
  const config = TAXONOMY[resource];
  const result = await db.query(
    `
      ${taxonomySelectSql(config)}
      WHERE t.uuid = $1::uuid
      LIMIT 1
    `,
    [uuid]
  );
  const row = result.rows[0];
  return row ? mapAdminTaxonomy(row) : null;
}
async function listAdminTaxonomies(db, resource, url) {
  const config = TAXONOMY[resource];
  const query = parseAdminList(url, {
    created_at: "t.created_at",
    name: "t.name"
  });
  const whereValues = [];
  const clauses = [];
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`);
    clauses.push(`(t.name ILIKE ${pattern} OR t.description ILIKE ${pattern})`);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const listValues = [...whereValues];
  const limitParam = addParam(listValues, query.pagination.limit);
  const offsetParam = addParam(listValues, query.pagination.offset);
  const direction = sortedDirection(query.orderBy);
  const result = await db.query(
    `
      ${taxonomySelectSql(config)}
      ${whereSql}
      ORDER BY ${query.orderBy}, t.uuid ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const items = result.rows.map(mapAdminTaxonomy);
  let count = items.length;
  if (query.pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM ${config.table} t
        ${whereSql}
      `,
      whereValues
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: query.pagination.paginated };
}
async function createTaxonomyInTransaction(tx, admin, resource, data, requestId) {
  const config = TAXONOMY[resource];
  const uuid = data.uuid ?? (0, import_node_crypto2.randomUUID)();
  const createdAt = parseOptionalDateToIso(data.created_at) ?? (/* @__PURE__ */ new Date()).toISOString();
  const insertResult = await tx.query(
    `
      INSERT INTO ${config.table}
        (uuid, name, description, image_url, created_at)
      VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
      RETURNING uuid::text AS uuid
    `,
    [
      uuid,
      data.name,
      data.description ?? "",
      data.image_url ? data.image_url : null,
      createdAt
    ]
  );
  expectAffected(insertResult, 1);
  const created = await selectAdminTaxonomyById(tx, resource, uuid);
  if (!created) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "create",
    resource,
    uuid,
    null,
    created,
    requestId
  );
  return created;
}
function buildTaxonomyAssignments(data, values) {
  const assignments = [];
  const add = (column, value, cast = "") => {
    const param = addParam(values, value);
    assignments.push(`${column} = ${param}${cast}`);
  };
  if (data.name !== void 0) add("name", data.name);
  if (data.description !== void 0) {
    add("description", data.description ?? "");
  }
  if (data.image_url !== void 0) {
    add("image_url", data.image_url ? data.image_url : null);
  }
  if (data.created_at !== void 0) {
    const createdAt = parseOptionalDateToIso(data.created_at);
    if (createdAt !== null) add("created_at", createdAt, "::timestamptz");
  }
  return assignments;
}
async function updateTaxonomyInTransaction(tx, admin, resource, uuid, data, requestId) {
  const config = TAXONOMY[resource];
  const values = [];
  const assignments = buildTaxonomyAssignments(data, values);
  if (assignments.length === 0) throw new ApiError(400, "invalid_request");
  const before = await selectAdminTaxonomyById(tx, resource, uuid);
  if (!before) throw new ApiError(404, "not_found");
  const idParam = addParam(values, uuid);
  const updateResult = await tx.query(
    `
      UPDATE ${config.table}
      SET ${assignments.join(", ")}
      WHERE uuid = ${idParam}::uuid
      RETURNING uuid::text AS uuid
    `,
    values
  );
  expectAffected(updateResult, 1);
  const after = await selectAdminTaxonomyById(tx, resource, uuid);
  if (!after) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "update",
    resource,
    uuid,
    before,
    after,
    requestId
  );
  return after;
}
async function deleteTaxonomyInTransaction(tx, admin, resource, uuid, requestId) {
  const config = TAXONOMY[resource];
  const before = await selectAdminTaxonomyById(tx, resource, uuid);
  if (!before) throw new ApiError(404, "not_found");
  await tx.query(
    `DELETE FROM ${config.joinTable} WHERE ${config.joinColumn} = $1::uuid`,
    [uuid]
  );
  const deleteResult = await tx.query(
    `
      DELETE FROM ${config.table}
      WHERE uuid = $1::uuid
      RETURNING uuid::text AS uuid
    `,
    [uuid]
  );
  expectAffected(deleteResult, 1);
  await appendAuditLog(
    tx,
    admin,
    "delete",
    resource,
    uuid,
    before,
    null,
    requestId
  );
  return { success: true, id: uuid };
}
var PLATFORM_SELECT_SQL = `
  SELECT
    t.uuid::text AS uuid,
    t.name,
    t.description,
    t.image_url,
    t.created_at
  FROM platforms t
`;
async function selectAdminPlatformById(db, uuid) {
  const result = await db.query(
    `
      ${PLATFORM_SELECT_SQL}
      WHERE t.uuid = $1::uuid
      LIMIT 1
    `,
    [uuid]
  );
  const row = result.rows[0];
  return row ? mapAdminPlatform(row) : null;
}
async function listAdminPlatforms(db, url) {
  const query = parseAdminList(url, {
    created_at: "t.created_at",
    name: "t.name"
  });
  const whereValues = [];
  const clauses = [];
  if (query.search !== null) {
    const pattern = addParam(whereValues, `%${query.search}%`);
    clauses.push(`(t.name ILIKE ${pattern} OR t.description ILIKE ${pattern})`);
  }
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const listValues = [...whereValues];
  const limitParam = addParam(listValues, query.pagination.limit);
  const offsetParam = addParam(listValues, query.pagination.offset);
  const direction = sortedDirection(query.orderBy);
  const result = await db.query(
    `
      ${PLATFORM_SELECT_SQL}
      ${whereSql}
      ORDER BY ${query.orderBy}, t.uuid ${direction}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const items = result.rows.map(mapAdminPlatform);
  let count = items.length;
  if (query.pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM platforms t
        ${whereSql}
      `,
      whereValues
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: query.pagination.paginated };
}
async function createPlatformInTransaction(tx, admin, data, requestId) {
  const uuid = data.uuid ?? (0, import_node_crypto2.randomUUID)();
  const createdAt = parseOptionalDateToIso(data.created_at) ?? (/* @__PURE__ */ new Date()).toISOString();
  const insertResult = await tx.query(
    `
      INSERT INTO platforms
        (uuid, name, description, image_url, created_at)
      VALUES ($1::uuid, $2, $3, $4, $5::timestamptz)
      RETURNING uuid::text AS uuid
    `,
    [
      uuid,
      data.name,
      data.description ?? "",
      data.image_url ? data.image_url : null,
      createdAt
    ]
  );
  expectAffected(insertResult, 1);
  const created = await selectAdminPlatformById(tx, uuid);
  if (!created) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "create",
    "platforms",
    uuid,
    null,
    created,
    requestId
  );
  return created;
}
async function updatePlatformInTransaction(tx, admin, uuid, data, requestId) {
  const values = [];
  const assignments = buildTaxonomyAssignments(data, values);
  if (assignments.length === 0) throw new ApiError(400, "invalid_request");
  const before = await selectAdminPlatformById(tx, uuid);
  if (!before) throw new ApiError(404, "not_found");
  const idParam = addParam(values, uuid);
  const updateResult = await tx.query(
    `
      UPDATE platforms
      SET ${assignments.join(", ")}
      WHERE uuid = ${idParam}::uuid
      RETURNING uuid::text AS uuid
    `,
    values
  );
  expectAffected(updateResult, 1);
  const after = await selectAdminPlatformById(tx, uuid);
  if (!after) throw new ApiError(500, "write_failed");
  await appendAuditLog(
    tx,
    admin,
    "update",
    "platforms",
    uuid,
    before,
    after,
    requestId
  );
  return after;
}
async function deletePlatformInTransaction(tx, admin, uuid, requestId) {
  const before = await selectAdminPlatformById(tx, uuid);
  if (!before) throw new ApiError(404, "not_found");
  const deleteResult = await tx.query(
    `
      DELETE FROM platforms
      WHERE uuid = $1::uuid
      RETURNING uuid::text AS uuid
    `,
    [uuid]
  );
  expectAffected(deleteResult, 1);
  await appendAuditLog(
    tx,
    admin,
    "delete",
    "platforms",
    uuid,
    before,
    null,
    requestId
  );
  return { success: true, id: uuid };
}
function parseAdminPath(segments) {
  const resource = segments[2];
  if (resource !== "podcasts" && resource !== "playlists" && resource !== "artists" && resource !== "categories" && resource !== "platforms") {
    throw new ApiError(404, "not_found");
  }
  if (segments.length === 3) {
    return { resource, id: null, action: "collection" };
  }
  if (segments.length === 4) {
    const id = segments[3];
    if (!isUuid(id)) throw new ApiError(400, "invalid_id");
    return { resource, id, action: "item" };
  }
  if (segments.length === 5 && resource === "playlists" && segments[4] === "reorder") {
    const id = segments[3];
    if (!isUuid(id)) throw new ApiError(400, "invalid_id");
    return { resource, id, action: "reorder" };
  }
  throw new ApiError(404, "not_found");
}
async function routeAdminCollection(request, appOrigin, url, resource, db, admin, runTransaction) {
  if (request.method === "GET") {
    if (resource === "podcasts") {
      return listResponse(
        request,
        appOrigin,
        "podcasts",
        await listAdminPodcasts(db, url)
      );
    }
    if (resource === "playlists") {
      return listResponse(
        request,
        appOrigin,
        "playlists",
        await listAdminPlaylists(db, url)
      );
    }
    if (resource === "platforms") {
      return listResponse(
        request,
        appOrigin,
        "platforms",
        await listAdminPlatforms(db, url)
      );
    }
    return listResponse(
      request,
      appOrigin,
      resource,
      await listAdminTaxonomies(db, resource, url)
    );
  }
  if (request.method !== "POST") {
    return methodNotAllowed(request, appOrigin, "GET, POST, OPTIONS");
  }
  const body = await readJsonBody(request);
  const requestId = requestIdFor(request);
  if (resource === "podcasts") {
    const data2 = parseBody(createPodcastSchema, body);
    const created2 = await runTransaction(
      (tx) => createPodcastInTransaction(tx, admin, data2, requestId)
    );
    return jsonResponse(request, appOrigin, created2, 201);
  }
  if (resource === "playlists") {
    const data2 = parseBody(createPlaylistSchema, body);
    const created2 = await runTransaction(
      (tx) => createPlaylistInTransaction(tx, admin, data2, requestId)
    );
    return jsonResponse(request, appOrigin, created2, 201);
  }
  if (resource === "platforms") {
    const data2 = parseBody(createPlatformSchema, body);
    const created2 = await runTransaction(
      (tx) => createPlatformInTransaction(tx, admin, data2, requestId)
    );
    return jsonResponse(request, appOrigin, created2, 201);
  }
  const data = parseBody(
    resource === "artists" ? createArtistSchema : createCategorySchema,
    body
  );
  const created = await runTransaction(
    (tx) => createTaxonomyInTransaction(tx, admin, resource, data, requestId)
  );
  return jsonResponse(request, appOrigin, created, 201);
}
async function routeAdminItem(request, appOrigin, resource, id, db, admin, runTransaction) {
  if (request.method === "GET") {
    if (resource === "podcasts") {
      const podcast = await selectAdminPodcastById(db, id);
      if (!podcast) throw new ApiError(404, "not_found");
      return jsonResponse(request, appOrigin, podcast, 200);
    }
    if (resource === "playlists") {
      const playlist = await selectAdminPlaylistById(db, id);
      if (!playlist) throw new ApiError(404, "not_found");
      return jsonResponse(request, appOrigin, playlist, 200);
    }
    if (resource === "platforms") {
      const platform = await selectAdminPlatformById(db, id);
      if (!platform) throw new ApiError(404, "not_found");
      return jsonResponse(request, appOrigin, platform, 200);
    }
    const taxonomy = await selectAdminTaxonomyById(db, resource, id);
    if (!taxonomy) throw new ApiError(404, "not_found");
    return jsonResponse(request, appOrigin, taxonomy, 200);
  }
  if (request.method === "DELETE") {
    const requestId = requestIdFor(request);
    if (resource === "podcasts") {
      const result2 = await runTransaction(
        (tx) => deletePodcastInTransaction(tx, admin, id, requestId)
      );
      return jsonResponse(request, appOrigin, result2, 200);
    }
    if (resource === "playlists") {
      const result2 = await runTransaction(
        (tx) => deletePlaylistInTransaction(tx, admin, id, requestId)
      );
      return jsonResponse(request, appOrigin, result2, 200);
    }
    if (resource === "platforms") {
      const result2 = await runTransaction(
        (tx) => deletePlatformInTransaction(tx, admin, id, requestId)
      );
      return jsonResponse(request, appOrigin, result2, 200);
    }
    const result = await runTransaction(
      (tx) => deleteTaxonomyInTransaction(tx, admin, resource, id, requestId)
    );
    return jsonResponse(request, appOrigin, result, 200);
  }
  if (request.method === "PUT" || request.method === "PATCH") {
    const body = await readJsonBody(request);
    const requestId = requestIdFor(request);
    if (resource === "podcasts") {
      const data2 = parseBody(updatePodcastSchema, body);
      const updated2 = await runTransaction(
        (tx) => updatePodcastInTransaction(tx, admin, id, data2, requestId)
      );
      return jsonResponse(request, appOrigin, updated2, 200);
    }
    if (resource === "playlists") {
      const data2 = parseBody(updatePlaylistSchema, body);
      const updated2 = await runTransaction(
        (tx) => updatePlaylistInTransaction(tx, admin, id, data2, requestId)
      );
      return jsonResponse(request, appOrigin, updated2, 200);
    }
    if (resource === "platforms") {
      const data2 = parseBody(updatePlatformSchema, body);
      const updated2 = await runTransaction(
        (tx) => updatePlatformInTransaction(tx, admin, id, data2, requestId)
      );
      return jsonResponse(request, appOrigin, updated2, 200);
    }
    const data = parseBody(
      resource === "artists" ? updateArtistSchema : updateCategorySchema,
      body
    );
    const updated = await runTransaction(
      (tx) => updateTaxonomyInTransaction(tx, admin, resource, id, data, requestId)
    );
    return jsonResponse(request, appOrigin, updated, 200);
  }
  return methodNotAllowed(
    request,
    appOrigin,
    "GET, PUT, PATCH, DELETE, OPTIONS"
  );
}
async function routePlaylistReorder(request, appOrigin, id, admin, runTransaction) {
  if (request.method !== "PUT" && request.method !== "PATCH") {
    return methodNotAllowed(request, appOrigin, "PUT, PATCH, OPTIONS");
  }
  const body = await readJsonBody(request);
  const data = parseBody(reorderPlaylistSchema, body);
  const requestId = requestIdFor(request);
  const playlist = await runTransaction(
    (tx) => reorderPlaylistInTransaction(tx, admin, id, data, requestId)
  );
  return jsonResponse(request, appOrigin, playlist, 200);
}
async function routeAdminAuditLogs(request, appOrigin, url, segments, db, admin) {
  if (segments.length === 3) {
    if (request.method === "GET") {
      return jsonResponse(
        request,
        appOrigin,
        await listAdminAuditLogs(db, url),
        200
      );
    }
    if (request.method === "DELETE") {
      requireSuperAdmin(admin);
      const body = await readJsonBody(request);
      parseBody(deleteAllAuditLogsSchema, body);
      const deletedCount = await deleteAllAdminAuditLogs(db);
      return jsonResponse(request, appOrigin, { deletedCount }, 200);
    }
    return methodNotAllowed(request, appOrigin, "GET, DELETE, OPTIONS");
  }
  if (segments.length === 4 && segments[3] === "bulk-delete") {
    if (request.method !== "POST") {
      return methodNotAllowed(request, appOrigin, "POST, OPTIONS");
    }
    requireSuperAdmin(admin);
    const body = await readJsonBody(request);
    const data = parseBody(bulkDeleteAuditLogsSchema, body);
    const ids = [...new Set(data.ids)];
    const deletedCount = await deleteAdminAuditLogs(db, ids);
    return jsonResponse(request, appOrigin, { deletedCount }, 200);
  }
  if (segments.length === 4) {
    if (request.method !== "DELETE") {
      return methodNotAllowed(request, appOrigin, "DELETE, OPTIONS");
    }
    requireSuperAdmin(admin);
    const id = segments[3];
    if (!isPositiveIntegerId(id)) throw new ApiError(400, "invalid_id");
    const deletedCount = await deleteAdminAuditLog(db, id);
    if (deletedCount === 0) throw new ApiError(404, "not_found");
    return jsonResponse(request, appOrigin, { deletedCount, id }, 200);
  }
  throw new ApiError(404, "not_found");
}
async function handleAdminRequest(request, appOrigin, db, options = {}) {
  try {
    const admin = await requireAdminSession(request, {
      db,
      env: options.env
    });
    if (MUTATING_METHODS.has(request.method) && request.headers.get("origin") !== appOrigin) {
      throw new ApiError(403, "origin_not_allowed");
    }
    const url = new URL(request.url);
    const segments = decodePathSegments(url.pathname);
    if (segments[0] !== "api" || segments[1] !== "admin") {
      throw new ApiError(404, "not_found");
    }
    if (segments[2] === "audit-logs") {
      return await routeAdminAuditLogs(
        request,
        appOrigin,
        url,
        segments,
        db,
        admin
      );
    }
    const path = parseAdminPath(segments);
    const runTransaction = buildTransactionRunner(db, options);
    if (path.action === "reorder" && path.id !== null) {
      return await routePlaylistReorder(
        request,
        appOrigin,
        path.id,
        admin,
        runTransaction
      );
    }
    if (path.action === "collection") {
      return await routeAdminCollection(
        request,
        appOrigin,
        url,
        path.resource,
        db,
        admin,
        runTransaction
      );
    }
    if (path.id === null) throw new ApiError(404, "not_found");
    return await routeAdminItem(
      request,
      appOrigin,
      path.resource,
      path.id,
      db,
      admin,
      runTransaction
    );
  } catch (error) {
    return apiErrorResponse(request, appOrigin, error, "admin_api_failed");
  }
}

// functions/api/config.ts
var import_node_process5 = __toESM(require("node:process"));
var REQUIRED_PUBLIC_READER_ROLE = "app_public_reader";
function validatePublicReaderDatabaseUrl(raw) {
  return validateRoleDatabaseUrl(raw, REQUIRED_PUBLIC_READER_ROLE, {
    missing: "DATABASE_URL_PUBLIC_READER_MISSING",
    invalid: "DATABASE_URL_PUBLIC_READER_INVALID",
    role: "DATABASE_URL_PUBLIC_READER_ROLE"
  });
}
function loadPublicApiConfig(env = import_node_process5.default.env) {
  return {
    databaseUrlPublicReader: validatePublicReaderDatabaseUrl(
      env.DATABASE_URL_PUBLIC_READER
    ),
    // Only the configured frontend origin is ever allowed for CORS.
    appOrigin: loadAppOrigin(env)
  };
}
function loadAdminApiConfig(env = import_node_process5.default.env) {
  return {
    databaseUrlRuntime: validateRuntimeDatabaseUrl(env.DATABASE_URL_RUNTIME),
    appOrigin: loadAppOrigin(env)
  };
}

// functions/api/db.ts
var import_node_process6 = __toESM(require("node:process"));
var import_pg2 = require("pg");
var publicPool = null;
var publicPoolConnectionString = null;
function getPublicPool(env = import_node_process6.default.env) {
  const connectionString = validatePublicReaderDatabaseUrl(
    env.DATABASE_URL_PUBLIC_READER
  );
  if (!publicPool || publicPoolConnectionString !== connectionString) {
    const created = new import_pg2.Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 3e4,
      connectionTimeoutMillis: 5e3
    });
    created.on("error", (error) => {
      logAuthEvent("public_db_pool_error", { code: safeErrorCode(error) });
    });
    publicPool = created;
    publicPoolConnectionString = connectionString;
  }
  return publicPool;
}

// functions/api/public.ts
var PUBLIC_DEFAULT_LIMIT = 200;
var PUBLIC_MAX_LIMIT = 2e3;
var PUBLIC_CACHE_CONTROL = "public, s-maxage=60, stale-while-revalidate=300";
function addParam2(values, value) {
  values.push(value);
  return `$${values.length}`;
}
function numericCount(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.max(0, Math.floor(value));
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return Math.max(0, Math.floor(parsed));
  }
  return 0;
}
async function fetchPlatformPlaylistCounts(db, platformIds) {
  const counts = /* @__PURE__ */ new Map();
  if (platformIds.length === 0) return counts;
  const result = await db.query(
    `
      SELECT
        pp.platform_id::text AS platform_id,
        count(DISTINCT api.playlist_id)::int AS playlist_count
      FROM podcast_platforms pp
      JOIN platforms pf ON pf.uuid = pp.platform_id
      JOIN admin_playlist_items api ON api.podcast_id = pp.podcast_id
      JOIN playlists pl ON pl.id = api.playlist_id
      WHERE pp.platform_id = ANY($1::uuid[])
        AND pf.created_at <= now()
        AND pl.created_at <= now()
      GROUP BY pp.platform_id
    `,
    [platformIds]
  );
  for (const row of result.rows) {
    const key = String(row.platform_id ?? "");
    if (!key) continue;
    counts.set(key, numericCount(row.playlist_count));
  }
  return counts;
}
async function fetchArtistPlaylistCounts(db, artistIds) {
  const counts = /* @__PURE__ */ new Map();
  if (artistIds.length === 0) return counts;
  const result = await db.query(
    `
      SELECT
        pa.artist_uuid::text AS artist_id,
        count(DISTINCT api.playlist_id)::int AS playlist_count
      FROM podcast_artists pa
      JOIN artists a ON a.uuid = pa.artist_uuid
      JOIN admin_playlist_items api ON api.podcast_id = pa.podcast_id
      JOIN playlists pl ON pl.id = api.playlist_id
      WHERE pa.artist_uuid = ANY($1::uuid[])
        AND a.created_at <= now()
        AND pl.created_at <= now()
      GROUP BY pa.artist_uuid
    `,
    [artistIds]
  );
  for (const row of result.rows) {
    const key = String(row.artist_id ?? "");
    if (!key) continue;
    counts.set(key, numericCount(row.playlist_count));
  }
  return counts;
}
function publicJsonResponse(request, appOrigin, body, status = 200) {
  return jsonResponse(request, appOrigin, body, status, {
    "Cache-Control": PUBLIC_CACHE_CONTROL
  });
}
function listResponse2(request, appOrigin, key, result) {
  if (result.paginated) {
    return publicJsonResponse(
      request,
      appOrigin,
      { [key]: result.items, count: result.count },
      200
    );
  }
  return publicJsonResponse(request, appOrigin, result.items, 200);
}
function buildPublicPodcastWhere(url, values) {
  const clauses = ["p.created_at <= now()"];
  const search = parseSearch(url);
  if (search !== null) {
    const escapedSearch = search.replace(/[\\%_]/g, (char) => `\\${char}`);
    const pattern = addParam2(values, `%${escapedSearch}%`);
    clauses.push(`(
      p.title ILIKE ${pattern} ESCAPE ''
      OR EXISTS (
        SELECT 1
        FROM podcast_artists pa_search
        JOIN artists a_search ON a_search.uuid = pa_search.artist_uuid
        WHERE pa_search.podcast_id = p.id
          AND a_search.created_at <= now()
          AND a_search.name ILIKE ${pattern} ESCAPE ''
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_categories pc_search
        JOIN categories c_search ON c_search.uuid = pc_search.category_uuid
        WHERE pc_search.podcast_id = p.id
          AND c_search.created_at <= now()
          AND c_search.name ILIKE ${pattern} ESCAPE ''
      )
      OR EXISTS (
        SELECT 1
        FROM podcast_platforms pp_search
        JOIN platforms pf_search ON pf_search.uuid = pp_search.platform_id
        WHERE pp_search.podcast_id = p.id
          AND pf_search.created_at <= now()
          AND pf_search.name ILIKE ${pattern} ESCAPE ''
      )
    )`);
  }
  const categoryName = parseStringParam(url, "category");
  if (categoryName !== null) {
    const param = addParam2(values, categoryName);
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_categories pc_filter
      JOIN categories c_filter ON c_filter.uuid = pc_filter.category_uuid
      WHERE pc_filter.podcast_id = p.id
        AND c_filter.created_at <= now()
        AND c_filter.name = ${param}
    )`);
  }
  const categoryId = parseOptionalUuidParam(url, "category_id");
  if (categoryId !== null) {
    const param = addParam2(values, categoryId);
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_categories pc_filter_id
      JOIN categories c_filter_id ON c_filter_id.uuid = pc_filter_id.category_uuid
      WHERE pc_filter_id.podcast_id = p.id
        AND pc_filter_id.category_uuid = ${param}::uuid
        AND c_filter_id.created_at <= now()
    )`);
  }
  const artistName = parseStringParam(url, "artist");
  if (artistName !== null) {
    const param = addParam2(values, artistName);
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_artists pa_filter
      JOIN artists a_filter ON a_filter.uuid = pa_filter.artist_uuid
      WHERE pa_filter.podcast_id = p.id
        AND a_filter.created_at <= now()
        AND a_filter.name = ${param}
    )`);
  }
  const artistId = parseOptionalUuidParam(url, "artist_id");
  if (artistId !== null) {
    const param = addParam2(values, artistId);
    clauses.push(`EXISTS (
      SELECT 1
      FROM podcast_artists pa_filter_id
      JOIN artists a_filter_id ON a_filter_id.uuid = pa_filter_id.artist_uuid
      WHERE pa_filter_id.podcast_id = p.id
        AND pa_filter_id.artist_uuid = ${param}::uuid
        AND a_filter_id.created_at <= now()
    )`);
  }
  const playlistId = parseOptionalUuidParam(url, "playlist_id");
  if (playlistId !== null) {
    const param = addParam2(values, playlistId);
    clauses.push(`EXISTS (
      SELECT 1
      FROM admin_playlist_items api_filter
      JOIN playlists pl_filter ON pl_filter.id = api_filter.playlist_id
      WHERE api_filter.playlist_id = ${param}::uuid
        AND api_filter.podcast_id = p.id
        AND pl_filter.created_at <= now()
    )`);
  }
  const podcastIds = parseUuidCsvParam(url, "podcast_ids");
  if (podcastIds !== null && podcastIds.length > 0) {
    const param = addParam2(values, podcastIds);
    clauses.push(`p.id = ANY(${param}::uuid[])`);
  }
  return clauses;
}
async function listPublicPodcasts(db, url) {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  );
  const orderBy = parseSort(url, {
    created_at: "p.created_at",
    title: "p.title",
    duration: "p.duration"
  });
  const whereValues = [];
  const clauses = buildPublicPodcastWhere(url, whereValues);
  const whereSql = clauses.join(" AND ");
  const orderDirection = orderBy.endsWith(" ASC") ? "ASC" : "DESC";
  let orderSql = `${orderBy}, p.id ${orderDirection}`;
  const search = parseSearch(url);
  if (search !== null) {
    const escapedSearch = search.replace(/[\\%_]/g, (char) => `\\${char}`);
    const exactParam = addParam2(whereValues, search);
    const prefixParam = addParam2(whereValues, `${escapedSearch}%`);
    orderSql = `
      CASE
        WHEN LOWER(p.title) = LOWER(${exactParam}) THEN 0
        WHEN p.title ILIKE ${prefixParam} ESCAPE '' THEN 1
        ELSE 2
      END,
      ${orderBy}, p.id ${orderDirection}`;
  }
  const listValues = [...whereValues];
  const limitParam = addParam2(listValues, pagination.limit);
  const offsetParam = addParam2(listValues, pagination.offset);
  const result = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE ${whereSql}
      ORDER BY ${orderSql}
      LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues
  );
  const items = result.rows.map(mapPublicPodcast);
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM podcasts p
        WHERE ${whereSql}
      `,
      whereValues
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function getPublicPodcast(db, id) {
  const result = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcasts p
      WHERE p.id = $1::uuid
        AND p.created_at <= now()
      LIMIT 1
    `,
    [id]
  );
  const row = result.rows[0];
  return row ? mapPublicPodcast(row) : null;
}
async function listPublicArtists(db, url) {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  );
  const rowsResult = await db.query(
    `
      SELECT
        a.uuid::text AS uuid,
        a.name,
        a.description,
        a.image_url,
        a.created_at
      FROM artists a
      WHERE a.created_at <= now()
      ORDER BY a.name ASC, a.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  const podcastsByArtist = /* @__PURE__ */ new Map();
  const artistIds = rows.map(
    (row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
  ).filter(Boolean);
  if (artistIds.length > 0) {
    const podcastResult = await db.query(
      `
        SELECT
          pa.artist_uuid::text AS relation_uuid,
          pa.artist_uuid::text AS artist_uuid,
          ${PUBLIC_PODCAST_SELECT_COLUMNS}
        FROM podcast_artists pa
        JOIN podcasts p ON p.id = pa.podcast_id
        JOIN artists a ON a.uuid = pa.artist_uuid
        WHERE pa.artist_uuid = ANY($1::uuid[])
          AND p.created_at <= now()
          AND a.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [artistIds]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.artist_uuid ?? "");
      if (!key) continue;
      const list = podcastsByArtist.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByArtist.set(key, [podcast]);
      }
    }
  }
  const playlistCounts = await fetchArtistPlaylistCounts(db, artistIds);
  const items = rows.map((row) => {
    const base = mapPublicTaxonomy(
      row,
      podcastsByArtist.get(String(row.uuid ?? "")) ?? []
    );
    return {
      ...base,
      playlist_count: playlistCounts.get(String(row.uuid ?? "")) ?? 0
    };
  });
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      "SELECT count(*)::int AS count FROM artists a WHERE a.created_at <= now()"
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function getPublicArtist(db, uuid) {
  const artistResult = await db.query(
    `
      SELECT
        a.uuid::text AS uuid,
        a.name,
        a.description,
        a.image_url,
        a.created_at
      FROM artists a
      WHERE a.uuid = $1::uuid
        AND a.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  );
  const row = artistResult.rows[0];
  if (!row) return null;
  const podcastResult = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.artist_uuid = $1::uuid
        AND p.created_at <= now()
        AND a.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  );
  const playlistCounts = await fetchArtistPlaylistCounts(db, [uuid]);
  const base = mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast));
  return { ...base, playlist_count: playlistCounts.get(uuid) ?? 0 };
}
async function listPublicCategories(db, url) {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  );
  const rowsResult = await db.query(
    `
      SELECT
        c.uuid::text AS uuid,
        c.name,
        c.description,
        c.image_url,
        c.created_at
      FROM categories c
      WHERE c.created_at <= now()
      ORDER BY c.name ASC, c.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  const podcastsByCategory = /* @__PURE__ */ new Map();
  const categoryIds = rows.map(
    (row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
  ).filter(Boolean);
  if (categoryIds.length > 0) {
    const podcastResult = await db.query(
      `
        SELECT
          pc.category_uuid::text AS relation_uuid,
          pc.category_uuid::text AS category_uuid,
          ${PUBLIC_PODCAST_SELECT_COLUMNS}
        FROM podcast_categories pc
        JOIN podcasts p ON p.id = pc.podcast_id
        JOIN categories c ON c.uuid = pc.category_uuid
        WHERE pc.category_uuid = ANY($1::uuid[])
          AND p.created_at <= now()
          AND c.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "");
      if (!key) continue;
      const list = podcastsByCategory.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByCategory.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  );
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      "SELECT count(*)::int AS count FROM categories c WHERE c.created_at <= now()"
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function getPublicCategory(db, uuid) {
  const categoryResult = await db.query(
    `
      SELECT
        c.uuid::text AS uuid,
        c.name,
        c.description,
        c.image_url,
        c.created_at
      FROM categories c
      WHERE c.uuid = $1::uuid
        AND c.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  );
  const row = categoryResult.rows[0];
  if (!row) return null;
  const podcastResult = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = $1::uuid
        AND p.created_at <= now()
        AND c.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  );
  return mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast));
}
async function listPublicPlatforms(db, url) {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  );
  const rowsResult = await db.query(
    `
      SELECT
        pf.uuid::text AS uuid,
        pf.name,
        pf.description,
        pf.image_url,
        pf.created_at
      FROM platforms pf
      WHERE pf.created_at <= now()
      ORDER BY pf.name ASC, pf.uuid ASC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  const podcastsByPlatform = /* @__PURE__ */ new Map();
  const platformIds = rows.map(
    (row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
  ).filter(Boolean);
  if (platformIds.length > 0) {
    const podcastResult = await db.query(
      `
        SELECT
          pp.platform_id::text AS relation_uuid,
          pp.platform_id::text AS platform_id,
          ${PUBLIC_PODCAST_SELECT_COLUMNS}
        FROM podcast_platforms pp
        JOIN podcasts p ON p.id = pp.podcast_id
        JOIN platforms pf ON pf.uuid = pp.platform_id
        WHERE pp.platform_id = ANY($1::uuid[])
          AND p.created_at <= now()
          AND pf.created_at <= now()
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [platformIds]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.platform_id ?? "");
      if (!key) continue;
      const list = podcastsByPlatform.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByPlatform.set(key, [podcast]);
      }
    }
  }
  const playlistCounts = await fetchPlatformPlaylistCounts(db, platformIds);
  const items = rows.map((row) => {
    const base = mapPublicTaxonomy(
      row,
      podcastsByPlatform.get(String(row.uuid ?? "")) ?? []
    );
    return {
      ...base,
      playlist_count: playlistCounts.get(String(row.uuid ?? "")) ?? 0
    };
  });
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      "SELECT count(*)::int AS count FROM platforms pf WHERE pf.created_at <= now()"
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function getPublicPlatform(db, uuid) {
  const platformResult = await db.query(
    `
      SELECT
        pf.uuid::text AS uuid,
        pf.name,
        pf.description,
        pf.image_url,
        pf.created_at
      FROM platforms pf
      WHERE pf.uuid = $1::uuid
        AND pf.created_at <= now()
      LIMIT 1
    `,
    [uuid]
  );
  const row = platformResult.rows[0];
  if (!row) return null;
  const podcastResult = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.platform_id = $1::uuid
        AND p.created_at <= now()
        AND pf.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
    `,
    [uuid]
  );
  const playlistCounts = await fetchPlatformPlaylistCounts(db, [uuid]);
  const base = mapPublicTaxonomy(row, podcastResult.rows.map(mapPublicPodcast));
  return { ...base, playlist_count: playlistCounts.get(uuid) ?? 0 };
}
async function listPublicPlaylists(db, url) {
  const pagination = parsePagination(
    url,
    PUBLIC_DEFAULT_LIMIT,
    PUBLIC_MAX_LIMIT
  );
  const rowsResult = await db.query(
    `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      WHERE pl.created_at <= now()
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $1 OFFSET $2
    `,
    [pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  const podcastsByPlaylist = /* @__PURE__ */ new Map();
  const playlistIds = rows.map((row) => typeof row.id === "string" ? row.id : String(row.id ?? "")).filter(Boolean);
  if (playlistIds.length > 0) {
    const itemResult = await db.query(
      `
        SELECT
          api.playlist_id::text AS relation_uuid,
          api.playlist_id::text AS playlist_id,
          api.sort_order,
          ${PUBLIC_PODCAST_SELECT_COLUMNS}
        FROM admin_playlist_items api
        JOIN playlists pl ON pl.id = api.playlist_id
        JOIN podcasts p ON p.id = api.podcast_id
        WHERE api.playlist_id = ANY($1::uuid[])
          AND pl.created_at <= now()
          AND p.created_at <= now()
        ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
      `,
      [playlistIds]
    );
    for (const row of itemResult.rows) {
      const key = String(row.relation_uuid ?? row.playlist_id ?? "");
      if (!key) continue;
      const list = podcastsByPlaylist.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByPlaylist.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  );
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      "SELECT count(*)::int AS count FROM playlists pl WHERE pl.created_at <= now()"
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function getPublicPlaylist(db, id) {
  const playlistResult = await db.query(
    `
      SELECT
        pl.id::text AS id,

        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at
      FROM playlists pl
      WHERE pl.id = $1::uuid
        AND pl.created_at <= now()
      LIMIT 1
    `,
    [id]
  );
  const row = playlistResult.rows[0];
  if (!row) return null;
  const itemResult = await db.query(
    `
      SELECT
        api.sort_order,
        ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM admin_playlist_items api
      JOIN playlists pl ON pl.id = api.playlist_id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE api.playlist_id = $1::uuid
        AND pl.created_at <= now()
        AND p.created_at <= now()
      ORDER BY api.sort_order ASC, api.id ASC
    `,
    [id]
  );
  return mapPublicPlaylist(row, itemResult.rows.map(mapPublicPodcast));
}
async function listPublicPlatformArtists(db, platformId) {
  const result = await db.query(
    `SELECT
      a.uuid::text AS uuid,
      a.name,
      a.description,
      a.image_url,
      a.created_at,
      count(DISTINCT pa.podcast_id)::int AS podcast_count
    FROM artists a
    JOIN podcast_artists pa ON pa.artist_uuid = a.uuid
    JOIN podcasts p ON p.id = pa.podcast_id
    WHERE p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_platforms pp
        WHERE pp.podcast_id = p.id
          AND pp.platform_id = $1::uuid
      )
    GROUP BY a.uuid, a.name, a.description, a.image_url, a.created_at
    ORDER BY a.name ASC, a.uuid ASC
    `,
    [platformId]
  );
  const rows = result.rows;
  const podcastsByArtist = /* @__PURE__ */ new Map();
  const artistIds = rows.map((row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")).filter(Boolean);
  if (artistIds.length > 0) {
    const podcastResult = await db.query(
      `SELECT
        pa.artist_uuid::text AS relation_uuid,
        pa.artist_uuid::text AS artist_uuid,
        ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      WHERE pa.artist_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [artistIds]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.artist_uuid ?? "");
      if (!key) continue;
      const list = podcastsByArtist.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByArtist.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicTaxonomy(row, podcastsByArtist.get(String(row.uuid ?? "")) ?? [])
  );
  let count = items.length;
  return { items, count, paginated: false };
}
async function listPublicPlatformPodcasts(db, platformId, url) {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT);
  const rowsResult = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      JOIN platforms pf ON pf.uuid = pp.platform_id
      WHERE pp.platform_id = $1::uuid
        AND p.created_at <= now()
        AND pf.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $2 OFFSET $3
    `,
    [platformId, pagination.limit, pagination.offset]
  );
  const items = rowsResult.rows.map(mapPublicPodcast);
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM podcast_platforms pp
        JOIN podcasts p ON p.id = pp.podcast_id
        JOIN platforms pf ON pf.uuid = pp.platform_id
        WHERE pp.platform_id = $1::uuid
          AND p.created_at <= now()
          AND pf.created_at <= now()
      `,
      [platformId]
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function listPublicPlatformCategories(db, platformId) {
  const result = await db.query(
    `SELECT
      c.uuid::text AS uuid,
      c.name,
      c.description,
      c.image_url,
      c.created_at
    FROM categories c
    JOIN podcast_categories pc ON pc.category_uuid = c.uuid
    JOIN podcasts p ON p.id = pc.podcast_id
    WHERE c.created_at <= now()
      AND p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_platforms pp
        WHERE pp.podcast_id = p.id
          AND pp.platform_id = $1::uuid
      )
    GROUP BY c.uuid, c.name, c.description, c.image_url, c.created_at
    ORDER BY c.name ASC, c.uuid ASC
    `,
    [platformId]
  );
  const rows = result.rows;
  const podcastsByCategory = /* @__PURE__ */ new Map();
  const categoryIds = rows.map(
    (row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
  ).filter(Boolean);
  if (categoryIds.length > 0) {
    const podcastResult = await db.query(
      `SELECT
        pc.category_uuid::text AS relation_uuid,
        pc.category_uuid::text AS category_uuid,
        ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
        AND c.created_at <= now()
        AND EXISTS (
          SELECT 1
          FROM podcast_platforms pp
          WHERE pp.podcast_id = p.id
            AND pp.platform_id = $2::uuid
        )
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds, platformId]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "");
      if (!key) continue;
      const list = podcastsByCategory.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByCategory.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  );
  return { items, count: items.length, paginated: false };
}
async function listPublicPlatformPlaylists(db, platformId, url) {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT);
  const exclusive = parseStringParam(url, "mode") !== "any";
  const includeItems = parseStringParam(url, "include_items") !== "false";
  const platformClause = exclusive ? `
        AND NOT EXISTS (
          SELECT 1
          FROM admin_playlist_items api_other
          JOIN podcasts p_other ON p_other.id = api_other.podcast_id
          WHERE api_other.playlist_id = pl.id
            AND p_other.created_at <= now()
            AND NOT EXISTS (
              SELECT 1
              FROM podcast_platforms pp_other
              WHERE pp_other.podcast_id = api_other.podcast_id
                AND pp_other.platform_id = $1::uuid
            )
        )` : `
        AND EXISTS (
          SELECT 1
          FROM podcast_platforms pp
          WHERE pp.podcast_id = api.podcast_id
            AND pp.platform_id = $1::uuid
        )`;
  const baseQuery = `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at,
        count(DISTINCT api.podcast_id)::int AS audio_count
      FROM playlists pl
      JOIN admin_playlist_items api ON api.playlist_id = pl.id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE pl.created_at <= now()
        AND p.created_at <= now()${platformClause}
      GROUP BY pl.id, pl.name, pl.description, pl.cover_art, pl.created_at
      HAVING count(DISTINCT api.podcast_id) > 0`;
  const rowsResult = await db.query(
    `${baseQuery}
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $2 OFFSET $3`,
    [platformId, pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  let count = rows.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      `SELECT count(*)::int AS count FROM (${baseQuery}) AS platform_playlists`,
      [platformId]
    );
    count = resultCount(countResult.rows, rows.length);
  }
  const podcastsByPlaylist = /* @__PURE__ */ new Map();
  if (includeItems) {
    const playlistIds = rows.map((row) => typeof row.id === "string" ? row.id : String(row.id ?? "")).filter(Boolean);
    if (playlistIds.length > 0) {
      const itemResult = await db.query(
        `
          SELECT
            api.playlist_id::text AS relation_uuid,
            api.playlist_id::text AS playlist_id,
            api.sort_order,
            ${PUBLIC_PODCAST_SELECT_COLUMNS}
          FROM admin_playlist_items api
          JOIN playlists pl ON pl.id = api.playlist_id
          JOIN podcasts p ON p.id = api.podcast_id
          WHERE api.playlist_id = ANY($1::uuid[])
            AND pl.created_at <= now()
            AND p.created_at <= now()
          ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
        `,
        [playlistIds]
      );
      for (const row of itemResult.rows) {
        const key = String(row.relation_uuid ?? row.playlist_id ?? "");
        if (!key) continue;
        const list = podcastsByPlaylist.get(key);
        const podcast = mapPublicPodcast(row);
        if (list) {
          list.push(podcast);
        } else {
          podcastsByPlaylist.set(key, [podcast]);
        }
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  );
  return { items, count, paginated: pagination.paginated };
}
async function listPublicArtistPodcasts(db, artistId, url) {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT);
  const rowsResult = await db.query(
    `
      SELECT ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_artists pa
      JOIN podcasts p ON p.id = pa.podcast_id
      JOIN artists a ON a.uuid = pa.artist_uuid
      WHERE pa.artist_uuid = $1::uuid
        AND p.created_at <= now()
        AND a.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT $2 OFFSET $3
    `,
    [artistId, pagination.limit, pagination.offset]
  );
  const items = rowsResult.rows.map(mapPublicPodcast);
  let count = items.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      `
        SELECT count(*)::int AS count
        FROM podcast_artists pa
        JOIN podcasts p ON p.id = pa.podcast_id
        JOIN artists a ON a.uuid = pa.artist_uuid
        WHERE pa.artist_uuid = $1::uuid
          AND p.created_at <= now()
          AND a.created_at <= now()
      `,
      [artistId]
    );
    count = resultCount(countResult.rows, items.length);
  }
  return { items, count, paginated: pagination.paginated };
}
async function listPublicArtistCategories(db, artistId) {
  const result = await db.query(
    `SELECT
      c.uuid::text AS uuid,
      c.name,
      c.description,
      c.image_url,
      c.created_at
    FROM categories c
    JOIN podcast_categories pc ON pc.category_uuid = c.uuid
    JOIN podcasts p ON p.id = pc.podcast_id
    WHERE c.created_at <= now()
      AND p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_artists pa
        WHERE pa.podcast_id = p.id
          AND pa.artist_uuid = $1::uuid
      )
    GROUP BY c.uuid, c.name, c.description, c.image_url, c.created_at
    ORDER BY c.name ASC, c.uuid ASC
    `,
    [artistId]
  );
  const rows = result.rows;
  const podcastsByCategory = /* @__PURE__ */ new Map();
  const categoryIds = rows.map(
    (row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")
  ).filter(Boolean);
  if (categoryIds.length > 0) {
    const podcastResult = await db.query(
      `SELECT
        pc.category_uuid::text AS relation_uuid,
        pc.category_uuid::text AS category_uuid,
        ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_categories pc
      JOIN podcasts p ON p.id = pc.podcast_id
      JOIN categories c ON c.uuid = pc.category_uuid
      WHERE pc.category_uuid = ANY($1::uuid[])
        AND p.created_at <= now()
        AND c.created_at <= now()
        AND EXISTS (
          SELECT 1
          FROM podcast_artists pa
          WHERE pa.podcast_id = p.id
            AND pa.artist_uuid = $2::uuid
        )
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [categoryIds, artistId]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.category_uuid ?? "");
      if (!key) continue;
      const list = podcastsByCategory.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByCategory.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicTaxonomy(row, podcastsByCategory.get(String(row.uuid ?? "")) ?? [])
  );
  return { items, count: items.length, paginated: false };
}
async function listPublicArtistPlatforms(db, artistId) {
  const result = await db.query(
    `SELECT
      pf.uuid::text AS uuid,
      pf.name,
      pf.description,
      pf.image_url,
      pf.created_at,
      count(DISTINCT pp.podcast_id)::int AS podcast_count
    FROM platforms pf
    JOIN podcast_platforms pp ON pp.platform_id = pf.uuid
    JOIN podcasts p ON p.id = pp.podcast_id
    WHERE p.created_at <= now()
      AND EXISTS (
        SELECT 1
        FROM podcast_artists pa
        WHERE pa.podcast_id = p.id
          AND pa.artist_uuid = $1::uuid
      )
    GROUP BY pf.uuid, pf.name, pf.description, pf.image_url, pf.created_at
    ORDER BY pf.name ASC, pf.uuid ASC
    `,
    [artistId]
  );
  const rows = result.rows;
  const podcastsByPlatform = /* @__PURE__ */ new Map();
  const platformIds = rows.map((row) => typeof row.uuid === "string" ? row.uuid : String(row.uuid ?? "")).filter(Boolean);
  if (platformIds.length > 0) {
    const podcastResult = await db.query(
      `SELECT
        pp.platform_id::text AS relation_uuid,
        pp.platform_id::text AS platform_id,
        ${PUBLIC_PODCAST_SELECT_COLUMNS}
      FROM podcast_platforms pp
      JOIN podcasts p ON p.id = pp.podcast_id
      WHERE pp.platform_id = ANY($1::uuid[])
        AND p.created_at <= now()
      ORDER BY p.created_at DESC, p.id DESC
      `,
      [platformIds]
    );
    for (const row of podcastResult.rows) {
      const key = String(row.relation_uuid ?? row.platform_id ?? "");
      if (!key) continue;
      const list = podcastsByPlatform.get(key);
      const podcast = mapPublicPodcast(row);
      if (list) {
        list.push(podcast);
      } else {
        podcastsByPlatform.set(key, [podcast]);
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicTaxonomy(row, podcastsByPlatform.get(String(row.uuid ?? "")) ?? [])
  );
  let count = items.length;
  return { items, count, paginated: false };
}
async function listPublicArtistPlaylists(db, artistId, url) {
  const pagination = parsePagination(url, PUBLIC_DEFAULT_LIMIT, PUBLIC_MAX_LIMIT);
  const exclusive = parseStringParam(url, "mode") !== "any";
  const includeItems = parseStringParam(url, "include_items") !== "false";
  const artistClause = exclusive ? `
        AND NOT EXISTS (
          SELECT 1
          FROM admin_playlist_items api_other
          JOIN podcasts p_other ON p_other.id = api_other.podcast_id
          WHERE api_other.playlist_id = pl.id
            AND p_other.created_at <= now()
            AND NOT EXISTS (
              SELECT 1
              FROM podcast_artists pa_other
              WHERE pa_other.podcast_id = api_other.podcast_id
                AND pa_other.artist_uuid = $1::uuid
            )
        )` : `
        AND EXISTS (
          SELECT 1
          FROM podcast_artists pa
          WHERE pa.podcast_id = api.podcast_id
            AND pa.artist_uuid = $1::uuid
        )`;
  const baseQuery = `
      SELECT
        pl.id::text AS id,
        pl.name,
        pl.description,
        pl.cover_art,
        pl.created_at,
        count(DISTINCT api.podcast_id)::int AS audio_count
      FROM playlists pl
      JOIN admin_playlist_items api ON api.playlist_id = pl.id
      JOIN podcasts p ON p.id = api.podcast_id
      WHERE pl.created_at <= now()
        AND p.created_at <= now()${artistClause}
      GROUP BY pl.id, pl.name, pl.description, pl.cover_art, pl.created_at
      HAVING count(DISTINCT api.podcast_id) > 0`;
  const rowsResult = await db.query(
    `${baseQuery}
      ORDER BY pl.created_at DESC, pl.id DESC
      LIMIT $2 OFFSET $3`,
    [artistId, pagination.limit, pagination.offset]
  );
  const rows = rowsResult.rows;
  let count = rows.length;
  if (pagination.paginated) {
    const countResult = await db.query(
      `SELECT count(*)::int AS count FROM (${baseQuery}) AS artist_playlists`,
      [artistId]
    );
    count = resultCount(countResult.rows, rows.length);
  }
  const podcastsByPlaylist = /* @__PURE__ */ new Map();
  if (includeItems) {
    const playlistIds = rows.map((row) => typeof row.id === "string" ? row.id : String(row.id ?? "")).filter(Boolean);
    if (playlistIds.length > 0) {
      const itemResult = await db.query(
        `
          SELECT
            api.playlist_id::text AS relation_uuid,
            api.playlist_id::text AS playlist_id,
            api.sort_order,
            ${PUBLIC_PODCAST_SELECT_COLUMNS}
          FROM admin_playlist_items api
          JOIN playlists pl ON pl.id = api.playlist_id
          JOIN podcasts p ON p.id = api.podcast_id
          WHERE api.playlist_id = ANY($1::uuid[])
            AND pl.created_at <= now()
            AND p.created_at <= now()
          ORDER BY api.playlist_id ASC, api.sort_order ASC, api.id ASC
        `,
        [playlistIds]
      );
      for (const row of itemResult.rows) {
        const key = String(row.relation_uuid ?? row.playlist_id ?? "");
        if (!key) continue;
        const list = podcastsByPlaylist.get(key);
        const podcast = mapPublicPodcast(row);
        if (list) {
          list.push(podcast);
        } else {
          podcastsByPlaylist.set(key, [podcast]);
        }
      }
    }
  }
  const items = rows.map(
    (row) => mapPublicPlaylist(row, podcastsByPlaylist.get(String(row.id ?? "")) ?? [])
  );
  return { items, count, paginated: pagination.paginated };
}
var PLATFORM_SUBRESOURCES = /* @__PURE__ */ new Set([
  "artists",
  "podcasts",
  "categories",
  "playlists"
]);
var ARTIST_SUBRESOURCES = /* @__PURE__ */ new Set([
  "podcasts",
  "categories",
  "platforms",
  "playlists"
]);
async function resolvePlatformId(db, id) {
  if (isUuid(id)) {
    const result2 = await db.query(
      "SELECT uuid::text AS uuid FROM platforms pf WHERE pf.uuid = $1::uuid AND pf.created_at <= now() LIMIT 1",
      [id]
    );
    return result2.rows[0] ? id : null;
  }
  const result = await db.query(
    "SELECT uuid::text AS uuid FROM platforms pf WHERE lower(pf.name) = lower($1) AND pf.created_at <= now() ORDER BY pf.created_at ASC, pf.uuid ASC LIMIT 1",
    [id]
  );
  return result.rows[0] ? String(result.rows[0].uuid) : null;
}
async function resolveArtistId(db, id) {
  if (isUuid(id)) {
    const result2 = await db.query(
      "SELECT uuid::text AS uuid FROM artists a WHERE a.uuid = $1::uuid AND a.created_at <= now() LIMIT 1",
      [id]
    );
    return result2.rows[0] ? id : null;
  }
  const result = await db.query(
    "SELECT uuid::text AS uuid FROM artists a WHERE lower(a.name) = lower($1) AND a.created_at <= now() ORDER BY a.created_at ASC, a.uuid ASC LIMIT 1",
    [id]
  );
  return result.rows[0] ? String(result.rows[0].uuid) : null;
}
function validatePublicPath(segments) {
  const resource = segments[2];
  if (resource !== "podcasts" && resource !== "artists" && resource !== "categories" && resource !== "platforms" && resource !== "playlists") {
    throw new ApiError(404, "not_found");
  }
  if (segments.length === 3) return { resource, id: null, sub: null };
  if (segments.length === 4) {
    const id = segments[3];
    if (!isUuid(id)) throw new ApiError(400, "invalid_id");
    return { resource, id, sub: null };
  }
  if (segments.length === 5 && (resource === "platforms" || resource === "artists")) {
    const id = segments[3];
    if (id === "") throw new ApiError(404, "not_found");
    const sub = segments[4];
    const subresources = resource === "platforms" ? PLATFORM_SUBRESOURCES : ARTIST_SUBRESOURCES;
    if (!subresources.has(sub)) throw new ApiError(404, "not_found");
    return { resource, id, sub };
  }
  throw new ApiError(404, "not_found");
}
async function handlePublicRequest(request, appOrigin, db) {
  try {
    const url = new URL(request.url);
    const segments = decodePathSegments(url.pathname);
    if (segments[0] !== "api" || segments[1] !== "public") {
      throw new ApiError(404, "not_found");
    }
    const { resource, id, sub } = validatePublicPath(segments);
    if (request.method !== "GET") {
      return methodNotAllowed(request, appOrigin, "GET, OPTIONS");
    }
    if (resource === "podcasts") {
      if (id === null) {
        return listResponse2(
          request,
          appOrigin,
          "podcasts",
          await listPublicPodcasts(db, url)
        );
      }
      const podcast = await getPublicPodcast(db, id);
      if (!podcast) throw new ApiError(404, "not_found");
      return publicJsonResponse(request, appOrigin, podcast, 200);
    }
    if (resource === "artists") {
      if (id === null) {
        return listResponse2(
          request,
          appOrigin,
          "artists",
          await listPublicArtists(db, url)
        );
      }
      if (sub !== null) {
        const artistId = await resolveArtistId(db, id);
        if (!artistId) throw new ApiError(404, "not_found");
        if (sub === "podcasts") {
          return listResponse2(
            request,
            appOrigin,
            "podcasts",
            await listPublicArtistPodcasts(db, artistId, url)
          );
        }
        if (sub === "categories") {
          return listResponse2(
            request,
            appOrigin,
            "categories",
            await listPublicArtistCategories(db, artistId)
          );
        }
        if (sub === "platforms") {
          return listResponse2(
            request,
            appOrigin,
            "platforms",
            await listPublicArtistPlatforms(db, artistId)
          );
        }
        return listResponse2(
          request,
          appOrigin,
          "playlists",
          await listPublicArtistPlaylists(db, artistId, url)
        );
      }
      const artist = await getPublicArtist(db, id);
      if (!artist) throw new ApiError(404, "not_found");
      return publicJsonResponse(request, appOrigin, artist, 200);
    }
    if (resource === "categories") {
      if (id === null) {
        return listResponse2(
          request,
          appOrigin,
          "categories",
          await listPublicCategories(db, url)
        );
      }
      const category = await getPublicCategory(db, id);
      if (!category) throw new ApiError(404, "not_found");
      return publicJsonResponse(request, appOrigin, category, 200);
    }
    if (resource === "platforms") {
      if (id === null) {
        return listResponse2(
          request,
          appOrigin,
          "platforms",
          await listPublicPlatforms(db, url)
        );
      }
      if (sub !== null) {
        const platformId = await resolvePlatformId(db, id);
        if (!platformId) throw new ApiError(404, "not_found");
        if (sub === "artists") {
          return listResponse2(
            request,
            appOrigin,
            "artists",
            await listPublicPlatformArtists(db, platformId)
          );
        }
        if (sub === "podcasts") {
          return listResponse2(
            request,
            appOrigin,
            "podcasts",
            await listPublicPlatformPodcasts(db, platformId, url)
          );
        }
        if (sub === "categories") {
          return listResponse2(
            request,
            appOrigin,
            "categories",
            await listPublicPlatformCategories(db, platformId)
          );
        }
        return listResponse2(
          request,
          appOrigin,
          "playlists",
          await listPublicPlatformPlaylists(db, platformId, url)
        );
      }
      const platform = await getPublicPlatform(db, id);
      if (!platform) throw new ApiError(404, "not_found");
      return publicJsonResponse(request, appOrigin, platform, 200);
    }
    if (id === null) {
      return listResponse2(
        request,
        appOrigin,
        "playlists",
        await listPublicPlaylists(db, url)
      );
    }
    const playlist = await getPublicPlaylist(db, id);
    if (!playlist) throw new ApiError(404, "not_found");
    return publicJsonResponse(request, appOrigin, playlist, 200);
  } catch (error) {
    return apiErrorResponse(request, appOrigin, error, "public_api_failed");
  }
}
async function handleHealthRequest(request, appOrigin, db) {
  if (request.method !== "GET") {
    return methodNotAllowed(request, appOrigin, "GET, OPTIONS");
  }
  try {
    await db.query("SELECT 1 AS ok");
    return jsonResponse(request, appOrigin, { status: "ok" }, 200);
  } catch (error) {
    logAuthEvent("health_check_failed", { code: safeErrorCode(error) });
    return jsonResponse(request, appOrigin, { status: "unavailable" }, 503);
  }
}

// functions/auth/oauth.ts
var import_node_process7 = __toESM(require("node:process"));
var TOKEN_EXCHANGE_TIMEOUT_MS = 1e4;
var MAX_AUTH_CODE_LENGTH = 8192;
var MAX_STATE_LENGTH = 4096;
var MAX_LOGIN_COOKIE_LENGTH = 4096;
var MAX_PROVIDER_ERROR_BODY_LENGTH = 8192;
var AUTH_CODE_PATTERN = /^[0-9a-f]{64}$/;
var UUID_PATTERN2 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var PKCE_VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/;
var PROVIDER_ERROR_CODE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseHttpsAvatarUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || !parsed.hostname) return null;
  } catch {
    return null;
  }
  return trimmed;
}
function extractProfile(payload) {
  if (!isRecord(payload)) return null;
  const user = payload.user;
  if (!isRecord(user)) return null;
  if (typeof user.id !== "string" || !UUID_PATTERN2.test(user.id)) return null;
  if (typeof user.email !== "string") return null;
  const email = user.email.trim();
  if (!email || email.length > 320) return null;
  if (typeof user.name !== "string") return null;
  const name = user.name.trim().slice(0, 512);
  return {
    subject: user.id,
    email,
    displayName: name || email,
    avatarUrl: parseHttpsAvatarUrl(user.avatar)
  };
}
function encodeLoginCookie(payload) {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}
function decodeLoginCookie(raw) {
  if (!raw || raw.length > MAX_LOGIN_COOKIE_LENGTH) return null;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { state, code_verifier: codeVerifier, return_to: returnTo } = parsed;
  if (typeof state !== "string" || state.length === 0 || state.length > MAX_STATE_LENGTH) {
    return null;
  }
  if (typeof codeVerifier !== "string" || !PKCE_VERIFIER_PATTERN.test(codeVerifier)) {
    return null;
  }
  if (typeof returnTo !== "string" || returnTo.length === 0 || returnTo.length > 2048) {
    return null;
  }
  return { state, code_verifier: codeVerifier, return_to: returnTo };
}
async function exchangeAuthorizationCode(config, code, codeVerifier, fetchImpl) {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    TOKEN_EXCHANGE_TIMEOUT_MS
  );
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: config.mnrClientId,
    client_secret: config.mnrClientSecret,
    redirect_uri: config.mnrRedirectUri,
    code_verifier: codeVerifier
  });
  let payload;
  try {
    let response;
    try {
      response = await fetchImpl(`${config.mnrIdUrl}/api/oauth/token`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json"
        },
        body: form.toString(),
        redirect: "error",
        signal: controller.signal
      });
    } catch {
      logAuthEvent("mnr_token_exchange_failed", { reason: "network" });
      return null;
    }
    if (!response.ok) {
      let errorCode2 = null;
      try {
        const text = await response.text();
        if (text.length <= MAX_PROVIDER_ERROR_BODY_LENGTH) {
          const parsed = JSON.parse(text);
          if (isRecord(parsed) && typeof parsed.error === "string" && PROVIDER_ERROR_CODE_PATTERN.test(parsed.error)) {
            errorCode2 = parsed.error;
          }
        }
      } catch {
      }
      logAuthEvent("mnr_token_exchange_failed", {
        status: response.status,
        error: errorCode2
      });
      return null;
    }
    try {
      payload = await response.json();
    } catch {
      logAuthEvent("mnr_token_exchange_failed", { reason: "invalid_json" });
      return null;
    }
  } finally {
    clearTimeout(timeout);
  }
  const profile = extractProfile(payload);
  if (!profile) {
    logAuthEvent("mnr_token_exchange_failed", { reason: "invalid_profile" });
    return null;
  }
  return profile;
}
var ERROR_MESSAGES = {
  invalid_callback: {
    title: "Sign-in failed",
    message: "The sign-in response was not valid."
  },
  invalid_state: {
    title: "Sign-in expired",
    message: "Your sign-in session expired or was not recognized."
  },
  access_denied: {
    title: "Sign-in cancelled",
    message: "Sign-in was cancelled. You can try again."
  },
  token_exchange_failed: {
    title: "Sign-in failed",
    message: "Sign-in with MNR ID could not be completed."
  },
  account_disabled: {
    title: "Account disabled",
    message: "This account is disabled."
  },
  oauth_error: {
    title: "Sign-in failed",
    message: "Sign-in could not be completed."
  }
};
function errorPageResponse(code, status, extraHeaders) {
  const entry = ERROR_MESSAGES[code] ?? ERROR_MESSAGES.oauth_error;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${entry.title}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f5f5f5;color:#1a1a1a}
main{max-width:22rem;margin:1rem;padding:1.5rem;text-align:center;background:#fff;border:1px solid #ddd;border-radius:8px}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{margin:0 0 1rem;color:#444}
a{display:inline-block;padding:.5rem 1rem;border-radius:6px;background:#1a1a1a;color:#fff;text-decoration:none}
</style>
</head>
<body>
<main>
<h1>${entry.title}</h1>
<p>${entry.message}</p>
<a href="/api/auth/mnr/start">Try again</a>
</main>
</body>
</html>`;
  const headers = new Headers(extraHeaders);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(html, { status, headers });
}
async function handleStart(request, config, env = import_node_process7.default.env) {
  const url = new URL(request.url);
  const returnTo = normalizeReturnTo(
    url.searchParams.get("return_to"),
    config.appOrigin
  );
  if (returnTo === null) {
    return jsonResponse(
      request,
      config.appOrigin,
      { error: "invalid_return_to" },
      400
    );
  }
  const state = randomToken();
  const { verifier, challenge } = createPkcePair();
  const cookieName = getLoginCookieName(config.appOrigin, env);
  const secure = isSecureLoginCookie(config.appOrigin, env);
  const loginCookie = serializeLoginCookie(
    cookieName,
    encodeLoginCookie({
      state,
      code_verifier: verifier,
      return_to: returnTo
    }),
    secure
  );
  const authorizeUrl = new URL(`${config.mnrIdUrl}/auth/authorize`);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", config.mnrClientId);
  authorizeUrl.searchParams.set("redirect_uri", config.mnrRedirectUri);
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", challenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");
  return redirectResponse(
    request,
    config.appOrigin,
    authorizeUrl.toString(),
    302,
    { "Set-Cookie": loginCookie }
  );
}
async function handleCallback(request, config, db, fetchImpl = fetch, env = import_node_process7.default.env) {
  const url = new URL(request.url);
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const loginCookieName = getLoginCookieName(config.appOrigin, env);
  const loginCookieSecure = isSecureLoginCookie(config.appOrigin, env);
  const loginCookie = decodeLoginCookie(cookies.get(loginCookieName) ?? null);
  const clearLoginCookie = serializeClearedLoginCookie(
    loginCookieName,
    loginCookieSecure
  );
  const withClear = (extra) => {
    const headers2 = new Headers(extra);
    headers2.append("Set-Cookie", clearLoginCookie);
    return headers2;
  };
  const fail = (code2, status) => errorPageResponse(code2, status, withClear());
  const state = url.searchParams.get("state");
  const cookieState = loginCookie?.state ?? null;
  if (!cookieState || !state || state.length > MAX_STATE_LENGTH || !timingSafeEqualString(cookieState, state)) {
    logAuthEvent("oauth_state_rejected");
    return fail("invalid_state", 400);
  }
  const errorParam = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");
  if (errorParam !== null && errorParam.trim() !== "" || errorDescription !== null && errorDescription.trim() !== "") {
    const code2 = errorParam && errorParam.trim() === "access_denied" ? "access_denied" : "oauth_error";
    logAuthEvent("oauth_provider_error", { error: sanitizeErrorCode(code2) });
    return fail(code2, 400);
  }
  const code = url.searchParams.get("code");
  if (!code || code.length > MAX_AUTH_CODE_LENGTH || !AUTH_CODE_PATTERN.test(code)) {
    logAuthEvent("oauth_invalid_callback");
    return fail("invalid_callback", 400);
  }
  if (!loginCookie) {
    logAuthEvent("oauth_state_rejected");
    return fail("invalid_state", 400);
  }
  const profile = await exchangeAuthorizationCode(
    config,
    code,
    loginCookie.code_verifier,
    fetchImpl
  );
  if (!profile) {
    return fail("token_exchange_failed", 502);
  }
  const upserted = await db.query(
    `
      INSERT INTO app_users
        (id, issuer, subject, email, display_name, avatar_url, status, created_at, updated_at)
      VALUES ($1, $2, $3, $4, $5, $6, 'active', now(), now())
      ON CONFLICT (issuer, subject) DO UPDATE
      SET email = EXCLUDED.email,
          display_name = EXCLUDED.display_name,
          avatar_url = EXCLUDED.avatar_url,
          updated_at = now()
      RETURNING id::text AS id, status
    `,
    [
      randomUuid(),
      config.mnrIssuer,
      profile.subject,
      profile.email,
      profile.displayName,
      profile.avatarUrl
    ]
  );
  const user = upserted.rows[0];
  if (!user || user.status !== "active") {
    return fail("account_disabled", 403);
  }
  const membership = await db.query(
    `
      SELECT role
      FROM admin_memberships
      WHERE user_id = $1
        AND active = true
        AND revoked_at IS NULL
        AND (expires_at IS NULL OR expires_at > now())
        AND role IN ('super_admin', 'editor')
      ORDER BY
        CASE WHEN role = 'super_admin' THEN 0 ELSE 1 END,
        created_at ASC
      LIMIT 1
    `,
    [user.id]
  );
  const isAdmin = membership.rows.length > 0;
  const ttlSeconds = isAdmin ? ADMIN_SESSION_TTL_SECONDS : NORMAL_SESSION_TTL_SECONDS;
  const sessionToken = randomToken();
  const sessionHash = sha256(sessionToken);
  await db.query(
    `
      INSERT INTO app_sessions
        (token_hash, user_id, created_at, last_seen_at, expires_at)
      VALUES ($1, $2, now(), now(), now() + ($3::int * interval '1 second'))
    `,
    [sessionHash, user.id, ttlSeconds]
  );
  const cookieName = getSessionCookieName(env);
  const setCookie = serializeSessionCookie(cookieName, sessionToken, ttlSeconds);
  const returnTo = normalizeReturnTo(loginCookie.return_to, config.appOrigin) ?? "/";
  const destination = new URL(returnTo, config.appOrigin);
  if (destination.origin !== config.appOrigin) {
    destination.href = new URL("/", config.appOrigin).toString();
  }
  const headers = new Headers();
  headers.append("Set-Cookie", setCookie);
  headers.append("Set-Cookie", clearLoginCookie);
  return redirectResponse(
    request,
    config.appOrigin,
    destination.toString(),
    302,
    headers
  );
}

// functions/auth/index.ts
function isPathFamily(pathname, base) {
  return pathname === base || pathname.startsWith(`${base}/`);
}
function htmlEscape(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}
function ogFallbackHtml(appOrigin) {
  const title = htmlEscape(appOrigin || "");
  return `<!doctype html><html><head><meta charset="utf-8"><meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content=""><meta property="og:image" content=""><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content=""><meta name="twitter:image" content=""></head><body></body></html>`;
}
function ogPodcastHtml(podcast, appOrigin) {
  const title = htmlEscape(podcast.title);
  const artistPart = htmlEscape(podcast.artist.join(", "));
  const platformPart = htmlEscape(podcast.platforms.join(", "));
  const languagePart = podcast.language ? ` \u2022 ${htmlEscape(podcast.language)}` : "";
  const description = htmlEscape(`${artistPart}${platformPart.length > 0 ? " \u2022 " : ""}${platformPart}${languagePart}`);
  const image = podcast.cover_art || "";
  const url = `${appOrigin}/podcasts/${htmlEscape(podcast.id)}`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta property="og:type" content="music.song"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}"><meta property="og:image" content="${htmlEscape(image)}"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}"><meta name="twitter:description" content="${description}"><meta name="twitter:image" content="${htmlEscape(image)}"></head><body></body></html>`;
}
async function handleOgPodcast(request, appOrigin, db) {
  const url = new URL(request.url);
  const id = url.searchParams.get("id");
  if (!id || !isUuid(id)) {
    return new Response(ogFallbackHtml(appOrigin), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400"
      }
    });
  }
  try {
    const podcast = await getPublicPodcast(db, id);
    if (!podcast) {
      return new Response(ogFallbackHtml(appOrigin), {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400"
        }
      });
    }
    const html = ogPodcastHtml(
      {
        id: podcast.id,
        title: podcast.title,
        cover_art: podcast.cover_art,
        artist: podcast.artist,
        platforms: podcast.platforms,
        language: podcast.language
      },
      appOrigin
    );
    return new Response(html, {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400"
      }
    });
  } catch {
    return new Response(ogFallbackHtml(appOrigin), {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, s-maxage=3600, stale-while-revalidate=86400"
      }
    });
  }
}
async function route(request) {
  let pathname;
  try {
    pathname = new URL(request.url).pathname;
  } catch {
    return jsonResponse(request, null, { error: "bad_request" }, 400);
  }
  let appOrigin = null;
  try {
    if (request.method === "OPTIONS") {
      try {
        appOrigin = loadAppOrigin();
      } catch (error) {
        if (error instanceof ConfigError) {
          logAuthEvent("auth_config_error", { code: error.code });
        }
      }
      return preflightResponse(request, appOrigin);
    }
    if (isPathFamily(pathname, "/api/public")) {
      const config2 = loadPublicApiConfig();
      appOrigin = config2.appOrigin;
      return await handlePublicRequest(
        request,
        config2.appOrigin,
        getPublicPool()
      );
    }
    if (pathname === "/api/og-podcast" || pathname === "/api/og-podcast/") {
      const config2 = loadPublicApiConfig();
      appOrigin = config2.appOrigin;
      return await handleOgPodcast(request, config2.appOrigin, getPublicPool());
    }
    if (isPathFamily(pathname, "/api/admin")) {
      const config2 = loadAdminApiConfig();
      appOrigin = config2.appOrigin;
      return await handleAdminRequest(request, config2.appOrigin, getPool());
    }
    if (pathname === "/api/health" || pathname === "/api/health/") {
      const config2 = loadAdminApiConfig();
      appOrigin = config2.appOrigin;
      return await handleHealthRequest(request, config2.appOrigin, getPool());
    }
    const isAuthRoute = pathname === "/api/auth/mnr/start" || pathname === "/api/auth/mnr/callback" || pathname === "/api/me" || pathname === "/api/auth/logout";
    if (!isAuthRoute) {
      try {
        appOrigin = loadAppOrigin();
      } catch (error) {
        if (error instanceof ConfigError) {
          logAuthEvent("auth_config_error", { code: error.code });
        }
      }
      return jsonResponse(request, appOrigin, { error: "not_found" }, 404);
    }
    const config = loadConfig();
    appOrigin = config.appOrigin;
    switch (pathname) {
      case "/api/auth/mnr/start":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS");
        }
        return await handleStart(request, config);
      case "/api/auth/mnr/callback":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS");
        }
        return await handleCallback(request, config, getPool());
      case "/api/me":
        if (request.method !== "GET") {
          return methodNotAllowed(request, appOrigin, "GET, OPTIONS");
        }
        return await handleMe(request, appOrigin, getPool());
      case "/api/auth/logout":
        if (request.method !== "POST") {
          return methodNotAllowed(request, appOrigin, "POST, OPTIONS");
        }
        return await handleLogout(request, appOrigin, getPool());
      default:
        return jsonResponse(request, appOrigin, { error: "not_found" }, 404);
    }
  } catch (error) {
    if (error instanceof ConfigError) {
      logAuthEvent("auth_config_error", { code: error.code });
      return jsonResponse(
        request,
        appOrigin,
        { error: "server_configuration_error" },
        500
      );
    }
    if (error instanceof AuthError) {
      return jsonResponse(
        request,
        appOrigin,
        { error: error.code },
        error.status
      );
    }
    logAuthEvent("auth_request_failed", { code: safeErrorCode(error) });
    return jsonResponse(request, appOrigin, { error: "internal_error" }, 500);
  }
}

// server/vercel-entry.ts
var HOP_BY_HOP_HEADERS = /* @__PURE__ */ new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade"
]);
var LEGACY_CALLBACK_PATH = "/auth/callback";
var CALLBACK_HANDLER_PATH = "/api/auth/mnr/callback";
function firstHeaderValue(value) {
  const raw = Array.isArray(value) ? value[0] : value;
  const first = raw?.split(",")[0]?.trim();
  return first ? first : void 0;
}
function buildRequestHeaders(req) {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value === void 0) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(key, item);
    } else {
      headers.set(key, value);
    }
  }
  return headers;
}
async function readRequestBody(req) {
  if (req.method === "GET" || req.method === "HEAD") return void 0;
  const pre = req.body;
  if (pre !== void 0) {
    if (Buffer.isBuffer(pre)) return new Uint8Array(pre);
    if (pre instanceof Uint8Array) return new Uint8Array(pre);
    if (pre instanceof ArrayBuffer) return pre;
    if (typeof pre === "string") return pre;
    if (pre instanceof URLSearchParams) return pre;
    try {
      return JSON.stringify(pre);
    } catch {
      return void 0;
    }
  }
  if (req.readableEnded || req.destroyed) return void 0;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return void 0;
  return new Uint8Array(Buffer.concat(chunks));
}
async function sendResponse(req, res, response) {
  res.statusCode = response.status;
  if (response.statusText) res.statusMessage = response.statusText;
  response.headers.forEach((value, key) => {
    const name = key.toLowerCase();
    if (name === "set-cookie" || HOP_BY_HOP_HEADERS.has(name)) return;
    res.setHeader(key, value);
  });
  const headers = response.headers;
  const cookies = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  if (cookies.length > 0) {
    res.setHeader("set-cookie", cookies);
  } else {
    const single = response.headers.get("set-cookie");
    if (single) res.setHeader("set-cookie", single);
  }
  const hasNoBody = response.body === null || req.method === "HEAD" || response.status === 204 || response.status === 205 || response.status === 304;
  if (hasNoBody) {
    res.end();
    return;
  }
  const payload = Buffer.from(await response.arrayBuffer());
  res.end(payload);
}
async function handler(req, res) {
  try {
    const protocol = firstHeaderValue(req.headers["x-forwarded-proto"]) ?? (req.socket.encrypted ? "https" : "http");
    const host = firstHeaderValue(req.headers["x-forwarded-host"]) ?? firstHeaderValue(req.headers.host) ?? "localhost";
    const url = new URL(req.url ?? "/", `${protocol}://${host}`);
    if (url.pathname === LEGACY_CALLBACK_PATH) {
      url.pathname = CALLBACK_HANDLER_PATH;
    }
    const method = req.method ?? "GET";
    const body = await readRequestBody(req);
    const request = new Request(url, {
      method,
      headers: buildRequestHeaders(req),
      body
    });
    const response = await route(request);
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
