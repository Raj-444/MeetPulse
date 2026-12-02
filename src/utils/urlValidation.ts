/**
 * Strictly validates that a URL uses the https:// protocol.
 * Blocks javascript:, data:, vbscript:, file:, and insecure http:// payloads.
 */
export function sanitizeHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeHttpsUrl(rawUrl: string | null | undefined): boolean {
  return sanitizeHttpsUrl(rawUrl) !== null;
}
