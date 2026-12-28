export const MAX_MIRROR_URL_LENGTH = 2048;

export interface MirrorRowIssue {
  error: string | null;
  warning: string | null;
}

function hasWhitespaceOrControlCharacters(value: string): boolean {
  if (/\s/.test(value)) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function hasJoinedUrl(value: string): boolean {
  const lower = value.toLowerCase();
  return lower.indexOf("https://", 8) !== -1 || lower.includes("http://");
}

export function isValidMirrorUrl(value: string): boolean {
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_MIRROR_URL_LENGTH ||
    hasWhitespaceOrControlCharacters(trimmed)
  ) {
    return false;
  }
  if (!trimmed.toLowerCase().startsWith("https://")) return false;
  if (hasJoinedUrl(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.hostname.length > 0 &&
    parsed.username === "" &&
    parsed.password === ""
  );
}

export function isGitHubBlobUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!isValidMirrorUrl(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      /^(?:www\.)?github\.com$/i.test(parsed.hostname) &&
      /\/blob\//i.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

export function normalizeMirrorUrls(values: readonly string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawValue of values ?? []) {
    if (typeof rawValue !== "string") continue;
    const value = rawValue.trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function getMirrorRowIssues(
  values: readonly string[],
  primaryUrl: string | null | undefined,
  primaryLabel: string,
): MirrorRowIssue[] {
  const trimmedValues = values.map((value) => value.trim());
  const counts = new Map<string, number>();
  for (const value of trimmedValues) {
    if (!value) continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  const primary = (primaryUrl ?? "").trim();

  return trimmedValues.map((value) => {
    if (!value) return { error: null, warning: null };

    let error: string | null = null;
    if (!isValidMirrorUrl(value)) {
      const lower = value.toLowerCase();
      if (lower.startsWith("http://")) {
        error = "Use an https:// URL instead of http://.";
      } else if (/\s/.test(value)) {
        error = "Remove spaces from the URL.";
      } else if (hasJoinedUrl(value)) {
        error = "Separate joined URLs into individual mirror rows.";
      } else {
        error = "Enter a valid https:// URL.";
      }
    } else if (primary && value === primary) {
      error = `Matches the primary ${primaryLabel}.`;
    } else if ((counts.get(value) ?? 0) > 1) {
      error = "Duplicate URL in this list.";
    }

    return {
      error,
      warning:
        !error && isGitHubBlobUrl(value)
          ? "GitHub webpage URL detected. Use the raw file URL instead."
          : null,
    };
  });
}

export function hasMirrorErrors(
  values: readonly string[],
  primaryUrl: string | null | undefined,
  primaryLabel: string,
): boolean {
  return getMirrorRowIssues(values, primaryUrl, primaryLabel).some(
    (issue) => issue.error !== null,
  );
}
