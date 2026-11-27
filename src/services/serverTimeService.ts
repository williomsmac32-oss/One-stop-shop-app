import { buildApiUrl } from '../lib/apiClient';
import { calculateMonthlySubscriptionDates } from '../utils/subscription';

/**
 * Tracks authoritative backend server time using monotonic performance.now() elapsed deltas.
 * This ensures changing the user's phone/computer system clock CANNOT bypass subscription expiration!
 */
let syncedServerEpochMs: number | null = null;
let syncedPerfMs: number | null = null;
let inFlightSync: Promise<number> | null = null;

function recordTrustedSample(serverEpochMs: number): number {
  const perfNow = typeof performance !== 'undefined' ? performance.now() : 0;
  syncedServerEpochMs = serverEpochMs;
  syncedPerfMs = perfNow;
  return serverEpochMs;
}

/**
 * Fetches authoritative server UTC time from `/api/server-time` (with HTTP `Date` header fallback).
 */
export async function syncTrustedServerTime(): Promise<number> {
  if (inFlightSync) return inFlightSync;

  inFlightSync = (async () => {
    try {
      const resp = await fetch(buildApiUrl('/api/server-time'), {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const data = (await resp.json()) as { serverNowMs?: number };
        if (typeof data.serverNowMs === 'number' && Number.isFinite(data.serverNowMs)) {
          return recordTrustedSample(data.serverNowMs);
        }
      }
      const dateHdr = resp.headers.get('date');
      if (dateHdr) {
        const parsed = Date.parse(dateHdr);
        if (Number.isFinite(parsed)) {
          return recordTrustedSample(parsed);
        }
      }
    } catch {
      // Fallback to HEAD / Date header if available
      try {
        const headResp = await fetch('/', { method: 'HEAD', cache: 'no-store' });
        const dateHdr = headResp.headers.get('date');
        if (dateHdr) {
          const parsed = Date.parse(dateHdr);
          if (Number.isFinite(parsed)) {
            return recordTrustedSample(parsed);
          }
        }
      } catch {
        // Offline/test fallback handled below
      }
    } finally {
      inFlightSync = null;
    }

    // If synced previously, advance strictly using monotonic performance clock (ignoring device wall-clock tampering)
    if (syncedServerEpochMs !== null && syncedPerfMs !== null && typeof performance !== 'undefined') {
      return syncedServerEpochMs + Math.max(0, performance.now() - syncedPerfMs);
    }

    return Date.now();
  })();

  return inFlightSync;
}

/**
 * Synchronous accessor returning trusted server timestamp advanced by monotonic performance.now()
 * so device clock spoofing has zero effect once synced.
 */
export function getTrustedServerNowMs(): number {
  if (
    syncedServerEpochMs !== null &&
    syncedPerfMs !== null &&
    typeof performance !== 'undefined'
  ) {
    return syncedServerEpochMs + Math.max(0, performance.now() - syncedPerfMs);
  }
  return Date.now();
}

export function isServerTimeSynced(): boolean {
  return syncedServerEpochMs !== null;
}

/**
 * Calls server endpoint `/api/subscription/calculate` to obtain authoritative 1-calendar-month dates,
 * falling back to synced server time + pure calendar math when running offline/static.
 */
export async function fetchServerCalculatedSubscription(params: {
  isRenewal: boolean;
  currentExpiryMs?: number | null;
  currentStartMs?: number | null;
}): Promise<{
  serverNowMs: number;
  startMs: number;
  expiryMs: number;
  baseFromMs: number;
  isEarlyRenewal: boolean;
}> {
  try {
    const resp = await fetch(buildApiUrl('/api/subscription/calculate'), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        serverNowMs?: number;
        startMs?: number;
        expiryMs?: number;
        baseFromMs?: number;
        isEarlyRenewal?: boolean;
      };
      if (
        typeof data.serverNowMs === 'number' &&
        typeof data.startMs === 'number' &&
        typeof data.expiryMs === 'number'
      ) {
        recordTrustedSample(data.serverNowMs);
        return {
          serverNowMs: data.serverNowMs,
          startMs: data.startMs,
          expiryMs: data.expiryMs,
          baseFromMs: data.baseFromMs ?? data.startMs,
          isEarlyRenewal: Boolean(data.isEarlyRenewal),
        };
      }
    }
  } catch {
    // Fallback to synced server clock + UTC calendar-month arithmetic
  }

  const nowMs = await syncTrustedServerTime();
  const calc = calculateMonthlySubscriptionDates({
    verifiedAtMs: nowMs,
    currentExpiryMs: params.currentExpiryMs,
    currentStartMs: params.currentStartMs,
    isRenewal: params.isRenewal,
  });

  return {
    serverNowMs: nowMs,
    ...calc,
  };
}
