# MNR OAuth Auth Bridge (Neon Function)

Server-only OAuth bridge for MNR ID. No raw MNR token, session token, or
`code_verifier` is returned in an API body; no token, cookie, email, or
`code_verifier` is written to logs.

## Routes

| Method | Path | Behaviour |
| --- | --- | --- |
| `GET` | `/api/auth/mnr/start?return_to=/...` | Validates same-origin relative `return_to` (default `/`, invalid values return `400`), stores `state` + PKCE `code_verifier` in the `HttpOnly` `__Host-mnr_login` cookie (plain `mnr_login` on plain `http://localhost`) with a 10-minute expiry, and `302`s to `${MNR_ID_URL}/auth/authorize`. |
| `GET` | `/api/auth/mnr/callback?code=...&state=...` | Clears the login cookie on every outcome. Handles provider `error`/`error_description` by redirecting to `${APP_ORIGIN}/login?error=...`; checks the cookie and timing-safe `state`; exchanges the code server-to-server; upserts `app_users` by `(issuer, subject)` while preserving `status`; rejects non-active accounts; mints an opaque session token (only its SHA-256 hash is stored in `app_sessions`); sets the session cookie; redirects to `${APP_ORIGIN}${return_to}`. Missing, mismatched or expired login cookie state returns `400`. |
| `GET` | `/api/me` | Hashes the session cookie and joins active, unexpired, non-revoked `app_sessions` + active `app_users` + active/unexpired `admin_memberships`. Returns only `{ id, email, displayName, avatarUrl, isAdmin, adminRole }`, or `401`. |
| `POST` | `/api/auth/logout` | Requires exact `Origin` equal to `APP_ORIGIN`; revokes the current session row (`revoked_at`, `revoked_reason = 'user_logout'`), clears the cookie with `Max-Age=0`, returns `204`. |

Session cookie: `HttpOnly; Secure; SameSite=Lax; Path=/`, named `__Host-session`
when `NODE_ENV=production`, otherwise `session`. TTL is 24 hours for users with
an active, unexpired admin membership and 7 days for other active users.

## Reusable admin guard

Future admin API functions can import the guard from `functions/auth/session.ts`
(or `functions/auth/index.ts`):

```ts
import { requireAdminSession } from "../auth/session";
import { AuthError } from "../auth/http";

// Inside a Neon Function fetch handler:
try {
  const admin = await requireAdminSession(request);
  // admin.id, admin.adminRole ("super_admin" | "editor")
} catch (error) {
  if (error instanceof AuthError) {
    return Response.json({ error: error.code }, { status: error.status });
  }
  throw error;
}
```

Import `AuthError` from `functions/auth/http.ts` (or `functions/auth/index.ts`).

`requireAdminSession(req)` throws `AuthError(401)` for a missing/invalid/revoked
session and `AuthError(403)` for a signed-in user without an active, unexpired
`admin_memberships` row. It never trusts MNR role claims or client storage.

## Deployment

The function bundle entry is `functions/auth/index.ts`. Deploy it as a Neon
Function (Node.js 24) and preserve the `/api/...` request paths through the
same-origin reverse proxy. Set these server-only environment variables on the
Neon branch/function deployment (values are never committed):

- `DATABASE_URL_RUNTIME` (must connect as role `app_app_runtime`)
- `MNR_ID_URL` (optional; defaults to the MNR production issuer)
- `MNR_CLIENT_ID`
- `MNR_CLIENT_SECRET`
- `MNR_REDIRECT_URI` (exact registered callback URL)
- `APP_ORIGIN` (exact frontend origin, no path or trailing slash)

`NODE_ENV=production` selects the `__Host-session` cookie name. The function
expects the existing `app_users`, `admin_memberships`, and `app_sessions`
tables, using parameterized SQL only. The OAuth `state` + `code_verifier`
transaction is kept in the `HttpOnly` `__Host-mnr_login` cookie, not in a
database table.
