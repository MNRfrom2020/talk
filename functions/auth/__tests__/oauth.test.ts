import assert from "node:assert/strict"
import { test } from "node:test"
import type { AuthConfig } from "../config"
import {
  LOGIN_COOKIE_MAX_AGE_SECONDS,
  getLoginCookieName,
  serializeClearedLoginCookie,
  serializeLoginCookie,
} from "../cookies"
import {
  createPkceChallenge,
  createPkcePair,
  randomToken,
  timingSafeEqualString,
} from "../crypto"
import type { Queryable } from "../db"
import { handleCallback, handleStart, extractProfile } from "../oauth"

const APP_ORIGIN = "https://app.example.test"
const LOCAL_ORIGIN = "http://localhost:9002"
const USER_UUID = "11111111-1111-4111-8111-111111111111"
const AUTH_CODE = "a".repeat(64)
const LOGIN_COOKIE = "__Host-mnr_login"

const CONFIG: AuthConfig = {
  databaseUrlRuntime: "postgres://app_app_runtime:secret@db.example.test/app",
  mnrIdUrl: "https://id.example.test",
  mnrIssuer: "https://id.example.test",
  mnrClientId: "client-id",
  mnrClientSecret: "client-secret",
  mnrRedirectUri: `${APP_ORIGIN}/api/auth/mnr/callback`,
  appOrigin: APP_ORIGIN,
}

interface RecordedQuery {
  text: string
  values: unknown[]
}

class FakeCallbackDb implements Queryable {
  queries: RecordedQuery[] = []
  constructor(private status = "active") {}
  async query<Row = Record<string, unknown>>(
    text: string,
    values: unknown[] = []
  ): Promise<{ rows: Row[]; rowCount: number | null }> {
    this.queries.push({ text, values })
    if (text.includes("INSERT INTO app_users")) {
      return {
        rows: [{ id: USER_UUID, status: this.status }] as Row[],
        rowCount: 1,
      }
    }
    if (text.includes("FROM admin_memberships")) {
      return { rows: [] as Row[], rowCount: 0 }
    }
    if (text.includes("INSERT INTO app_sessions")) {
      return { rows: [] as Row[], rowCount: 1 }
    }
    throw new Error(`unexpected query: ${text}`)
  }
}

function readSetCookies(response: Response): string[] {
  return response.headers.getSetCookie()
}

function cookieValueFromSetCookie(setCookie: string): {
  name: string
  value: string
} {
  const [pair] = setCookie.split(";")
  const index = pair.indexOf("=")
  return { name: pair.slice(0, index), value: pair.slice(index + 1) }
}

function decodeLoginPayload(value: string): {
  state: string
  code_verifier: string
  return_to: string
} {
  return JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
}

async function startLogin(
  origin = APP_ORIGIN,
  env: NodeJS.ProcessEnv = {},
  returnTo = "/podcasts?page=2"
): Promise<{ response: Response; payload: ReturnType<typeof decodeLoginPayload> }> {
  const request = new Request(
    `${origin}/api/auth/mnr/start?return_to=${encodeURIComponent(returnTo)}`
  )
  const response = await handleStart(
    request,
    { ...CONFIG, appOrigin: origin },
    env
  )
  const setCookie = readSetCookies(response)[0]
  assert.ok(setCookie, "start must set the login cookie")
  const { value } = cookieValueFromSetCookie(setCookie)
  return { response, payload: decodeLoginPayload(value) }
}

/* ------------------------------- PKCE ---------------------------------- */

test("PKCE challenge matches the RFC 7636 S256 test vector", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
  assert.equal(
    createPkceChallenge(verifier),
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
  )
})

test("PKCE pair uses a 32-byte base64url verifier and S256 challenge", () => {
  const { verifier, challenge } = createPkcePair()
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/)
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(challenge, createPkceChallenge(verifier))

  const other = createPkcePair()
  assert.notEqual(verifier, other.verifier)
})

test("randomToken returns 32 random bytes as base64url without padding", () => {
  const token = randomToken()
  assert.match(token, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(Buffer.from(token, "base64url").length, 32)
  assert.notEqual(token, randomToken())
})

test("timingSafeEqualString compares equal and different strings", () => {
  assert.equal(timingSafeEqualString("abc", "abc"), true)
  assert.equal(timingSafeEqualString("abc", "abd"), false)
  assert.equal(timingSafeEqualString("abc", "abcd"), false)
})

/* --------------------------- Profile validation ------------------------- */

const BASE_PROFILE = {
  user: {
    id: USER_UUID,
    email: "User@Example.test",
    name: "Test User",
    avatar: "https://cdn.example.test/a.png",
  },
  access_token: "must-not-be-stored",
} 

test("extractProfile accepts valid profile and drops access_token and expired_at", () => {
  const profile = extractProfile({
    ...BASE_PROFILE,
    user: {
      ...BASE_PROFILE.user,
      expired_at: "2030-01-01T00:00:00Z",
    },
  })
  assert.deepEqual(profile, {
    subject: USER_UUID,
    email: "User@Example.test",
    displayName: "Test User",
    avatarUrl: "https://cdn.example.test/a.png",
  })
  assert.equal("expiredAt" in (profile as object), false)
  assert.equal(JSON.stringify(profile).includes("must-not-be-stored"), false)
})

test("extractProfile rejects invalid id, email, and name", () => {
  assert.equal(extractProfile(null), null)
  assert.equal(extractProfile({ user: null }), null)
  for (const id of [
    undefined,
    123,
    "",
    "not-a-uuid",
    "11111111-1111-4111-8111-11111111111",
    "zzzzzzzz-1111-4111-8111-111111111111",
  ]) {
    assert.equal(
      extractProfile({ user: { ...BASE_PROFILE.user, id } }),
      null,
      `id ${String(id)} should be rejected`
    )
  }
  for (const email of [undefined, "", "   ", 42, null, "a".repeat(321)]) {
    assert.equal(
      extractProfile({ user: { ...BASE_PROFILE.user, email } }),
      null,
      `email ${String(email)} should be rejected`
    )
  }
  for (const name of [undefined, null, 42, {}]) {
    assert.equal(
      extractProfile({ user: { ...BASE_PROFILE.user, name } }),
      null,
      `name ${String(name)} should be rejected`
    )
  }
})

test("extractProfile accepts only https avatar URLs", () => {
  const withAvatar = (avatar: unknown) =>
    extractProfile({ user: { ...BASE_PROFILE.user, avatar } })?.avatarUrl ?? null

  assert.equal(withAvatar("https://cdn.example.test/a.png"), "https://cdn.example.test/a.png")
  for (const avatar of [
    undefined,
    null,
    "",
    42,
    "http://cdn.example.test/a.png",
    "data:image/png;base64,AAAA",
    "javascript:alert(1)",
    "//cdn.example.test/a.png",
    "/relative.png",
    "https://",
  ]) {
    assert.equal(withAvatar(avatar), null, `avatar ${String(avatar)} should be null`)
  }
})

/* ------------------------------ Login cookie ---------------------------- */

test("production start sets a __Host-mnr_login cookie with Secure and state", async () => {
  const { response, payload } = await startLogin(APP_ORIGIN, {
    NODE_ENV: "production",
  })
  assert.equal(response.status, 302)
  const location = new URL(response.headers.get("location") ?? "")
  assert.equal(location.origin, CONFIG.mnrIdUrl)
  assert.equal(location.pathname, "/auth/authorize")
  assert.equal(location.searchParams.get("response_type"), "code")
  assert.equal(location.searchParams.get("client_id"), CONFIG.mnrClientId)
  assert.equal(location.searchParams.get("redirect_uri"), CONFIG.mnrRedirectUri)
  assert.equal(location.searchParams.get("code_challenge_method"), "S256")

  const setCookie = readSetCookies(response)[0]
  assert.ok(setCookie.startsWith("__Host-mnr_login="))
  assert.ok(setCookie.includes("; Path=/"))
  assert.ok(setCookie.includes("; HttpOnly"))
  assert.ok(setCookie.includes("; Secure"))
  assert.ok(setCookie.includes("; SameSite=Lax"))
  assert.ok(setCookie.includes(`; Max-Age=${LOGIN_COOKIE_MAX_AGE_SECONDS}`))
  assert.equal(LOGIN_COOKIE_MAX_AGE_SECONDS, 600)

  assert.match(payload.state, /^[A-Za-z0-9_-]{43}$/)
  assert.match(payload.code_verifier, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(payload.return_to, "/podcasts?page=2")
  assert.equal(location.searchParams.get("state"), payload.state)
  assert.equal(
    location.searchParams.get("code_challenge"),
    createPkceChallenge(payload.code_verifier)
  )
})

test("localhost start uses plain mnr_login without Secure", async () => {
  const { response, payload } = await startLogin(LOCAL_ORIGIN, {})
  assert.equal(response.status, 302)
  const setCookie = readSetCookies(response)[0]
  assert.ok(setCookie.startsWith("mnr_login="))
  assert.equal(setCookie.includes("Secure"), false)
  assert.ok(setCookie.includes("; HttpOnly"))
  assert.ok(setCookie.includes("; SameSite=Lax"))
  assert.match(payload.state, /^[A-Za-z0-9_-]{43}$/)
})

test("login cookie name and flags are selected from origin and env", () => {
  assert.equal(getLoginCookieName(APP_ORIGIN, {}), "__Host-mnr_login")
  assert.equal(getLoginCookieName(LOCAL_ORIGIN, {}), "mnr_login")
  assert.equal(
    getLoginCookieName(LOCAL_ORIGIN, { NODE_ENV: "production" }),
    "__Host-mnr_login"
  )
  const clearedSecure = serializeClearedLoginCookie("__Host-mnr_login", true)
  assert.ok(clearedSecure.startsWith("__Host-mnr_login=;"))
  assert.ok(clearedSecure.includes("Max-Age=0"))
  assert.ok(clearedSecure.includes("Secure"))
  const clearedPlain = serializeClearedLoginCookie("mnr_login", false)
  assert.ok(clearedPlain.startsWith("mnr_login=;"))
  assert.equal(clearedPlain.includes("Secure"), false)
  const login = serializeLoginCookie("mnr_login", "v", false)
  assert.equal(login.includes("Secure"), false)
})

test("start rejects invalid return_to without setting a cookie", async () => {
  for (const value of ["//evil.test", "https://evil.test", "/\\evil"]) {
    const request = new Request(
      `${APP_ORIGIN}/api/auth/mnr/start?return_to=${encodeURIComponent(value)}`
    )
    const response = await handleStart(request, CONFIG, {})
    assert.equal(response.status, 400)
    assert.equal(response.headers.get("set-cookie"), null)
  }
})

/* ------------------------------- Callback ------------------------------- */

async function buildCallbackRequest(options: {
  state?: string
  code?: string
  error?: string
  errorDescription?: string
  cookieHeader?: string | null
}): Promise<Request> {
  const url = new URL(`${APP_ORIGIN}/api/auth/mnr/callback`)
  if (options.state !== undefined) url.searchParams.set("state", options.state)
  if (options.code !== undefined) url.searchParams.set("code", options.code)
  if (options.error !== undefined) url.searchParams.set("error", options.error)
  if (options.errorDescription !== undefined) {
    url.searchParams.set("error_description", options.errorDescription)
  }
  const headers = new Headers()
  if (options.cookieHeader) headers.set("cookie", options.cookieHeader)
  return new Request(url, { headers })
}

test("callback rejects missing or mismatched state and clears the login cookie", async () => {
  const db = new FakeCallbackDb()
  let fetchCalls = 0
  const fetchImpl = async () => {
    fetchCalls += 1
    return new Response("{}", { status: 200 })
  }
  const { payload } = await startLogin(APP_ORIGIN, {})
  const other = (await startLogin(APP_ORIGIN, {})).payload
  const cookieHeader = `${LOGIN_COOKIE}=${encodeCookie(payload)}`

  const scenarios: Array<{ state?: string; cookieHeader: string | null }> = [
    { state: payload.state, cookieHeader: null },
    { state: undefined, cookieHeader },
    { state: other.state, cookieHeader },
    { state: payload.state, cookieHeader: `mnr_login=${encodeCookie(payload)}` },
    { state: payload.state, cookieHeader: `${LOGIN_COOKIE}=not-valid-json` },
    {
      state: payload.state,
      cookieHeader: `${LOGIN_COOKIE}=${encodeURIComponent(JSON.stringify({ ...payload, code_verifier: "short" }))}`,
    },
  ]

  for (const scenario of scenarios) {
    const request = await buildCallbackRequest({
      state: scenario.state,
      code: AUTH_CODE,
      cookieHeader: scenario.cookieHeader,
    })
    const response = await handleCallback(request, CONFIG, db, fetchImpl, {})
    assert.equal(response.status, 400)
    assert.match(response.headers.get("content-type") ?? "", /text\/html/)
    const html = await response.text()
    assert.ok(html.includes('href="/api/auth/mnr/start"'))
    assert.ok(html.includes("Try again"))
    const setCookies = readSetCookies(response)
    assert.ok(
      setCookies.some(
        (cookie) =>
          cookie.startsWith(`${LOGIN_COOKIE}=;`) &&
          cookie.includes("Max-Age=0") &&
          cookie.includes("Secure")
      )
    )
  }

  assert.equal(fetchCalls, 0)
  assert.equal(db.queries.length, 0)
})

function encodeCookie(payload: {
  state: string
  code_verifier: string
  return_to: string
}): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
}

test("callback rejects invalid code format before token exchange", async () => {
  const { payload } = await startLogin(APP_ORIGIN, {})
  const cookieHeader = `${LOGIN_COOKIE}=${encodeCookie(payload)}`
  let fetchCalls = 0
  const fetchImpl = async () => {
    fetchCalls += 1
    return new Response("{}", { status: 200 })
  }
  for (const code of [
    undefined,
    "",
    "A".repeat(64),
    "a".repeat(63),
    "a".repeat(65),
    "g".repeat(64),
    `${"a".repeat(64)}\n`,
  ]) {
    const request = await buildCallbackRequest({
      state: payload.state,
      code,
      cookieHeader,
    })
    const response = await handleCallback(
      request,
      CONFIG,
      new FakeCallbackDb(),
      fetchImpl,
      {}
    )
    assert.equal(response.status, 400)
    assert.match(await response.text(), /href="\/api\/auth\/mnr\/start"/)
  }
  assert.equal(fetchCalls, 0)
})

test("callback returns an HTML error page for access_denied without leaking provider detail", async () => {
  const { payload } = await startLogin(APP_ORIGIN, {})
  const request = await buildCallbackRequest({
    state: payload.state,
    error: "access_denied",
    errorDescription: "<script>alert(1)</script>",
    cookieHeader: `${LOGIN_COOKIE}=${encodeCookie(payload)}`,
  })
  const response = await handleCallback(
    request,
    CONFIG,
    new FakeCallbackDb(),
    async () => {
      throw new Error("must not exchange")
    },
    {}
  )
  assert.equal(response.status, 400)
  const html = await response.text()
  assert.ok(html.includes("Try again"))
  assert.equal(html.includes("alert(1)"), false)
  assert.equal(html.includes("<script>"), false)
})

test("callback exchanges the code as form-urlencoded and stores no expired_at", async () => {
  const { payload } = await startLogin(APP_ORIGIN, {})
  const db = new FakeCallbackDb()
  let capturedUrl = ""
  let capturedInit: RequestInit | undefined
  const fetchImpl = async (
    input: string | URL | Request,
    init?: RequestInit
  ) => {
    capturedUrl = String(input)
    capturedInit = init
    return new Response(
      JSON.stringify({
        access_token: "secret-access-token",
        user: {
          id: USER_UUID,
          email: "user@example.test",
          name: "Test User",
          avatar: "https://cdn.example.test/avatar.png",
          expired_at: "2030-01-01T00:00:00Z",
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    )
  }

  const request = await buildCallbackRequest({
    state: payload.state,
    code: AUTH_CODE,
    cookieHeader: `${LOGIN_COOKIE}=${encodeCookie(payload)}`,
  })
  const response = await handleCallback(request, CONFIG, db, fetchImpl, {})
  assert.equal(response.status, 302)
  assert.equal(capturedUrl, `${CONFIG.mnrIdUrl}/api/oauth/token`)
  assert.equal(capturedInit?.method, "POST")
  assert.equal(
    new Headers(capturedInit?.headers).get("content-type"),
    "application/x-www-form-urlencoded"
  )
  const body = new URLSearchParams(String(capturedInit?.body))
  assert.equal(body.get("grant_type"), "authorization_code")
  assert.equal(body.get("code"), AUTH_CODE)
  assert.equal(body.get("code_verifier"), payload.code_verifier)
  assert.equal(body.get("redirect_uri"), CONFIG.mnrRedirectUri)
  assert.equal(body.get("client_id"), CONFIG.mnrClientId)
  assert.equal(body.get("client_secret"), CONFIG.mnrClientSecret)

  const upsert = db.queries.find((query) =>
    query.text.includes("INSERT INTO app_users")
  )
  assert.ok(upsert)
  assert.equal(upsert.text.includes("mnr_expired_at"), false)
  assert.equal(upsert.values.length, 6)
  assert.equal(upsert.values[2], USER_UUID)
  assert.equal(upsert.values[3], "user@example.test")
  assert.equal(upsert.values[4], "Test User")
  assert.equal(upsert.values[5], "https://cdn.example.test/avatar.png")

  assert.equal(response.headers.get("location"), `${APP_ORIGIN}/podcasts?page=2`)
  const setCookies = readSetCookies(response)
  assert.ok(setCookies.some((cookie) => cookie.startsWith("session=")))
  assert.ok(
    setCookies.some(
      (cookie) =>
        cookie.startsWith(`${LOGIN_COOKIE}=;`) && cookie.includes("Max-Age=0")
    )
  )
})

test("callback logs only status and provider error code on token failure", async () => {
  const { payload } = await startLogin(APP_ORIGIN, {})
  const originalError = console.error
  const logs: string[] = []
  console.error = (...args: unknown[]) => {
    logs.push(args.map(String).join(" "))
  }
  try {
    const request = await buildCallbackRequest({
      state: payload.state,
      code: AUTH_CODE,
      cookieHeader: `${LOGIN_COOKIE}=${encodeCookie(payload)}`,
    })
    const response = await handleCallback(
      request,
      CONFIG,
      new FakeCallbackDb(),
      async () =>
        new Response(JSON.stringify({ error: "invalid_grant" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
      {}
    )
    assert.equal(response.status, 502)
    const html = await response.text()
    assert.ok(html.includes("Try again"))
    assert.equal(html.includes("invalid_grant"), false)
    const joined = logs.join("\n")
    assert.ok(joined.includes("mnr_token_exchange_failed"))
    assert.ok(joined.includes("invalid_grant"))
    assert.ok(joined.includes("400"))
    assert.equal(joined.includes(AUTH_CODE), false)
    assert.equal(joined.includes(payload.code_verifier), false)
    assert.equal(joined.includes(CONFIG.mnrClientSecret), false)
    assert.equal(joined.includes("secret"), false)
  } finally {
    console.error = originalError
  }
})

test("callback rejects a disabled account with an HTML error page", async () => {
  const { payload } = await startLogin(APP_ORIGIN, {})
  const request = await buildCallbackRequest({
    state: payload.state,
    code: AUTH_CODE,
    cookieHeader: `${LOGIN_COOKIE}=${encodeCookie(payload)}`,
  })
  const response = await handleCallback(
    request,
    CONFIG,
    new FakeCallbackDb("disabled"),
    async () =>
      new Response(
        JSON.stringify({
          user: {
            id: USER_UUID,
            email: "user@example.test",
            name: "Test User",
          },
        }),
        { status: 200 }
      ),
    {}
  )
  assert.equal(response.status, 403)
  assert.match(await response.text(), /href="\/api\/auth\/mnr\/start"/)
})
