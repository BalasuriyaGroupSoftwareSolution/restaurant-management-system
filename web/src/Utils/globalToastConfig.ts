let cachedClientIp: string | null = null;

export function updateCachedClientIp(ip: string): void {
  cachedClientIp = ip;
}

export function getCachedClientIp(): string | null {
  return cachedClientIp;
}
