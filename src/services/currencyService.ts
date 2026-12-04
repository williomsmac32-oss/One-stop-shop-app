import { useEffect, useState } from 'react';
import type { CurrencyCode } from '../types/marketplace';

export const EXCHANGE_RATE_API_URL = 'https://open.er-api.com/v6/latest/NGN';
const EXCHANGE_RATES_CACHE_KEY = 'onestopshop_exchange_rates_ngn_v1';
export const DISPLAY_CURRENCY_STORAGE_KEY = 'onestopshop_display_currency_v1';
export const SELECTED_COUNTRY_STORAGE_KEY = 'onestopshop_selected_country_v1';
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

export type ExchangeRatesMap = {
  NGN: number;
} & Partial<Record<Exclude<CurrencyCode, 'NGN'>, number>>;

export interface CountryOption {
  name: string;
  currency: CurrencyCode;
}

export const COUNTRY_OPTIONS: CountryOption[] = [
  { name: 'Nigeria', currency: 'NGN' },
  { name: 'United States', currency: 'USD' },
  { name: 'United Kingdom', currency: 'GBP' },
  { name: 'Ghana', currency: 'GHS' },
  { name: 'Canada', currency: 'CAD' },
  { name: 'Germany', currency: 'EUR' },
  { name: 'France', currency: 'EUR' },
  { name: 'Ireland', currency: 'EUR' },
  { name: 'Netherlands', currency: 'EUR' },
  { name: 'South Africa', currency: 'USD' },
  { name: 'Other', currency: 'USD' },
];

export interface CountryCurrencyOption {
  country: string;
  code: CurrencyCode;
  label: string;
  shortLabel: string;
  symbol: string;
}

export const CURRENCY_OPTIONS: CountryCurrencyOption[] = [
  {
    country: 'Nigeria',
    code: 'NGN',
    label: 'Nigeria · NGN (₦)',
    shortLabel: 'NG · NGN (₦)',
    symbol: '₦',
  },
  {
    country: 'United States',
    code: 'USD',
    label: 'United States · USD ($)',
    shortLabel: 'US · USD ($)',
    symbol: '$',
  },
  {
    country: 'United Kingdom',
    code: 'GBP',
    label: 'United Kingdom · GBP (£)',
    shortLabel: 'UK · GBP (£)',
    symbol: '£',
  },
  {
    country: 'Ghana',
    code: 'GHS',
    label: 'Ghana · GHS (₵)',
    shortLabel: 'GH · GHS (₵)',
    symbol: '₵',
  },
  {
    country: 'Europe',
    code: 'EUR',
    label: 'Europe · EUR (€)',
    shortLabel: 'EU · EUR (€)',
    symbol: '€',
  },
  {
    country: 'Canada',
    code: 'CAD',
    label: 'Canada · CAD (CA$)',
    shortLabel: 'CA · CAD (CA$)',
    symbol: 'CA$',
  },
];

const SUPPORTED_FOREIGN_CURRENCIES: Exclude<CurrencyCode, 'NGN'>[] = [
  'USD',
  'GBP',
  'GHS',
  'EUR',
  'CAD',
];

interface CachedRatesPayload {
  base: 'NGN';
  rates: ExchangeRatesMap;
  fetchedAt: number;
  provider?: string;
}

let inMemoryRates: ExchangeRatesMap = { NGN: 1 };
let inFlightPromise: Promise<ExchangeRatesMap> | null = null;
const rateListeners = new Set<(rates: ExchangeRatesMap) => void>();

export function normalizeCurrencyCode(raw?: unknown): CurrencyCode {
  const upper = String(raw ?? '')
    .trim()
    .toUpperCase();
  if (
    upper === 'NGN' ||
    upper === 'USD' ||
    upper === 'GBP' ||
    upper === 'GHS' ||
    upper === 'EUR' ||
    upper === 'CAD'
  ) {
    return upper;
  }
  return 'NGN';
}

export function getCurrencyForCountry(country: string): CurrencyCode {
  const normalized = String(country ?? '')
    .trim()
    .toLowerCase();
  const match = COUNTRY_OPTIONS.find(
    (option) => option.name.toLowerCase() === normalized
  );
  return match ? match.currency : 'NGN';
}

export function getCountryForCurrency(currency: CurrencyCode): string {
  const safe = normalizeCurrencyCode(currency);
  const match = CURRENCY_OPTIONS.find((option) => option.code === safe);
  return match ? match.country : 'Nigeria';
}

export function saveCurrencySelectionToStorage(
  currency: CurrencyCode,
  country?: string
): void {
  const safeCurrency = normalizeCurrencyCode(currency);
  const resolvedCountry = (country || '').trim() || getCountryForCurrency(safeCurrency);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(DISPLAY_CURRENCY_STORAGE_KEY, safeCurrency);
      window.localStorage.setItem(SELECTED_COUNTRY_STORAGE_KEY, resolvedCountry);
    }
  } catch {
    // Ignore storage access errors
  }
}

export function loadCurrencySelectionFromStorage(): {
  currency: CurrencyCode;
  country: string;
} {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const savedCurrency = window.localStorage.getItem(DISPLAY_CURRENCY_STORAGE_KEY);
      const savedCountry = window.localStorage.getItem(SELECTED_COUNTRY_STORAGE_KEY);
      if (savedCurrency) {
        const currency = normalizeCurrencyCode(savedCurrency);
        return {
          currency,
          country: savedCountry || getCountryForCurrency(currency),
        };
      }
      if (savedCountry) {
        return {
          currency: getCurrencyForCountry(savedCountry),
          country: savedCountry,
        };
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return { currency: 'NGN', country: 'Nigeria' };
}

function sanitizeRatesMap(
  rawRates: Record<string, unknown> | undefined
): ExchangeRatesMap {
  const next: ExchangeRatesMap = { NGN: 1 };
  for (const code of SUPPORTED_FOREIGN_CURRENCIES) {
    const num = Number(rawRates?.[code]);
    if (Number.isFinite(num) && num > 0) {
      next[code] = num;
    }
  }
  return next;
}

function readCachedRatesRecord(): CachedRatesPayload | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(EXCHANGE_RATES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedRatesPayload>;
    if (!parsed || typeof parsed !== 'object' || !parsed.rates) return null;
    const fetchedAt = Number(parsed.fetchedAt);
    if (!Number.isFinite(fetchedAt)) return null;
    const sanitized = sanitizeRatesMap(parsed.rates as Record<string, unknown>);
    if (!sanitized.USD && !sanitized.GBP && !sanitized.GHS) {
      return null;
    }
    return {
      base: 'NGN',
      rates: sanitized,
      fetchedAt,
      provider: typeof parsed.provider === 'string' ? parsed.provider : undefined,
    };
  } catch {
    return null;
  }
}

function writeCachedRatesRecord(payload: CachedRatesPayload): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        EXCHANGE_RATES_CACHE_KEY,
        JSON.stringify(payload)
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

function notifyRateListeners(rates: ExchangeRatesMap): void {
  inMemoryRates = rates;
  rateListeners.forEach((listener) => {
    try {
      listener(rates);
    } catch {
      // Ignore listener errors
    }
  });
}

export function getCachedExchangeRates(): ExchangeRatesMap {
  const cached = readCachedRatesRecord();
  if (cached) {
    inMemoryRates = cached.rates;
    return cached.rates;
  }
  return inMemoryRates;
}

export function subscribeExchangeRates(
  listener: (rates: ExchangeRatesMap) => void
): () => void {
  rateListeners.add(listener);
  return () => {
    rateListeners.delete(listener);
  };
}

export function hasLiveExchangeRate(
  currency: CurrencyCode,
  rates: ExchangeRatesMap = getCachedExchangeRates()
): boolean {
  const safe = normalizeCurrencyCode(currency);
  if (safe === 'NGN') return true;
  const rate = rates?.[safe];
  return typeof rate === 'number' && Number.isFinite(rate) && rate > 0;
}

/**
 * Fetches live NGN exchange rates from https://open.er-api.com/v6/latest/NGN
 * and caches them in localStorage for 1 hour.
 * If the API fails, falls back to valid cached rates or { NGN: 1 } so callers
 * cleanly fall back to the NGN base price.
 */
export async function fetchExchangeRates(
  forceRefresh = false
): Promise<ExchangeRatesMap> {
  const cached = readCachedRatesRecord();
  const now = Date.now();

  if (cached && !forceRefresh && now - cached.fetchedAt < CACHE_TTL_MS) {
    notifyRateListeners(cached.rates);
    return cached.rates;
  }

  if (inFlightPromise && !forceRefresh) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const response = await fetch(EXCHANGE_RATE_API_URL, { method: 'GET' });
      if (!response.ok) {
        throw new Error(`Exchange rate API HTTP ${response.status}`);
      }
      const data = (await response.json()) as {
        result?: string;
        rates?: Record<string, unknown>;
        provider?: string;
      };
      if (data?.result !== 'success' || !data.rates || typeof data.rates !== 'object') {
        throw new Error('Exchange rate API returned invalid payload');
      }

      const rates = sanitizeRatesMap(data.rates);
      if (!rates.USD && !rates.GBP && !rates.GHS) {
        throw new Error('Exchange rate API returned no supported rates');
      }

      writeCachedRatesRecord({
        base: 'NGN',
        rates,
        fetchedAt: Date.now(),
        provider:
          typeof data.provider === 'string'
            ? data.provider
            : EXCHANGE_RATE_API_URL,
      });
      notifyRateListeners(rates);
      return rates;
    } catch {
      const fallbackRates = cached?.rates || { NGN: 1 };
      notifyRateListeners(fallbackRates);
      return fallbackRates;
    }
  })().finally(() => {
    inFlightPromise = null;
  });

  return inFlightPromise;
}

export function useExchangeRates(): ExchangeRatesMap {
  const [rates, setRates] = useState<ExchangeRatesMap>(() => getCachedExchangeRates());

  useEffect(() => {
    const unsub = subscribeExchangeRates(setRates);
    void fetchExchangeRates();
    return unsub;
  }, []);

  return rates;
}

export function convertToNgn(
  amount: number,
  fromCurrency: CurrencyCode = 'NGN',
  rates: ExchangeRatesMap = getCachedExchangeRates()
): number {
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return 0;
  const safeFrom = normalizeCurrencyCode(fromCurrency);
  if (safeFrom === 'NGN') return numeric;
  const rateFromNgn = rates?.[safeFrom];
  if (typeof rateFromNgn !== 'number' || !Number.isFinite(rateFromNgn) || rateFromNgn <= 0) {
    return numeric;
  }
  return numeric / rateFromNgn;
}

export function convertFromNgn(
  amountNgn: number,
  targetCurrency: CurrencyCode = 'NGN',
  rates: ExchangeRatesMap = getCachedExchangeRates()
): { amount: number; currency: CurrencyCode; usedFallback: boolean } {
  const numeric = Number(amountNgn);
  if (!Number.isFinite(numeric)) {
    return { amount: 0, currency: 'NGN', usedFallback: false };
  }
  const safeTarget = normalizeCurrencyCode(targetCurrency);
  if (safeTarget === 'NGN') {
    return { amount: numeric, currency: 'NGN', usedFallback: false };
  }
  const rateFromNgn = rates?.[safeTarget];
  if (typeof rateFromNgn !== 'number' || !Number.isFinite(rateFromNgn) || rateFromNgn <= 0) {
    // Fallback to NGN base price when live API rate is unavailable
    return { amount: numeric, currency: 'NGN', usedFallback: true };
  }
  return {
    amount: numeric * rateFromNgn,
    currency: safeTarget,
    usedFallback: false,
  };
}
