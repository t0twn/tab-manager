const TRACKING_PARAMETER_NAMES = new Set(["gclid", "fbclid", "msclkid"]);
const ROUTING_HASH_PREFIXES = ["#/", "#!/", "#?"];

export function canonicalizeUrl(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  for (const key of [...url.searchParams.keys()]) {
    const normalizedKey = key.toLowerCase();
    if (normalizedKey.startsWith("utm_") || TRACKING_PARAMETER_NAMES.has(normalizedKey)) {
      url.searchParams.delete(key);
    }
  }

  if (url.hash && !ROUTING_HASH_PREFIXES.some((prefix) => url.hash.startsWith(prefix))) {
    url.hash = "";
  }

  return url.toString();
}

export function getHttpOrigin(input: string): string | null {
  try {
    const url = new URL(input);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : null;
  } catch {
    return null;
  }
}

export function originPatternFromUrl(input: string): string | null {
  try {
    const url = new URL(input);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    // Chrome match patterns intentionally do not support ports.
    return `${url.protocol}//${url.hostname}/*`;
  } catch {
    return null;
  }
}

export function isIgnoredUrl(input: string, ignoredOrigins: readonly string[]): boolean {
  const origin = getHttpOrigin(input);
  return origin !== null && ignoredOrigins.includes(origin);
}

export function normalizeOrigin(input: string): string | null {
  const candidate = input.includes("://") ? input : `https://${input}`;
  return getHttpOrigin(candidate);
}
