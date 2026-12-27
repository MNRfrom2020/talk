/**
 * Admin API client. Every request uses the server session cookie and the
 * admin routes check the admin membership server-side.
 */

export class AdminApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string) {
    super(code);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
  }
}

function apiPath(path: string): string {
  if (path.startsWith("/api/")) return path;
  return `/api/admin${path.startsWith("/") ? path : `/${path}`}`;
}

export async function adminApiFetch<T = unknown>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(apiPath(path), {
    ...init,
    credentials: "include",
    headers,
  });

  if (response.status === 401 || response.status === 403) {
    // Clear the admin UI and return to the public app. The server has already
    // rejected this session, so nothing more can be done here.
    window.location.replace("/");
    throw new AdminApiError(
      response.status,
      response.status === 401 ? "unauthorized" : "forbidden",
    );
  }

  let body: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const code =
      body &&
      typeof body === "object" &&
      typeof (body as { error?: unknown }).error === "string"
        ? (body as { error: string }).error
        : `http_${response.status}`;
    throw new AdminApiError(response.status, code);
  }

  return body as T;
}
