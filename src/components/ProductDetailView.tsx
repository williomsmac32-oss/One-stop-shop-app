import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CreditCard,
  ExternalLink,
  Heart,
  Loader2,
  Maximize2,
  PhoneCall,
  Share2,
  X,
} from 'lucide-react';
import {
  convertToNgn,
  CURRENCY_OPTIONS,
  useExchangeRates,
} from '../services/currencyService';
import {
  DEFAULT_STORE_WHATSAPP_NUMBER,
  recordUserWhatsAppOrder,
  subscribeStoreWhatsAppNumber,
} from '../services/marketplaceService';
import {
  ensurePaystackInlineScript,
  initializePaystackPayment,
  openPaystackInlineModal,
  verifyPaystackPayment,
  type PaystackInitializeResponse,
} from '../services/paystackService';
import { auth } from '../lib/firebase';
import type {
  CurrencyCode,
  PlatformSettings,
  Product,
  UserBuyerProfile,
} from '../types/marketplace';
import {
  formatAvailability,
  formatCurrencyValue,
  formatStorefrontPrice,
  normalizeWhatsAppNumber,
} from '../utils/formatters';
import { ProductImage, WhatsAppIcon } from './CampusMarketLogo';
import { useToast } from './Toast';

interface ProductDetailViewProps {
  product: Product;
  userId?: string | null;
  userEmail?: string;
  buyerProfile?: UserBuyerProfile | null;
  platformSettings?: PlatformSettings;
  storeWhatsappNumber?: string;
  trustedNowMs?: number;
  displayCurrency: CurrencyCode;
  onChangeCurrency: (c: CurrencyCode) => void;
  isFavorite: boolean;
  onToggleFavorite: (productId: string) => void;
  onRequireAuth?: () => void;
  onBack: () => void;
}

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  product,
  userId,
  userEmail,
  buyerProfile,
  storeWhatsappNumber,
  displayCurrency,
  onChangeCurrency,
  isFavorite,
  onToggleFavorite,
  onRequireAuth,
  onBack,
}) => {
  const { showToast } = useToast();
  const safeProductId = product?.id || '';
  const safeProductName = product?.name || 'Product';
  const safePrice = Number.isFinite(Number(product?.price)) ? Number(product.price) : 0;
  const safeOriginalPrice =
    typeof product?.originalPrice === 'number' && Number.isFinite(product.originalPrice)
      ? product.originalPrice
      : undefined;
  const isOnSale = safeOriginalPrice !== undefined && safeOriginalPrice > safePrice;
  const safeCurrency = product?.currency || 'NGN';
  const safeDescription =
    (product?.description || '').trim() || 'No description provided for this product.';

  const exchangeRates = useExchangeRates();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [payingWithPaystack, setPayingWithPaystack] = useState(false);
  const [paystackSession, setPaystackSession] =
    useState<PaystackInitializeResponse | null>(null);
  const [globalWhatsappNumber, setGlobalWhatsappNumber] = useState<string>(() => {
    const initial = normalizeWhatsAppNumber(storeWhatsappNumber || '');
    return /^[0-9]{7,15}$/.test(initial) ? initial : DEFAULT_STORE_WHATSAPP_NUMBER;
  });

  useEffect(() => {
    setLightboxOpen(false);
    setPaystackSession(null);
  }, [safeProductId]);

  useEffect(() => {
    const normalizedProp = normalizeWhatsAppNumber(storeWhatsappNumber || '');
    if (/^[0-9]{7,15}$/.test(normalizedProp)) {
      setGlobalWhatsappNumber(normalizedProp);
    }
  }, [storeWhatsappNumber]);

  useEffect(() => {
    const unsubStoreWhatsapp = subscribeStoreWhatsAppNumber((num) => {
      const normalized = normalizeWhatsAppNumber(num || '');
      setGlobalWhatsappNumber(
        /^[0-9]{7,15}$/.test(normalized) ? normalized : DEFAULT_STORE_WHATSAPP_NUMBER
      );
    });
    return () => {
      unsubStoreWhatsapp();
    };
  }, []);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen]);

  const imageUrl = typeof product?.imageUrl === 'string' ? product.imageUrl.trim() : '';

  const baseAmountNgn = useMemo(
    () =>
      safeCurrency === 'NGN'
        ? safePrice
        : convertToNgn(safePrice, safeCurrency, exchangeRates),
    [safePrice, safeCurrency, exchangeRates]
  );

  const formattedDisplayPrice = formatStorefrontPrice(
    safePrice,
    safeCurrency,
    displayCurrency,
    exchangeRates
  );
  const formattedNgnCharge = formatCurrencyValue(baseAmountNgn, 'NGN');
  const availabilityText = formatAvailability(
    product?.availability || 'in_stock',
    product?.stock
  );
  const isOut = product?.availability === 'out_of_stock' || product?.stock === 0;

  const detailRows = useMemo(() => {
    const specs =
      product?.specifications && typeof product.specifications === 'object'
        ? product.specifications
        : undefined;
    const rows: { label: string; value: string }[] = [];
    if (product?.categoryName) {
      rows.push({ label: 'Category', value: product.categoryName });
    }
    if (product?.condition) {
      rows.push({ label: 'Condition', value: product.condition });
    }
    rows.push({ label: 'Status', value: availabilityText });
    if (specs?.usageAge) rows.push({ label: 'Usage', value: specs.usageAge });
    if (specs?.warrantyInfo) rows.push({ label: 'Warranty', value: specs.warrantyInfo });
    if (specs?.includedAccessories) {
      rows.push({ label: 'Included', value: specs.includedAccessories });
    }
    if (specs?.deliveryInfo) {
      rows.push({ label: 'Delivery', value: specs.deliveryInfo });
    }
    return rows.slice(0, 6);
  }, [product?.categoryName, product?.condition, product?.specifications, availabilityText]);

  const activeWhatsappNumber =
    /^[0-9]{7,15}$/.test(globalWhatsappNumber)
      ? globalWhatsappNumber
      : DEFAULT_STORE_WHATSAPP_NUMBER;

  const whatsappOrderText = imageUrl
    ? `Hello, I want to order ${safeProductName} for ${formattedDisplayPrice}. Here is the image: ${imageUrl}`
    : `Hello, I want to order ${safeProductName} for ${formattedDisplayPrice}.`;

  const chatWhatsappUrl = `https://wa.me/${activeWhatsappNumber}?text=${encodeURIComponent(
    whatsappOrderText
  )}`;

  const callWhatsappUrl = `https://wa.me/${activeWhatsappNumber}`;

  const isAuthenticatedUser = Boolean(userId || auth.currentUser?.uid);

  const handleRecordWhatsAppOrder = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const activeUid = userId || auth.currentUser?.uid;
    if (!activeUid) {
      e.preventDefault();
      showToast('Please sign in to place an order', 'info');
      onRequireAuth?.();
      return;
    }
    try {
      void recordUserWhatsAppOrder({
        uid: activeUid,
        productId: safeProductId,
        productName: safeProductName,
        price: formattedDisplayPrice,
        numericPrice: safePrice,
        currency: displayCurrency,
        imageUrl,
        whatsappNumber: activeWhatsappNumber,
      });
    } catch {
      // Non-blocking order log
    }
  };

  const handlePayWithPaystack = async () => {
    const activeUid = userId || auth.currentUser?.uid;
    if (!activeUid) {
      showToast('Please sign in to pay for this item', 'info');
      onRequireAuth?.();
      return;
    }
    if (isOut) {
      showToast('This item is currently out of stock.', 'error');
      return;
    }
    const customerEmail = String(
      userEmail || buyerProfile?.email || auth.currentUser?.email || ''
    ).trim();
    if (!customerEmail) {
      showToast('An email address on your account is required for Paystack checkout.', 'error');
      onRequireAuth?.();
      return;
    }

    setPayingWithPaystack(true);
    const envPublicKey = String(
      import.meta.env.VITE_PAYSTACK_PUBLIC_KEY || ''
    ).trim();

    try {
      const callbackUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}/?product=${encodeURIComponent(safeProductId)}`
          : undefined;

      // Start loading https://js.paystack.co/v1/inline.js in parallel
      const inlineReadyPromise = ensurePaystackInlineScript().catch(() => null);

      let session: PaystackInitializeResponse | null = null;
      let initError: unknown = null;

      try {
        // Always send the NGN base amount to Paystack (converted to kobo on server, currency: 'NGN')
        session = await initializePaystackPayment({
          email: customerEmail,
          amountNgn: baseAmountNgn,
          productId: safeProductId,
          productName: safeProductName,
          displayCurrency,
          displayFormattedPrice: formattedDisplayPrice,
          country: buyerProfile?.country,
          callbackUrl,
        });
      } catch (err) {
        initError = err;
      }

      const activePublicKey = String(
        session?.publicKey || envPublicKey || ''
      ).trim();

      if (session) {
        void recordUserWhatsAppOrder({
          uid: activeUid,
          productId: safeProductId,
          productName: safeProductName,
          price: formattedNgnCharge,
          numericPrice: Math.round(baseAmountNgn),
          currency: 'NGN',
          imageUrl,
        });

        const paystackPop = await inlineReadyPromise;
        if (activePublicKey && paystackPop) {
          await openPaystackInlineModal({
            publicKey: activePublicKey,
            email: customerEmail,
            amountNgn: session.amountNgn,
            reference: session.reference,
            productId: safeProductId,
            productName: safeProductName,
            displayCurrency,
            displayFormattedPrice: formattedDisplayPrice,
            country: buyerProfile?.country,
            onSuccess: (confirmedRef) => {
              void verifyPaystackPayment(confirmedRef)
                .then((res) => {
                  if (res.verified) {
                    showToast(`Payment confirmed! Ref: ${res.reference}`, 'success');
                  } else {
                    showToast(`Paystack payment status: ${res.status}`, 'info');
                  }
                })
                .catch(() => {
                  showToast(`Payment submitted! Ref: ${confirmedRef}`, 'success');
                });
            },
            onCancel: () => {
              showToast('Paystack checkout was closed.', 'info');
            },
          });
          return;
        }

        let isFramed = false;
        try {
          isFramed = window.top !== window.self;
        } catch {
          isFramed = true;
        }

        if (!isFramed) {
          window.location.assign(session.authorizationUrl);
          return;
        }

        setPaystackSession(session);
        return;
      }

      // Fallback: if /api/paystack/initialize failed but a client public key is set, launch Paystack Inline directly
      if (envPublicKey) {
        await ensurePaystackInlineScript();
        const fallbackRef = `OSS_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2, 8)
          .toUpperCase()}`;

        void recordUserWhatsAppOrder({
          uid: activeUid,
          productId: safeProductId,
          productName: safeProductName,
          price: formattedNgnCharge,
          numericPrice: Math.round(baseAmountNgn),
          currency: 'NGN',
          imageUrl,
        });

        await openPaystackInlineModal({
          publicKey: envPublicKey,
          email: customerEmail,
          amountNgn: baseAmountNgn,
          reference: fallbackRef,
          productId: safeProductId,
          productName: safeProductName,
          displayCurrency,
          displayFormattedPrice: formattedDisplayPrice,
          country: buyerProfile?.country,
          onSuccess: (confirmedRef) => {
            showToast(`Payment successful! Ref: ${confirmedRef}`, 'success');
          },
          onCancel: () => {
            showToast('Paystack checkout was closed.', 'info');
          },
        });
        return;
      }

      throw initError instanceof Error
        ? initError
        : new Error('Unable to start Paystack payment right now.');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Unable to start Paystack payment right now.',
        'error'
      );
    } finally {
      setPayingWithPaystack(false);
    }
  };

  const handleShareProduct = async () => {
    const shareUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/?product=${encodeURIComponent(safeProductId)}`
        : '';
    const shareText = `${safeProductName} — ${formattedDisplayPrice} on ONE STOP SHOP`;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: safeProductName,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
        // Fallback to clipboard below when native share is blocked (e.g. iframe/desktop)
      }
    }

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(shareUrl);
        showToast('Link copied to clipboard!', 'success');
        return;
      }
    } catch {
      // Fallback textarea copy below
    }

    try {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      showToast('Link copied to clipboard!', 'success');
    } catch {
      showToast('Unable to copy product link.', 'error');
    }
  };

  return (
    <div className="h-[100dvh] w-full max-w-md mx-auto overflow-hidden flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Compact Top Bar */}
      <header className="shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4">
        <div className="max-w-md mx-auto h-12 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-600 hover:text-[#1E3A8A] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleShareProduct}
              aria-label="Share product"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-[#1E3A8A] hover:bg-[#EFF6FF] hover:border-[#BFDBFE] text-xs font-semibold transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Share</span>
            </button>

            <button
              type="button"
              onClick={() => safeProductId && onToggleFavorite(safeProductId)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                isFavorite
                  ? 'border-[#2563EB] bg-[#2563EB] text-white'
                  : 'border-slate-200 bg-white text-[#1E3A8A] hover:bg-[#EFF6FF] hover:border-[#BFDBFE]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
              <span>{isFavorite ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Top (20-30% of screen height): Centered Compact Product Image */}
      <div className="shrink-0 h-[24dvh] min-h-[132px] max-h-[210px] w-full px-4 pt-2.5 pb-1.5 flex items-center justify-center">
        <div className="relative h-full aspect-[4/3] max-w-[230px] sm:max-w-[280px] rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs select-none">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="Open full-screen image viewer"
            className="w-full h-full block cursor-zoom-in focus-visible:outline-none"
          >
            <ProductImage
              src={imageUrl}
              alt={safeProductName}
              className="w-full h-full object-cover"
            />
          </button>

          {isOnSale && (
            <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold tracking-wider uppercase shadow-sm pointer-events-none">
              SALE
            </span>
          )}

          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="Zoom image"
            className="absolute bottom-2 right-2 p-1.5 rounded-lg bg-[#0F172A]/75 text-white hover:bg-[#0F172A] transition-colors cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Middle (45-55% of screen height): Product Name, Price, Details & Description */}
      <div className="flex-1 min-h-0 w-full max-w-md mx-auto px-4 py-1.5 flex flex-col">
        <div className="flex-1 min-h-0 rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 flex flex-col gap-2.5 shadow-[0_4px_20px_rgba(15,23,42,0.04)] overflow-hidden">
          {/* Category & Availability Strip */}
          <div className="shrink-0 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider">
            <span className="text-[#2563EB] truncate">
              {product?.categoryName || 'Store'}
              {product?.condition ? ` · ${product.condition}` : ''}
            </span>
            <span
              className={`shrink-0 ${
                isOut ? 'text-rose-600' : 'text-[#2563EB]'
              }`}
            >
              {availabilityText}
            </span>
          </div>

          {/* Product Name & Price */}
          <div className="shrink-0 flex items-start justify-between gap-3 pb-2 border-b border-slate-100">
            <h1 className="font-display font-extrabold text-base sm:text-xl text-[#0F172A] leading-snug line-clamp-2">
              {safeProductName}
            </h1>

            <div className="shrink-0 text-right space-y-1">
              <div className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
                {isOnSale && safeOriginalPrice !== undefined && (
                  <span className="font-mono text-xs sm:text-sm text-gray-400 line-through tabular-nums">
                    {formatStorefrontPrice(
                      safeOriginalPrice,
                      safeCurrency,
                      displayCurrency,
                      exchangeRates
                    )}
                  </span>
                )}
                <p className="font-mono font-bold text-base sm:text-xl text-[#1E3A8A] tabular-nums leading-none">
                  {formattedDisplayPrice}
                </p>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                <label htmlFor="pdp-currency" className="sr-only">
                  Country and Currency
                </label>
                <select
                  id="pdp-currency"
                  aria-label="Select country and currency"
                  value={displayCurrency}
                  onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
                  className="px-2 py-0.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-[#0F172A] bg-[#F8FAFC] focus:outline-none focus:border-[#2563EB] cursor-pointer"
                >
                  {CURRENCY_OPTIONS.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.shortLabel}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Condensed Product Details */}
          {detailRows.length > 0 && (
            <dl className="shrink-0 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {detailRows.map((row) => (
                <div
                  key={row.label}
                  className="px-2.5 py-1.5 rounded-xl bg-[#F8FAFC] border border-slate-200/80 min-w-0"
                >
                  <dt className="text-[10px] uppercase tracking-wide text-slate-500 truncate">
                    {row.label}
                  </dt>
                  <dd className="text-xs font-semibold text-[#0F172A] truncate">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          {/* Description (Scrolls ONLY inside this block if long) */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden pt-0.5">
            <h2 className="shrink-0 font-display font-bold text-xs uppercase tracking-wide text-slate-500 mb-1">
              Description
            </h2>
            <div className="flex-1 min-h-0 overflow-y-auto pr-1">
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line">
                {safeDescription}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom (Fixed at bottom): Pay with Paystack + WhatsApp Actions */}
      <div className="shrink-0 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-2.5 sm:py-3 shadow-[0_-6px_24px_rgba(15,23,42,0.06)]">
        <div className="max-w-md mx-auto grid grid-cols-3 gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handlePayWithPaystack}
            disabled={payingWithPaystack || isOut}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-display font-semibold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap cursor-pointer"
          >
            {payingWithPaystack ? (
              <Loader2 className="w-4 h-4 shrink-0 animate-spin" />
            ) : (
              <CreditCard className="w-4 h-4 shrink-0" />
            )}
            <span>{payingWithPaystack ? 'Starting...' : 'Pay'}</span>
          </button>

          <a
            href={isAuthenticatedUser ? chatWhatsappUrl : '#signin-required'}
            target={isAuthenticatedUser ? '_blank' : undefined}
            rel={isAuthenticatedUser ? 'noopener noreferrer' : undefined}
            onClick={handleRecordWhatsAppOrder}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white font-display font-semibold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap"
          >
            <WhatsAppIcon className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">WhatsApp</span>
            <span className="hidden sm:inline">Order on WhatsApp</span>
          </a>

          <a
            href={isAuthenticatedUser ? callWhatsappUrl : '#signin-required'}
            target={isAuthenticatedUser ? '_blank' : undefined}
            rel={isAuthenticatedUser ? 'noopener noreferrer' : undefined}
            onClick={handleRecordWhatsAppOrder}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-2.5 rounded-xl border-2 border-[#2563EB] bg-white hover:bg-[#EFF6FF] text-[#2563EB] font-display font-semibold text-xs sm:text-sm transition-colors whitespace-nowrap"
          >
            <PhoneCall className="w-4 h-4 shrink-0" />
            <span className="sm:hidden">Call</span>
            <span className="hidden sm:inline">Call on WhatsApp</span>
          </a>
        </div>
      </div>

      {/* Paystack Checkout Modal (when inside preview iframe or awaiting secure checkout launch) */}
      {paystackSession && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Paystack checkout"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-lg text-[#0F172A]">
                  Pay with Paystack
                </h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {safeProductName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaystackSession(null)}
                aria-label="Close Paystack checkout"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-3.5 space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <span>Storefront display</span>
                <span className="font-mono font-semibold text-[#0F172A]">
                  {formattedDisplayPrice}
                </span>
              </div>
              <div className="flex items-center justify-between text-[#1E3A8A] font-semibold">
                <span>Paystack charge (NGN)</span>
                <span className="font-mono">{formattedNgnCharge}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Reference</span>
                <span className="font-mono">{paystackSession.reference}</span>
              </div>
            </div>

            <p className="text-xs text-slate-500 leading-relaxed">
              Paystack processes your payment in Nigerian Naira ({formattedNgnCharge}). Converted prices are for display only.
            </p>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPaystackSession(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <a
                href={paystackSession.authorizationUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPaystackSession(null)}
                className="flex-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition-colors"
              >
                <span>Continue to Paystack</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox Modal */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/92 flex flex-col items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Product image viewer"
        >
          <div className="w-full max-w-4xl flex items-center justify-between text-white mb-3">
            <span className="text-xs sm:text-sm font-medium truncate">
              {safeProductName}
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close fullscreen image"
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="relative w-full max-w-4xl max-h-[75vh] aspect-[4/3] rounded-2xl overflow-hidden bg-black/40 flex items-center justify-center">
            <ProductImage
              src={imageUrl}
              alt={safeProductName}
              className="w-full h-full object-contain"
            />
          </div>
        </div>
      )}
    </div>
  );
};
