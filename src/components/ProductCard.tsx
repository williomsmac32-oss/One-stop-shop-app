import React from 'react';
import { ArrowUpRight, Heart } from 'lucide-react';
import { useExchangeRates } from '../services/currencyService';
import type { CurrencyCode, Product } from '../types/marketplace';
import {
  formatAvailability,
  formatPrice,
  formatStorefrontPrice,
} from '../utils/formatters';
import { ProductImage } from './CampusMarketLogo';

interface ProductCardProps {
  product: Product;
  displayCurrency: CurrencyCode;
  isFavorite: boolean;
  onToggleFavorite?: (productId: string) => void;
  onViewProduct: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  displayCurrency,
  isFavorite,
  onToggleFavorite,
  onViewProduct,
}) => {
  const exchangeRates = useExchangeRates();
  if (!product) return null;

  const safeName = product?.name || 'Product';
  const safeImageUrl = product?.imageUrl || '';
  const safePrice = Number.isFinite(Number(product?.price)) ? Number(product.price) : 0;
  const safeOriginalPrice =
    typeof product?.originalPrice === 'number' && Number.isFinite(product.originalPrice)
      ? product.originalPrice
      : undefined;
  const isOnSale = safeOriginalPrice !== undefined && safeOriginalPrice > safePrice;
  const safeCurrency = product?.currency || 'NGN';
  const availabilityLabel = formatAvailability(
    product?.availability || 'in_stock',
    product?.stock
  );
  const stockLabel = (availabilityLabel || 'In Stock').split('·')[0].trim();
  const isOut = product?.availability === 'out_of_stock' || product?.stock === 0;
  const isLimited = product?.availability === 'limited';

  return (
    <article className="group bg-white rounded-2xl border border-slate-200 overflow-hidden flex flex-col justify-between shadow-[0_2px_10px_rgba(15,23,42,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(37,99,235,0.10)] hover:border-[#BFDBFE]">
      <div>
        {/* Product Image */}
        <div className="relative aspect-[4/3] w-full bg-[#F8FAFC] overflow-hidden">
          <button
            type="button"
            onClick={() => onViewProduct(product)}
            className="w-full h-full block text-left cursor-pointer focus-visible:outline-none"
            aria-label={`View ${safeName}`}
          >
            <ProductImage
              src={safeImageUrl}
              alt={safeName}
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          </button>

          {isOnSale && (
            <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-extrabold tracking-wider uppercase shadow-sm pointer-events-none">
              SALE
            </span>
          )}

          {onToggleFavorite && product.id && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(product.id);
              }}
              aria-label={isFavorite ? 'Remove from favorites' : 'Save to favorites'}
              className={`absolute top-2.5 right-2.5 w-8 h-8 sm:w-9 sm:h-9 rounded-full flex items-center justify-center transition-colors shadow-sm cursor-pointer ${
                isFavorite
                  ? 'bg-[#2563EB] text-white'
                  : 'bg-white/95 text-slate-600 hover:text-[#2563EB]'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* Metadata & Title */}
        <button
          type="button"
          onClick={() => onViewProduct(product)}
          className="w-full text-left p-3 sm:p-4 space-y-1.5 cursor-pointer focus-visible:outline-none"
        >
          <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-slate-500 truncate">
            <span className="truncate font-semibold text-[#2563EB]">
              {product?.categoryName || product?.condition || 'Store'}
            </span>
          </div>

          <h3 className="font-display font-semibold text-xs sm:text-sm md:text-base text-[#0F172A] leading-snug line-clamp-2 min-h-[2.15rem] sm:min-h-[2.6rem] group-hover:text-[#1E3A8A] transition-colors">
            {safeName}
          </h3>

          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 pt-0.5">
            <p className="font-mono font-bold text-sm sm:text-base md:text-lg text-[#1E3A8A] tabular-nums">
              {formatStorefrontPrice(
                safePrice,
                safeCurrency,
                displayCurrency,
                exchangeRates
              )}
            </p>
            {isOnSale && safeOriginalPrice !== undefined && (
              <span className="font-mono text-xs text-gray-400 line-through tabular-nums">
                {formatPrice(
                  safeOriginalPrice,
                  safeCurrency,
                  displayCurrency,
                  exchangeRates
                )}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] sm:text-xs">
            <span
              className={`font-medium truncate ${
                isOut
                  ? 'text-rose-600'
                  : isLimited
                  ? 'text-[#2563EB]'
                  : 'text-slate-600'
              }`}
            >
              {stockLabel}
            </span>
            {product?.condition && (
              <span className="text-slate-400 truncate hidden sm:inline">
                {product.condition}
              </span>
            )}
          </div>
        </button>
      </div>

      {/* Compact Footer Action */}
      <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-0.5">
        <button
          type="button"
          onClick={() => onViewProduct(product)}
          className="w-full inline-flex items-center justify-center gap-1 px-3 py-2 text-xs sm:text-sm font-semibold text-[#1E3A8A] bg-[#EFF6FF] hover:bg-[#2563EB] hover:text-white rounded-xl transition-colors cursor-pointer"
        >
          <span>View</span>
          <ArrowUpRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
        </button>
      </div>
    </article>
  );
};
