const env = (import.meta as { env?: Record<string, string | undefined> }).env;

export const API_BASE_URL = String(env?.VITE_API_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');

export function buildApiUrl(path: string): string {
  if (!path) return API_BASE_URL || '/';
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}
