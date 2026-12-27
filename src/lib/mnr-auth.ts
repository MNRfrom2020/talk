/**
 * MNR ID sign-in is a server-side flow. The browser only starts it and
 * comes back to the app once the server has set the session cookie.
 */

/** Accepts only a same-origin relative path. */
function toSafeReturnTo(value: string | null | undefined): string {
  if (!value) return "/";
  const trimmed = value.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.includes("\\") ||
    trimmed.includes("://")
  ) {
    return "/";
  }
  return trimmed;
}

function currentReturnTo(): string {
  if (typeof window === "undefined") return "/";
  const { pathname, search, hash } = window.location;
  if (!pathname.startsWith("/") || pathname.startsWith("/auth/callback")) {
    return "/";
  }
  return toSafeReturnTo(`${pathname}${search}${hash}`);
}

/**
 * Starts the MNR ID login. The server route creates the OAuth state and PKCE
 * pair, redirects to MNR ID, and exchanges the code on the callback.
 */
export function startMnrIdLogin(returnTo?: string): void {
  const target = returnTo ? toSafeReturnTo(returnTo) : currentReturnTo();
  const params = new URLSearchParams({ return_to: target });
  window.location.assign(`/api/auth/mnr/start?${params.toString()}`);
}
