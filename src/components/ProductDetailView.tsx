import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  PhoneCall,
  Share2,
  X,
} from 'lucide-react';
import {
  DEFAULT_STORE_WHATSAPP_NUMBER,
  recordUserWhatsAppOrder,
  subscribeStoreWhatsAppNumber,
} from '../services/marketplaceService';
import type { CurrencyCode, PlatformSettings, Product } from '../types/marketplace';
import {
  formatAvailability,
  formatPrice,
  normalizeWhatsAppNumber,
} from '../utils/formatters';
import { ProductImage, WhatsAppIcon } from './CampusMarketLogo';
import { useToast } from './Toast';

interface ProductDetailViewProps {
  product: Product;
  userId?: string | null;
  platformSettings?: PlatformSettings;
  storeWhatsappNumber?: string;
  trustedNowMs?: number;
  displayCurrency: CurrencyCode;
  onChangeCurrency: (c: CurrencyCode) => void;
  isFavorite: boolean;
  onToggleFavorite: (productId: string) => void;
  onBack: () => void;
}

export const ProductDetailView: React.FC<ProductDetailViewProps> = ({
  product,
  userId,
  storeWhatsappNumber,
  displayCurrency,
  onChangeCurrency,
  isFavorite,
  onToggleFavorite,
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

  const [selectedImageIdx, setSelectedImageIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [globalWhatsappNumber, setGlobalWhatsappNumber] = useState<string>(() => {
    const initial = normalizeWhatsAppNumber(storeWhatsappNumber || '');
    return /^[0-9]{7,15}$/.test(initial) ? initial : DEFAULT_STORE_WHATSAPP_NUMBER;
  });

  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    setSelectedImageIdx(0);
    setLightboxOpen(false);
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

  const images = useMemo(() => {
    const rawList = Array.isArray(product?.images)
      ? product.images.filter(
          (img): img is string => typeof img === 'string' && img.trim().length > 0
        )
      : [];
    return rawList.length > 0 ? rawList : [''];
  }, [product?.images]);

  const activeImage = images[selectedImageIdx] || images[0] || '';

  const handlePrevImage = () => {
    setSelectedImageIdx((prev) => (prev === 0 ? images.length - 1 : prev - 1));
  };

  const handleNextImage = () => {
    setSelectedImageIdx((prev) => (prev === images.length - 1 ? 0 : prev + 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null || images.length <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 40) return;
    if (delta < 0) handleNextImage();
    else handlePrevImage();
  };

  const formattedDisplayPrice = formatPrice(safePrice, safeCurrency, displayCurrency);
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

  const chatWhatsappUrl = `https://wa.me/${activeWhatsappNumber}?text=Hi,%20I%20want%20to%20order%20${encodeURIComponent(
    safeProductName
  )}%20for%20${encodeURIComponent(formattedDisplayPrice)}`;

  const callWhatsappUrl = `https://wa.me/${activeWhatsappNumber}`;

  const handleRecordWhatsAppOrder = () => {
    try {
      void recordUserWhatsAppOrder({
        uid: userId,
        productId: safeProductId,
        productName: safeProductName,
        price: formattedDisplayPrice,
        numericPrice: safePrice,
        currency: displayCurrency,
        imageUrl: activeImage,
        whatsappNumber: activeWhatsappNumber,
      });
    } catch {
      // Non-blocking order log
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
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Compact Top Bar */}
      <header className="shrink-0 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4">
        <div className="max-w-2xl mx-auto h-12 flex items-center justify-between gap-3">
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
        <div
          className="relative h-full aspect-[4/3] max-w-[230px] sm:max-w-[280px] rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs select-none"
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            aria-label="Open full-screen image viewer"
            className="w-full h-full block cursor-zoom-in focus-visible:outline-none"
          >
            <ProductImage
              src={activeImage}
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

          {images.length > 1 && (
            <>
              <button
                type="button"
                onClick={handlePrevImage}
                aria-label="Previous image"
                className="absolute left-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-[#0F172A] shadow-sm flex items-center justify-center hover:bg-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleNextImage}
                aria-label="Next image"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-white/90 text-[#0F172A] shadow-sm flex items-center justify-center hover:bg-white cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#0F172A]/55">
                {images.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImageIdx(idx)}
                    aria-label={`View image ${idx + 1}`}
                    className={`h-1.5 rounded-full transition-all cursor-pointer ${
                      idx === selectedImageIdx ? 'w-3.5 bg-white' : 'w-1.5 bg-white/50'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Middle (45-55% of screen height): Product Name, Price, Details & Description */}
      <div className="flex-1 min-h-0 w-full max-w-2xl mx-auto px-4 py-1.5 flex flex-col">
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
                    {formatPrice(safeOriginalPrice, safeCurrency, displayCurrency)}
                  </span>
                )}
                <p className="font-mono font-bold text-lg sm:text-2xl text-[#1E3A8A] tabular-nums leading-none">
                  {formattedDisplayPrice}
                </p>
              </div>
              <div className="flex items-center justify-end gap-1.5">
                {displayCurrency !== 'NGN' && (
                  <span className="text-[10px] text-slate-400 tabular-nums">
                    {formatPrice(safePrice, safeCurrency, 'NGN')}
                  </span>
                )}
                <label htmlFor="pdp-currency" className="sr-only">
                  Currency
                </label>
                <select
                  id="pdp-currency"
                  value={displayCurrency}
                  onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
                  className="px-2 py-0.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-[#0F172A] bg-[#F8FAFC] focus:outline-none focus:border-[#2563EB] cursor-pointer"
                >
                  <option value="NGN">NGN</option>
                  <option value="USD">USD</option>
                  <option value="GBP">GBP</option>
                  <option value="EUR">EUR</option>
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

      {/* Bottom (Fixed at bottom): Side-by-Side WhatsApp Buttons */}
      <div className="shrink-0 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-2.5 sm:py-3 shadow-[0_-6px_24px_rgba(15,23,42,0.06)]">
        <div className="max-w-2xl mx-auto grid grid-cols-2 gap-3">
          <a
            href={chatWhatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleRecordWhatsAppOrder}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-3 sm:px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white font-display font-semibold text-xs sm:text-sm shadow-sm transition-colors whitespace-nowrap"
          >
            <WhatsAppIcon className="w-4 h-4 shrink-0" />
            <span>Chat on WhatsApp</span>
          </a>

          <a
            href={callWhatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleRecordWhatsAppOrder}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-3 sm:px-5 py-2.5 rounded-xl border-2 border-[#2563EB] bg-white hover:bg-[#EFF6FF] text-[#2563EB] font-display font-semibold text-xs sm:text-sm transition-colors whitespace-nowrap"
          >
            <PhoneCall className="w-4 h-4 shrink-0" />
            <span>Call on WhatsApp</span>
          </a>
        </div>
      </div>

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
              {safeProductName} ({selectedImageIdx + 1}/{images.length})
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

          <div
            className="relative w-full max-w-4xl max-h-[75vh] aspect-[4/3] rounded-2xl overflow-hidden bg-black/40 flex items-center justify-center"
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            <ProductImage
              src={activeImage}
              alt={safeProductName}
              className="w-full h-full object-contain"
            />
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={handlePrevImage}
                  aria-label="Previous image"
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 text-[#0F172A] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleNextImage}
                  aria-label="Next image"
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-white/95 text-[#0F172A] flex items-center justify-center cursor-pointer"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
