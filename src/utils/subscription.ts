import { SELLER_REGISTRATION_FEE_NGN, type PlatformSettings, type Product, type SellerProfile } from '../types/marketplace';
import {
  buildTelUrl,
  formatInternationalWhatsApp,
  normalizeWhatsAppNumber,
  validateAndNormalizeWhatsApp,
} from './formatters';

export const SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN = SELLER_REGISTRATION_FEE_NGN;

export type EffectiveSubscriptionStatus =
  | 'inactive'
  | 'pending'
  | 'active'
  | 'expired'
  | 'suspended';

export interface EvaluatedSellerSubscription {
  status: EffectiveSubscriptionStatus;
  isActive: boolean;
  isExpired: boolean;
  isPending: boolean;
  isSuspended: boolean;
  isSample: boolean;
  startDateMs: number | null;
  expiryDateMs: number | null;
  lastRenewalDateMs: number | null;
  daysRemaining: number;
  overdueInFirestore: boolean;
}

export interface BuyerWhatsAppRoutingResult {
  contactAvailable: boolean;
  isRoutedToCompany: boolean;
  isSellerExpired: boolean;
  isSellerSuspended: boolean;
  whatsappUrl: string;
  telUrl: string;
  allowDirectCall: boolean;
  targetNumberFormatted: string;
  targetNumberNormalized: string;
  prefilledMessage: string;
  notice?: string;
  unavailableReason?: string;
}

/**
 * Safely converts Firestore Timestamp, Date, ISO string, or epoch milliseconds into epoch ms.
 */
export function timestampToMillis(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    const obj = value as {
      toMillis?: () => number;
      toDate?: () => Date;
      seconds?: number;
      nanoseconds?: number;
      _seconds?: number;
      _nanoseconds?: number;
    };
    if (typeof obj.toMillis === 'function') {
      const ms = obj.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof obj.toDate === 'function') {
      const ms = obj.toDate().getTime();
      return Number.isFinite(ms) ? ms : null;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    const nanos =
      typeof obj.nanoseconds === 'number'
        ? obj.nanoseconds
        : typeof obj._nanoseconds === 'number'
        ? obj._nanoseconds
        : 0;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return secs * 1000 + Math.floor(nanos / 1_000_000);
    }
  }
  return null;
}

/**
 * Adds exactly one calendar month in UTC, clamping end-of-month dates cleanly
 * (e.g. Jan 31 -> Feb 28/29, Mar 31 -> Apr 30, Aug 31 -> Sep 30).
 */
export function addOneCalendarMonthUtc(baseDate: Date): Date {
  const year = baseDate.getUTCFullYear();
  const month = baseDate.getUTCMonth();
  const day = baseDate.getUTCDate();
  const hours = baseDate.getUTCHours();
  const minutes = baseDate.getUTCMinutes();
  const seconds = baseDate.getUTCSeconds();
  const ms = baseDate.getUTCMilliseconds();

  const targetMonthIndex = month + 1;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);

  return new Date(
    Date.UTC(targetYear, targetMonth, clampedDay, hours, minutes, seconds, ms)
  );
}

export interface SubscriptionDateCalculation {
  startMs: number;
  expiryMs: number;
  baseFromMs: number;
  isEarlyRenewal: boolean;
}

/**
 * Authoritative subscription start & expiration calculator:
 * - Initial approval: starts at verifiedAtMs, expires 1 calendar month later.
 * - Early renewal (currentExpiryMs > verifiedAtMs): preserves remaining time and extends 1 calendar month from currentExpiryMs.
 * - Expired renewal (currentExpiryMs <= verifiedAtMs): restarts from verifiedAtMs and expires 1 calendar month later.
 */
export function calculateMonthlySubscriptionDates(params: {
  verifiedAtMs: number;
  currentExpiryMs?: number | null;
  currentStartMs?: number | null;
  isRenewal: boolean;
}): SubscriptionDateCalculation {
  const { verifiedAtMs, currentExpiryMs, currentStartMs, isRenewal } = params;

  if (!isRenewal || !currentExpiryMs || currentExpiryMs <= verifiedAtMs) {
    const startMs = verifiedAtMs;
    const expiryMs = addOneCalendarMonthUtc(new Date(verifiedAtMs)).getTime();
    return {
      startMs,
      expiryMs,
      baseFromMs: verifiedAtMs,
      isEarlyRenewal: false,
    };
  }

  // Early renewal: extend from currentExpiryMs so seller never loses paid remaining days
  const startMs = currentStartMs && currentStartMs > 0 ? currentStartMs : verifiedAtMs;
  const expiryMs = addOneCalendarMonthUtc(new Date(currentExpiryMs)).getTime();
  return {
    startMs,
    expiryMs,
    baseFromMs: currentExpiryMs,
    isEarlyRenewal: true,
  };
}

/**
 * Evaluates a seller's subscription against trusted server time (never untrusted client clocks when supplied).
 */
export function evaluateSellerSubscription(
  seller: SellerProfile | null | undefined,
  trustedServerNowMs: number
): EvaluatedSellerSubscription {
  if (!seller) {
    return {
      status: 'inactive',
      isActive: false,
      isExpired: false,
      isPending: false,
      isSuspended: false,
      isSample: false,
      startDateMs: null,
      expiryDateMs: null,
      lastRenewalDateMs: null,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  const startDateMs = timestampToMillis(seller.subscriptionStartDate);
  const expiryDateMs = timestampToMillis(seller.subscriptionExpiryDate);
  const lastRenewalDateMs = timestampToMillis(seller.lastRenewalDate);

  if (seller.status === 'suspended') {
    return {
      status: 'suspended',
      isActive: false,
      isExpired: false,
      isPending: false,
      isSuspended: true,
      isSample: Boolean(seller.isSample),
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  if (seller.isSample === true && seller.status === 'approved') {
    return {
      status: 'active',
      isActive: true,
      isExpired: false,
      isPending: false,
      isSuspended: false,
      isSample: true,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 30,
      overdueInFirestore: false,
    };
  }

  if (seller.status === 'rejected') {
    return {
      status: 'inactive',
      isActive: false,
      isExpired: false,
      isPending: false,
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  if (seller.status !== 'approved') {
    const isPending =
      seller.sellerApplicationStatus === 'pending_verification' ||
      seller.paymentStatus === 'pending' ||
      seller.paymentStatus === 'pending_verification';
    return {
      status: isPending ? 'pending' : 'inactive',
      isActive: false,
      isExpired: false,
      isPending,
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  // Seller account is approved: check monthly subscription status & server-time expiry
  if (seller.subscriptionStatus === 'expired') {
    return {
      status: 'expired',
      isActive: false,
      isExpired: true,
      isPending: false,
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  if (seller.subscriptionStatus === 'inactive' || seller.subscriptionStatus === 'pending') {
    return {
      status: 'expired',
      isActive: false,
      isExpired: true,
      isPending: seller.subscriptionStatus === 'pending',
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: false,
    };
  }

  if (expiryDateMs === null) {
    // Missing subscription expiry on a real approved seller -> treat as expired so no free lifetime access leaks
    return {
      status: 'expired',
      isActive: false,
      isExpired: true,
      isPending: false,
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs: null,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: seller.subscriptionStatus === 'active',
    };
  }

  if (trustedServerNowMs >= expiryDateMs) {
    return {
      status: 'expired',
      isActive: false,
      isExpired: true,
      isPending: false,
      isSuspended: false,
      isSample: false,
      startDateMs,
      expiryDateMs,
      lastRenewalDateMs,
      daysRemaining: 0,
      overdueInFirestore: seller.subscriptionStatus === 'active',
    };
  }

  const remainingMs = Math.max(0, expiryDateMs - trustedServerNowMs);
  const daysRemaining = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));

  return {
    status: 'active',
    isActive: true,
    isExpired: false,
    isPending: false,
    isSuspended: false,
    isSample: false,
    startDateMs,
    expiryDateMs,
    lastRenewalDateMs,
    daysRemaining,
    overdueInFirestore: false,
  };
}

/**
 * Formats a timestamp/epoch ms safely in UTC/en-NG friendly human-readable format.
 */
export function formatSubscriptionDate(value: unknown): string {
  const ms = timestampToMillis(value);
  if (ms === null) return 'Not set';
  return new Date(ms).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Resolves the buyer WhatsApp & Call CTA dynamically based on the seller's live subscription status:
 * - Active subscription -> routes directly to the seller's own registered WhatsApp & allows direct Call.
 * - Expired subscription -> routes WhatsApp to the official CAMPUS MARKET company WhatsApp configured in Admin PlatformSettings,
 *   with a product-specific enquiry message requesting CAMPUS MARKET support to confirm availability/reach the seller.
 *   Never falls back to an expired seller's number if company WhatsApp is unconfigured!
 */
export function resolveBuyerProductContact(params: {
  product: Pick<
    Product,
    'name' | 'price' | 'currency' | 'storeName' | 'sellerWhatsapp' | 'isSample'
  > &
    Partial<Pick<Product, 'sellerId' | 'status' | 'sellerName'>>;
  seller: SellerProfile | null | undefined;
  platformSettings: Pick<PlatformSettings, 'companyWhatsappNumber'>;
  trustedServerNowMs: number;
  formattedDisplayPrice: string;
}): BuyerWhatsAppRoutingResult {
  const { product, seller, platformSettings, trustedServerNowMs, formattedDisplayPrice } =
    params;

  const isSoleOwnerListing =
    !seller && (product.sellerId === 'admin' || product.status === 'live');
  const safeStoreName = (
    seller?.storeName ||
    product.storeName ||
    product.sellerName ||
    'ONE STOP SHOP'
  ).trim();
  const safeProductName = (product.name || 'ONE STOP SHOP Item').trim();

  // Determine effective seller status
  const sub = seller
    ? evaluateSellerSubscription(seller, trustedServerNowMs)
    : product.isSample || isSoleOwnerListing
    ? evaluateSellerSubscription(
        {
          uid: product.sellerId || 'admin',
          storeName: safeStoreName,
          whatsappNumber:
            product.sellerWhatsapp || platformSettings.companyWhatsappNumber || '',
          location: 'Online Store',
          status: 'approved',
          isSample: true,
        },
        trustedServerNowMs
      )
    : null;

  // Suspended seller: disable contact
  if (sub?.isSuspended) {
    return {
      contactAvailable: false,
      isRoutedToCompany: false,
      isSellerExpired: false,
      isSellerSuspended: true,
      whatsappUrl: '',
      telUrl: '',
      allowDirectCall: false,
      targetNumberFormatted: '',
      targetNumberNormalized: '',
      prefilledMessage: '',
      unavailableReason:
        'This seller store is currently suspended by ONE STOP SHOP administration.',
    };
  }

  // Active seller (or active sample showcase / sole-owner admin listing) -> route directly to store/owner WhatsApp
  if (sub?.isActive) {
    const rawSellerNum =
      seller?.whatsappNumber ||
      product.sellerWhatsapp ||
      (isSoleOwnerListing ? platformSettings.companyWhatsappNumber || '' : '');
    const validation = validateAndNormalizeWhatsApp(rawSellerNum);
    if (!validation.valid) {
      return {
        contactAvailable: false,
        isRoutedToCompany: false,
        isSellerExpired: false,
        isSellerSuspended: false,
        whatsappUrl: '',
        telUrl: '',
        allowDirectCall: false,
        targetNumberFormatted: '',
        targetNumberNormalized: '',
        prefilledMessage: '',
        unavailableReason:
          'No valid phone or WhatsApp number is currently configured for this listing.',
      };
    }

    const message = `Hello ${safeStoreName}, I found your "${safeProductName}" on ONE STOP SHOP listed at ${formattedDisplayPrice}. Is it still available for purchase or direct delivery?`;
    return {
      contactAvailable: true,
      isRoutedToCompany: false,
      isSellerExpired: false,
      isSellerSuspended: false,
      whatsappUrl: `https://wa.me/${validation.normalized}?text=${encodeURIComponent(message)}`,
      telUrl: buildTelUrl(validation.normalized),
      allowDirectCall: true,
      targetNumberFormatted: formatInternationalWhatsApp(validation.normalized),
      targetNumberNormalized: validation.normalized,
      prefilledMessage: message,
    };
  }

  // Seller subscription is expired or inactive -> MUST route via official CAMPUS MARKET company WhatsApp (NEVER fall back to expired seller number)
  const companyRaw = (platformSettings.companyWhatsappNumber || '').trim();
  const companyValidation = companyRaw
    ? validateAndNormalizeWhatsApp(companyRaw)
    : { valid: false, normalized: '', formatted: '' };

  if (!companyValidation.valid) {
    return {
      contactAvailable: false,
      isRoutedToCompany: true,
      isSellerExpired: true,
      isSellerSuspended: false,
      whatsappUrl: '',
      telUrl: '',
      allowDirectCall: false,
      targetNumberFormatted: '',
      targetNumberNormalized: '',
      prefilledMessage: '',
      notice: 'Seller availability must be confirmed through CAMPUS MARKET.',
      unavailableReason:
        'Official CAMPUS MARKET support WhatsApp contact is not configured yet. Direct seller contact is temporarily disabled while the seller subscription is expired.',
    };
  }

  const companyNormalized = normalizeWhatsAppNumber(companyValidation.normalized);
  const companyFormatted = formatInternationalWhatsApp(companyNormalized);
  const enquiryMessage = `Hello CAMPUS MARKET, I am interested in the ${safeProductName} listed on your marketplace. Please help me contact the seller or confirm availability.`;

  return {
    contactAvailable: true,
    isRoutedToCompany: true,
    isSellerExpired: true,
    isSellerSuspended: false,
    whatsappUrl: `https://wa.me/${companyNormalized}?text=${encodeURIComponent(enquiryMessage)}`,
    telUrl: buildTelUrl(companyNormalized),
    allowDirectCall: false,
    targetNumberFormatted: companyFormatted,
    targetNumberNormalized: companyNormalized,
    prefilledMessage: enquiryMessage,
    notice:
      'Seller availability must be confirmed through CAMPUS MARKET. Messages for this listing are handled via the official CAMPUS MARKET support desk.',
  };
}
