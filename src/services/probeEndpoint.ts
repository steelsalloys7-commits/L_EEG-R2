const rawBaseUrl = (import.meta.env.VITE_PROBE_BASE_URL as string | undefined)?.trim() ?? '';

/** Empty string keeps the default same-origin behavior (Express serves both UI and API). */
export const PROBE_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

export function probeUrl(path: string): string {
  return `${PROBE_BASE_URL}${path}`;
}
