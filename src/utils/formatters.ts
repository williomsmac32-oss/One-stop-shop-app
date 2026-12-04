import {
  convertFromNgn,
  convertToNgn,
  getCachedExchangeRates,
  hasLiveExchangeRate,
  normalizeCurrencyCode,
  type ExchangeRatesMap,
} from '../services/currencyService';
import type { CurrencyCode, ProductAvailability } from '../types/marketplace';

const CURRENCY_LOCALES: Record<CurrencyCode, string> = {
  NGN: 'en-NG',
  USD: 'en-US',
  GBP: 'en-GB',
  GHS: 'en-GH',
  EUR: 'en-IE',
  CAD: 'en-CA',
};

export function formatCurrencyValue(
  amount: number,
  currency: CurrencyCode = 'NGN'
): string {
  const safeAmount = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  const safeCurrency = normalizeCurrencyCode(currency);

  if (safeCurrency === 'NGN') {
    return new Intl.NumberFormat('en-NG', {
      style: 'currency',
      currency: 'NGN',
      maximumFractionDigits: 0,
    }).format(Math.round(safeAmount));
  }

  const maxDigits = safeAmount >= 100 ? 0 : 2;
  return new Intl.NumberFormat(CURRENCY_LOCALES[safeCurrency], {
    style: 'currency',
    currency: safeCurrency,
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(safeAmount);
}

export function formatPrice(
  amountInBase: number,
  baseCurrency: CurrencyCode = 'NGN',
  displayCurrency: CurrencyCode = baseCurrency,
  rates: ExchangeRatesMap = getCachedExchangeRates()
): string {
  const numericAmount = Number(amountInBase);
  const validAmount = Number.isFinite(numericAmount) ? numericAmount : 0;
  const safeBase = normalizeCurrencyCode(baseCurrency);
  const safeDisplay = normalizeCurrencyCode(displayCurrency || safeBase);

  const ngnAmount = convertToNgn(validAmount, safeBase, rates);
  if (safeDisplay === 'NGN' || !hasLiveExchangeRate(safeDisplay, rates)) {
    return formatCurrencyValue(ngnAmount, 'NGN');
  }

  const converted = convertFromNgn(ngnAmount, safeDisplay, rates);
  return formatCurrencyValue(converted.amount, converted.currency);
}

export function formatStorefrontPrice(
  amountInBase: number,
  baseCurrency: CurrencyCode = 'NGN',
  displayCurrency: CurrencyCode = baseCurrency,
  rates: ExchangeRatesMap = getCachedExchangeRates()
): string {
  const numericAmount = Number(amountInBase);
  const validAmount = Number.isFinite(numericAmount) ? numericAmount : 0;
  const safeBase = normalizeCurrencyCode(baseCurrency);
  const safeDisplay = normalizeCurrencyCode(displayCurrency || safeBase);

  const ngnAmount = convertToNgn(validAmount, safeBase, rates);
  const ngnFormatted = formatCurrencyValue(ngnAmount, 'NGN');

  if (safeDisplay === 'NGN' || !hasLiveExchangeRate(safeDisplay, rates)) {
    return ngnFormatted;
  }

  const converted = convertFromNgn(ngnAmount, safeDisplay, rates);
  if (converted.usedFallback) {
    return ngnFormatted;
  }

  const convertedFormatted = formatCurrencyValue(converted.amount, converted.currency);
  return `${ngnFormatted} / ${convertedFormatted}`;
}

export interface WhatsAppValidationResult {
  valid: boolean;
  normalized: string;
  formatted: string;
  error?: string;
}

/**
 * Normalizes a phone number to international digits without '+' or spaces.
 * Converts Nigerian local 11-digit numbers (070, 071, 080, 081, 090, 091) to 234...
 * by removing the leading zero, and strips accidental 2340... prefixes.
 */
export function normalizeWhatsAppNumber(input: string = ''): string {
  const digitsOnly = String(input ?? '').replace(/[^0-9]/g, '');
  if (!digitsOnly) return '';
  if (digitsOnly.startsWith('2340')) {
    return `234${digitsOnly.slice(4)}`;
  }
  if (digitsOnly.startsWith('0')) {
    return `234${digitsOnly.slice(1)}`;
  }
  return digitsOnly;
}

/**
 * Validates Nigerian mobile numbers (local 11-digit 0[789][01]xxxxxxxx or +234[789][01]xxxxxxxx)
 * as well as valid international E.164 numbers (8-15 digits), returning the normalized digits
 * and '+' international display string.
 */
export function validateAndNormalizeWhatsApp(
  input: string = ''
): WhatsAppValidationResult {
  const rawDigits = String(input ?? '').replace(/[^0-9]/g, '');
  if (!rawDigits) {
    return {
      valid: false,
      normalized: '',
      formatted: '',
      error: 'Please enter a WhatsApp phone number.',
    };
  }

  // If entered in Nigerian local format (starts with 0) or +234 format
  if (rawDigits.startsWith('0') || rawDigits.startsWith('234')) {
    const normalized = normalizeWhatsAppNumber(rawDigits);
    if (!/^234[789][01][0-9]{8}$/.test(normalized)) {
      return {
        valid: false,
        normalized,
        formatted: normalized ? `+${normalized}` : '',
        error:
          'Enter a valid 11-digit Nigerian WhatsApp number (e.g., 08012345678) or +234 format (e.g., +2348012345678).',
      };
    }
    return {
      valid: true,
      normalized,
      formatted: `+${normalized}`,
    };
  }

  // Non-Nigerian international number
  if (!/^[1-9][0-9]{7,14}$/.test(rawDigits)) {
    return {
      valid: false,
      normalized: rawDigits,
      formatted: `+${rawDigits}`,
      error: 'Enter a valid international WhatsApp number (8 to 15 digits).',
    };
  }

  return {
    valid: true,
    normalized: rawDigits,
    formatted: `+${rawDigits}`,
  };
}

export function formatInternationalWhatsApp(rawNumber: string = ''): string {
  const normalized = normalizeWhatsAppNumber(rawNumber);
  return normalized ? `+${normalized}` : '';
}

export function isValidWhatsAppNumber(input: string = ''): boolean {
  return validateAndNormalizeWhatsApp(input).valid;
}

export function buildWhatsAppChatUrl(
  rawNumber: string = '',
  productName: string = 'Product',
  storeName?: string,
  formattedPrice?: string
): string {
  const international = normalizeWhatsAppNumber(rawNumber);
  const safeStore = String(storeName ?? '').trim();
  const safeProduct = String(productName ?? 'Product').trim() || 'Product';
  const greeting = safeStore ? `Hello ${safeStore},` : 'Hello,';
  const priceSegment = formattedPrice ? ` listed at ${formattedPrice}` : '';
  const message = `${greeting} I found your "${safeProduct}" on ONE STOP SHOP${priceSegment}. Is it still available for purchase or delivery?`;
  return `https://wa.me/${international}?text=${encodeURIComponent(message)}`;
}

export function buildTelUrl(rawNumber: string = ''): string {
  const international = normalizeWhatsAppNumber(rawNumber);
  return international ? `tel:+${international}` : '';
}

export function formatAvailability(
  availability: ProductAvailability = 'in_stock',
  stock?: number
): string {
  if (availability === 'out_of_stock' || stock === 0) {
    return 'Out of Stock';
  }
  if (availability === 'limited') {
    return stock && stock > 0 ? `Limited Stock · ${stock} left` : 'Limited Stock';
  }
  return stock && stock > 0 ? `In Stock · ${stock} available` : 'In Stock';
}

export function slugify(value: string = ''): string {
  return String(value ?? '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function createSafeId(prefix: string = 'item'): string {
  const cleanPrefix =
    String(prefix ?? 'item')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 20) || 'item';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function formatTimestamp(value: unknown): string {
  if (!value) return 'Just now';
  try {
    const maybeTimestamp = value as { toDate?: () => Date; seconds?: number };
    const date =
      typeof maybeTimestamp.toDate === 'function'
        ? maybeTimestamp.toDate()
        : typeof maybeTimestamp.seconds === 'number'
        ? new Date(maybeTimestamp.seconds * 1000)
        : value instanceof Date
        ? value
        : new Date(String(value));

    if (Number.isNaN(date.getTime())) return 'Recent';
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

export function sanitizeSafeImageUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? '' : trimmed;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('data:image/') ||
    lower.startsWith('blob:')
  ) {
    return trimmed;
  }
  return '';
}

export function isValidSafeMediaUrl(rawUrl?: string | null): boolean {
  return Boolean(sanitizeSafeImageUrl(rawUrl));
}

