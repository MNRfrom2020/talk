import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

/**
 * MNR ID ↔ Supabase auth bridge.
 *
 * The MNR ID token response is only trustworthy here, on the server, because
 * this function holds the client secret. The browser must never be trusted to
 * assert a role — that is what makes the admin panel a real gate instead of a
 * localStorage string.
 *
 * Required secrets:
 *   MNR_CLIENT_ID, MNR_CLIENT_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 * Optional:
 *   MNR_REDIRECT_URI       only a fallback for non-browser callers
 *   ADMIN_ALLOWED_ORIGINS  comma-separated, defaults to the origins below
 *   MNR_ADMIN_ROLES        comma-separated, defaults to Super User,Super Admin
 */

const DEFAULT_ORIGINS = "http://localhost:9002,https://astory.mnr.bd,https://talk.mnr.bd";
const DEFAULT_ROLES = "super user,super admin";

const json = (body: unknown, status: number, origin: string | null): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { "Access-Control-Allow-Origin": origin } : {}),
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Vary": "Origin",
    },
  });

function allowedOrigin(requestOrigin: string | null): string | null {
  if (!requestOrigin) return null;
  const allowed = (Deno.env.get("ADMIN_ALLOWED_ORIGINS") ?? DEFAULT_ORIGINS)
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  return allowed.includes(requestOrigin) ? requestOrigin : null;
}

/** Roles that grant admin. Compared case-insensitively. */
function isAdminRole(role: unknown): boolean {
  const allowed = (Deno.env.get("MNR_ADMIN_ROLES") ?? DEFAULT_ROLES)
    .split(",")
    .map((r) => r.trim().toLowerCase())
    .filter(Boolean);
  const list = Array.isArray(role) ? role : [role];
  return list.some((r) => allowed.includes(String(r ?? "").trim().toLowerCase()));
}

/**
 * Builds the callback URL the browser actually came from.
 *
 * `origin` has already been checked against the allow-list, so it is one of the
 * known site addresses and nothing arbitrary. Falls back to the configured
 * secret when the request has no usable Origin, which keeps command-line and
 * server-to-server calls working.
 */
function allowedOriginForRedirect(requestOrigin: string | null, verifiedOrigin: string | null): string {
  if (verifiedOrigin) return verifiedOrigin;
  const configured = Deno.env.get("MNR_REDIRECT_URI") ?? "";
  try {
    return new URL(configured).origin;
  } catch {
    return "";
  }
}

/**
 * MNR ID has no /userinfo or /oauth/introspect endpoint, so the profile can
 * only be read from the token response itself. It arrives nested in some
 * deployments and flat in others.
 */
function readProfile(payload: Record<string, any>): Record<string, any> {
  const raw = payload.user ?? payload.profile ?? payload.data ?? payload;
  const str = (...values: unknown[]): string => {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  return {
    id: str(raw.id, raw.sub, raw.user_id, raw.uuid),
    name: str(raw.name, raw.full_name, raw.display_name, raw.username, raw.email),
    email: str(raw.email, raw.email_address),
    avatar: str(raw.avatar, raw.image, raw.picture, raw.profile_picture) || null,
    username: str(raw.username, raw.handle, raw.user_name, raw.name, raw.email),
    role: raw.role ?? raw.user_role ?? null,
    expired_at: str(raw.expired_at, raw.expires_at) || null,
  };
}

type AdminLink = { hashedToken: string; actionLink: string };

/** Mints a Supabase session for an auth user that already exists. */
async function mintMagicLink(
  supabaseUrl: string,
  adminHeaders: Record<string, string>,
  email: string,
): Promise<AdminLink | null> {
  const res = await fetch(`${supabaseUrl}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: adminHeaders,
    body: JSON.stringify({ type: "magiclink", email }),
  });

  const text = await res.text();
  let body: any = {};
  try {
    body = JSON.parse(text);
  } catch {
    body = { raw: text.slice(0, 300) };
  }

  const hashedToken = body?.hashed_token ?? body?.properties?.hashed_token;
  if (!body?.action_link || !hashedToken) {
    console.error("mnr-auth: generate_link rejected", res.status, text.slice(0, 400));
    return null;
  }

  return { hashedToken, actionLink: body.action_link };
}

serve(async (req) => {
  const requestOrigin = req.headers.get("origin");
  const origin = allowedOrigin(requestOrigin);

  if (req.method === "OPTIONS") return json({ ok: true }, 200, origin);
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, origin);
  if (!origin) return json({ error: "Origin not allowed" }, 403, null);

  try {
    const { code, code_verifier } = await req.json();
    if (!code) return json({ error: "Missing authorization code" }, 400, origin);

    const clientId = Deno.env.get("MNR_CLIENT_ID") ?? "";
    const clientSecret = Deno.env.get("MNR_CLIENT_SECRET") ?? "";
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

    // Never log the code, the verifier or the secrets.
    console.log("mnr-auth: config", JSON.stringify({
      hasClientId: !!clientId,
      hasClientSecret: !!clientSecret,
      hasSupabaseUrl: !!supabaseUrl,
      hasServiceRoleKey: !!serviceRoleKey,
      hasVerifier: !!code_verifier,
    }));

    if (!clientId || !clientSecret) {
      console.error("mnr-auth: missing MNR_ID configuration");
      return json({ error: "Server is missing MNR_ID configuration." }, 500, origin);
    }

    // The browser is the authority on where it is sending the code, because the
    // MNR_ID server checks redirect_uri against the one used in the authorization
    // request. Trusting a single fixed secret here is what broke production:
    // MNR_REDIRECT_URI was set to localhost for development, so the deployed
    // site's code was exchanged with a redirect the IdP did not issue. The Origin
    // is safe to trust here because a cross-origin browser caller cannot forge
    // it, and the allow-list still constrains it.
    const redirectUri = `${allowedOriginForRedirect(requestOrigin, origin)}/auth/callback`;

    // 1. Exchange the code. code_verifier is only sent when the browser started
    //    a PKCE flow, so older clients keep working.
    const tokenBody: Record<string, string> = {
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    };
    if (code_verifier) tokenBody.code_verifier = code_verifier;

    const tokenRes = await fetch("https://id.mnr.bd/api/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokenBody),
    });

    const tokenText = await tokenRes.text();
    let tokenJson: any = {};
    try {
      tokenJson = JSON.parse(tokenText);
    } catch {
      tokenJson = { raw: tokenText.slice(0, 300) };
    }

    if (!tokenRes.ok) {
      console.error("mnr-auth: token exchange rejected", tokenRes.status, tokenText.slice(0, 300));
      return json(
        { error: tokenJson?.error ?? "Token exchange failed.", detail: tokenJson?.error_description },
        401,
        origin,
      );
    }

    // 2. Read the profile from the server-to-server response only.
    const profile = readProfile(tokenJson);

    console.log("mnr-auth: profile", JSON.stringify({
      id: profile.id,
      email: profile.email,
      role: profile.role,
      isAdmin: isAdminRole(profile.role),
      topLevelKeys: Object.keys(tokenJson),
    }));

    if (!profile.id) return json({ error: "MNR ID did not return a user id." }, 502, origin);

    const response: Record<string, unknown> = { ...tokenJson, user: profile };

    // 3. Only an admin gets a Supabase session. A non-admin never receives one,
    //    so RLS can grant write access to `authenticated` outright.
    if (!isAdminRole(profile.role)) return json(response, 200, origin);

    if (!supabaseUrl || !serviceRoleKey) {
      console.error("mnr-auth: missing Supabase configuration");
      return json({ error: "Server is missing Supabase configuration." }, 500, origin);
    }

    // generate_link addresses the session by email.
    if (!profile.email) {
      console.error("mnr-auth: admin profile has no email, cannot mint a session");
      return json({ error: "MNR ID did not return an email address." }, 502, origin);
    }

    const adminHeaders = {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      "Content-Type": "application/json",
    };

    // 4. Link the account that already exists, and only create one when there is
    //    nothing to link. Creating with `id: profile.id` is what broke sign-in:
    //    MNR's id is not necessarily a UUID, and an email that some other user
    //    already holds — signed up with Google, say — returns 422 rather than
    //    409, so the create looked like a failure on every login.
    let link = await mintMagicLink(supabaseUrl, adminHeaders, profile.email);

    if (!link) {
      const createRes = await fetch(`${supabaseUrl}/auth/v1/admin/users`, {
        method: "POST",
        headers: adminHeaders,
        body: JSON.stringify({
          email: profile.email,
          email_confirm: true,
          user_metadata: {
            mnr_id: profile.id,
            name: profile.name,
            role: profile.role,
          },
        }),
      });

      const createText = await createRes.text();
      if (!createRes.ok && createRes.status !== 409 && createRes.status !== 422) {
        console.error("mnr-auth: admin/users rejected", createRes.status, createText.slice(0, 400));
        return json(
          { error: "Could not provision the admin account.", detail: createText.slice(0, 200) },
          500,
          origin,
        );
      }

      console.log("mnr-auth: provisioned admin account", createRes.status);
      link = await mintMagicLink(supabaseUrl, adminHeaders, profile.email);
    }

    if (!link) {
      return json({ error: "Could not create an admin session." }, 500, origin);
    }

    console.log("mnr-auth: admin session minted for", profile.email);

    // 5. The JWT is signed by Supabase, so the browser cannot forge it.
    response.supabase_admin = { email: profile.email, hashed_token: link.hashedToken };

    return json(response, 200, origin);
  } catch (error: any) {
    console.error("mnr-auth: uncaught", error?.stack ?? error?.message ?? String(error));
    return json({ error: error?.message ?? "Internal server error" }, 500, origin);
  }
});
