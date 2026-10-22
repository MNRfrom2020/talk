import { supabase } from "./supabase";

const MNR_STATE_KEY = "mnr_oauth_state";

const CLIENT_ID = import.meta.env.VITE_MNR_CLIENT_ID as string;
const BASE_URL = import.meta.env.VITE_MNR_ID_URL as string;
const REDIRECT_URI = (import.meta.env.VITE_MNR_REDIRECT_URI || "").trim();

/**
 * A localhost redirect in a deployed build means the IdP sends the login code
 * back to the developer's own machine, so sign-in silently never completes.
 * Detect it at startup rather than letting users hit a dead button.
 */
const isLocalhostRedirect = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(
  REDIRECT_URI,
);
if (isLocalhostRedirect && import.meta.env.PROD) {
  console.error(
    "VITE_MNR_REDIRECT_URI points at localhost in a production build — " +
      "MNR ID sign-in cannot complete. Set it to the deployed origin.",
  );
}

export interface MnrUser {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  username: string;
  role?: string | string[];
  expired_at?: string | null; // Subscription/role expiry date
}

/**
 * MNR ID returns the profile in a few different shapes depending on the
 * grant, e.g. { access_token, user: { id, name } } or { id, name }.
 * Read through the candidates so the name never silently comes back empty.
 */
function pickUser(source: Record<string, any>): MnrUser {
  const raw = source.user ?? source.profile ?? source.data ?? source;
  const str = (...values: unknown[]): string => {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  // Roles arrive as a string or as an array; keep whichever came back so
  // hasAllowedSyncRole() can read it either way.
  const role = (raw.role ?? raw.user_role) as string | string[] | undefined;

  return {
    id: str(raw.id, raw.sub, raw.user_id, raw.uuid),
    name: str(raw.name, raw.full_name, raw.display_name, raw.username, raw.email),
    email: str(raw.email, raw.email_address),
    avatar: str(raw.avatar, raw.image, raw.picture, raw.profile_picture) || null,
    username: str(raw.username, raw.handle, raw.user_name, raw.name, raw.email),
    role: Array.isArray(role)
      ? role.map((r) => String(r)).filter(Boolean)
      : str(role) || undefined,
    expired_at: str(raw.expired_at, raw.expires_at) || null,
  };
}

function generateState(): string {
  const array = new Uint8Array(16);
  crypto.getRandomValues(array);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const MNR_VERIFIER_KEY = "mnr_oauth_verifier";

/**
 * PKCE verifier: 43-128 chars from the unreserved set. Stored until the
 * callback so the Edge Function can present it during the code exchange.
 */
function generateCodeVerifier(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return base64UrlEncode(array);
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return base64UrlEncode(new Uint8Array(digest));
}

/**
 * Initiates the MNR ID OAuth flow.
 * Saves a random `state` in sessionStorage for CSRF validation,
 * then redirects the browser to the MNR ID authorization endpoint.
 */
export async function startMnrIdLogin(): Promise<void> {
  if (!BASE_URL || !CLIENT_ID || !REDIRECT_URI) {
    console.error("Missing MNR ID configuration in .env.local:", {
      BASE_URL,
      CLIENT_ID,
      REDIRECT_URI,
    });
    alert("MNR ID configuration missing. Check console for details.");
    return;
  }

  const state = generateState();
  localStorage.setItem(MNR_STATE_KEY, state);

  // PKCE (RFC 7636): the challenge proves the token request came from the same
  // browser that started the flow, so an intercepted code cannot be redeemed.
  const codeVerifier = generateCodeVerifier();
  sessionStorage.setItem(MNR_VERIFIER_KEY, codeVerifier);
  const codeChallenge = await sha256Base64Url(codeVerifier);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT_URI,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });

  window.location.href = `${BASE_URL}/auth/authorize?${params.toString()}`;
}

/**
 * supabase-js replaces the function's own error body with a generic
 * "non-2xx status code" message, which hides the only thing worth reading. The
 * real body is on the response, so pull it out before giving up.
 */
async function describeInvokeError(error: any): Promise<string> {
  const context = error?.context;
  if (context && typeof context.json === "function") {
    try {
      const body = await context.json();
      const detail = body?.detail ?? body?.error_description ?? body?.msg;
      const reason = body?.error;
      const parts = [reason, detail].filter(Boolean).map(String);
      if (parts.length) return parts.join(" — ");
    } catch {
      /* the body was not JSON, fall through to the generic message */
    }
  }
  return error?.message || "Token exchange failed via Edge Function.";
}

/**
 * Exchanges the authorization code for user data via Supabase Edge Function.
 * Called in the /auth/callback page.
 *
 * @throws Error if state is invalid, or token exchange fails.
 */
export async function exchangeCodeForUser(
  code: string,
  returnedState: string,
): Promise<MnrUser> {
  // 1. Validate state (CSRF protection)
  const savedState = localStorage.getItem(MNR_STATE_KEY);
  localStorage.removeItem(MNR_STATE_KEY);

  if (!savedState || savedState !== returnedState) {
    throw new Error("Invalid state parameter. Possible CSRF attack.");
  }

  // 2. Exchange code via Supabase Edge Function 'mnr-auth'
  // The PKCE verifier never leaves this tab except to complete the exchange.
  const codeVerifier = sessionStorage.getItem(MNR_VERIFIER_KEY);
  sessionStorage.removeItem(MNR_VERIFIER_KEY);

  const { data, error } = await supabase.functions.invoke("mnr-auth", {
    body: codeVerifier ? { code, code_verifier: codeVerifier } : { code },
  });

  if (error) {
    throw new Error(await describeInvokeError(error));
  }

  if (!data || data.error) {
    throw new Error(data?.error || data?.message || "No user data received from MNR ID.");
  }

  const mnrUser = pickUser(data as Record<string, unknown>);

  if (!mnrUser.id) {
    throw new Error("MNR ID did not return a user id.");
  }

  // The Edge Function only includes this block for a verified admin. It mints
  // a real Supabase session, which is what RLS trusts — not localStorage.
  const adminGrant = (data as Record<string, any>).supabase_admin;
  if (adminGrant?.hashed_token && adminGrant?.email) {
    const { error: sessionError } = await supabase.auth.verifyOtp({
      token_hash: adminGrant.hashed_token,
      type: "magiclink",
    });
    if (sessionError) {
      // Admin access is the nice-to-have here; the user stays signed in.
      console.error("Admin session could not be established:", sessionError.message);
    } else {
      // The account may predate MNR ID and hold no role. The function already
      // verified this one server-side, so let the session describe itself.
      await supabase.auth
        .updateUser({
          data: { mnr_id: mnrUser.id, name: mnrUser.name, role: mnrUser.role },
        })
        .then(({ error: updateError }) => {
          if (updateError) {
            console.error("Admin profile metadata could not be saved:", updateError.message);
          }
        });
    }
  }

  return mnrUser;
}

/** True only while a server-signed Supabase session is present. */
export async function hasVerifiedAdminSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session?.access_token);
}
