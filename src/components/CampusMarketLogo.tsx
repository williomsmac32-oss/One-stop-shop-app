import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';
import { sanitizeSafeImageUrl } from '../utils/formatters';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  showText?: boolean;
  showPoweredBy?: boolean;
  inverted?: boolean;
}

export const CampusMarketLogo: React.FC<LogoProps> = ({
  size = 'md',
  showText = true,
  showPoweredBy = false,
  inverted = false,
}) => {
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-16 h-16',
    xl: 'w-20 h-20',
  };

  const textSizes = {
    sm: 'text-base sm:text-lg',
    md: 'text-lg sm:text-xl',
    lg: 'text-2xl sm:text-3xl',
    xl: 'text-3xl sm:text-4xl',
  };

  return (
    <span className="inline-flex items-center gap-2.5 shrink-0">
      <svg
        viewBox="0 0 56 56"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconSizes[size]} shrink-0`}
        aria-hidden="true"
      >
        <rect
          x="2"
          y="2"
          width="52"
          height="52"
          rx="15"
          fill={inverted ? '#FFFFFF' : '#2563EB'}
        />
        {/* Store awning */}
        <path
          d="M14 21.5L17.2 14.5H38.8L42 21.5"
          stroke={inverted ? '#1E3A8A' : '#FFFFFF'}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M13 21.5C13 23.7091 14.7909 25.5 17 25.5C19.2091 25.5 21 23.7091 21 21.5C21 23.7091 22.7909 25.5 25 25.5C27.2091 25.5 29 23.7091 29 21.5C29 23.7091 30.7909 25.5 33 25.5C35.2091 25.5 37 23.7091 37 21.5C37 23.7091 38.7909 25.5 41 25.5C43.2091 25.5 45 23.7091 45 21.5"
          stroke={inverted ? '#1E3A8A' : '#FFFFFF'}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Storefront body */}
        <path
          d="M16 26.5V39.5C16 40.6046 16.8954 41.5 18 41.5H38C39.1046 41.5 40 40.6046 40 39.5V26.5"
          stroke={inverted ? '#1E3A8A' : '#FFFFFF'}
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Store doorway / bag center */}
        <rect
          x="23.5"
          y="31"
          width="9"
          height="10.5"
          rx="2"
          fill={inverted ? '#2563EB' : '#DBEAFE'}
        />
      </svg>
      {showText && (
        <span className="flex flex-col leading-none">
          <span
            className={`font-display font-extrabold tracking-tight whitespace-nowrap ${textSizes[size]} ${
              inverted ? 'text-white' : 'text-[#0F172A]'
            }`}
          >
            ONE STOP SHOP
          </span>
          {showPoweredBy && (
            <span
              className={`text-[11px] font-semibold tracking-wide mt-1 whitespace-nowrap ${
                inverted ? 'text-[#DBEAFE]' : 'text-[#2563EB]'
              }`}
            >
              Curated Storefront
            </span>
          )}
        </span>
      )}
    </span>
  );
};

export const ShoppingCartIllustration: React.FC<{ className?: string }> = ({
  className = 'w-64 h-52',
}) => (
  <svg
    viewBox="0 0 320 240"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-label="Online shopping illustration"
  >
    <rect x="28" y="28" width="264" height="184" rx="24" fill="#EFF6FF" />
    <circle cx="248" cy="64" r="24" fill="#DBEAFE" />
    <circle cx="72" cy="176" r="18" fill="#BFDBFE" />
    {/* Parcels in cart */}
    <rect x="116" y="64" width="58" height="48" rx="8" fill="#2563EB" />
    <rect x="139" y="64" width="12" height="48" fill="#60A5FA" />
    <rect x="164" y="76" width="52" height="40" rx="8" fill="#1E3A8A" />
    <circle cx="190" cy="96" r="7" fill="#93C5FD" />
    {/* Cart body */}
    <path
      d="M66 64H90L110 144H224L244 86H100"
      stroke="#1E3A8A"
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M116 116H232" stroke="#2563EB" strokeWidth="3.5" strokeLinecap="round" />
    <path d="M142 90V142" stroke="#2563EB" strokeWidth="3.5" strokeLinecap="round" />
    <path d="M188 90V142" stroke="#2563EB" strokeWidth="3.5" strokeLinecap="round" />
    {/* Wheels */}
    <circle cx="122" cy="168" r="12" fill="#1E3A8A" />
    <circle cx="122" cy="168" r="5" fill="#FFFFFF" />
    <circle cx="212" cy="168" r="12" fill="#1E3A8A" />
    <circle cx="212" cy="168" r="5" fill="#FFFFFF" />
    {/* WhatsApp connect cue */}
    <rect x="206" y="42" width="68" height="32" rx="10" fill="#2563EB" />
    <path
      d="M225 58L233 64L250 51"
      stroke="#FFFFFF"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const WhatsAppIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
    aria-hidden="true"
  >
    <path d="M12.031 2C6.513 2 2.025 6.487 2.025 12.005C2.025 13.768 2.486 15.49 3.362 17.007L2 22L7.118 20.658C8.587 21.458 10.292 21.882 12.031 21.882C17.549 21.882 22.037 17.395 22.037 11.877C22.037 6.359 17.549 2 12.031 2ZM17.856 16.215C17.611 16.904 16.43 17.535 15.862 17.618C15.349 17.694 14.699 17.726 13.987 17.5C13.553 17.362 12.996 17.177 12.288 16.871C9.299 15.581 7.347 12.573 7.197 12.374C7.048 12.175 5.98 10.757 5.98 9.29C5.98 7.823 6.748 7.102 7.022 6.803C7.295 6.504 7.62 6.429 7.819 6.429C8.018 6.429 8.218 6.431 8.392 6.44C8.576 6.449 8.823 6.37 9.067 6.956C9.316 7.554 9.914 9.021 9.989 9.171C10.064 9.321 10.114 9.495 10.014 9.694C9.914 9.893 9.864 10.018 9.715 10.192C9.566 10.366 9.401 10.581 9.266 10.715C9.117 10.864 8.961 11.026 9.135 11.325C9.309 11.624 9.91 12.604 10.799 13.396C11.943 14.416 12.907 14.732 13.206 14.881C13.505 15.031 13.68 15.006 13.854 14.807C14.028 14.608 14.601 13.935 14.8 13.636C14.999 13.337 15.199 13.387 15.473 13.487C15.747 13.587 17.216 14.309 17.515 14.458C17.814 14.608 18.013 14.683 18.088 14.807C18.163 14.932 18.163 15.526 17.856 16.215Z" />
  </svg>
);

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export const ProductImage: React.FC<SafeImageProps> = ({
  src,
  alt = 'Product',
  className = 'w-full h-full object-cover',
}) => {
  const [hasError, setHasError] = useState(false);
  const safeAlt = alt || 'Product';
  const safeSrc = sanitizeSafeImageUrl(src);

  useEffect(() => {
    setHasError(false);
  }, [safeSrc]);

  if (!safeSrc || hasError) {
    return (
      <div className="w-full h-full bg-[#F8FAFC] flex flex-col items-center justify-center text-[#1E3A8A]/50 p-4 text-center">
        <Package className="w-8 h-8 mb-1.5 text-[#2563EB]/35" strokeWidth={1.5} />
        <span className="text-xs font-medium text-[#0F172A]/60 line-clamp-1">
          {safeAlt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={safeAlt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className={className}
    />
  );
};
