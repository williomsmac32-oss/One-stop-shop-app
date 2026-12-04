import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Bell,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CURRENCY_OPTIONS } from '../services/currencyService';
import type {
  Category,
  CurrencyCode,
  PlatformSettings,
  Product,
  ProductCondition,
} from '../types/marketplace';
import { CategoryIcon } from './CategoryIcon';
import { useBuyerAdminSearchTrigger } from './BuyerLayout';
import { ProductImage } from './CampusMarketLogo';
import { ProductCard } from './ProductCard';
import { BannerSkeleton, ProductRowSkeleton } from './SkeletonLoaders';
import { getContrastColor, type BannerContrastClass } from '../utils/bannerContrast';
import { sanitizeSafeImageUrl } from '../utils/formatters';

interface BannerSlideItem {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
}

const BannerSlideCard: React.FC<{ banner: BannerSlideItem }> = ({ banner }) => {
  const [textColorClass, setTextColorClass] = useState<BannerContrastClass>('text-white');
  const [imgError, setImgError] = useState(false);

  const safeImageUrl = sanitizeSafeImageUrl(banner?.imageUrl);
  const hasImage = Boolean(safeImageUrl) && !imgError;

  useEffect(() => {
    setImgError(false);
    if (!safeImageUrl) {
      setTextColorClass('text-white');
      return;
    }

    let cancelled = false;
    getContrastColor(safeImageUrl).then((resolved) => {
      if (!cancelled) {
        setTextColorClass(resolved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [safeImageUrl]);

  const effectiveTextColor: BannerContrastClass = hasImage ? textColorClass : 'text-white';
  const safeTitle = (banner.title || '').trim() || 'Welcome to ONE STOP SHOP';
  const safeSubtitle =
    (banner.subtitle || '').trim() ||
    'Discover curated products & order directly on WhatsApp.';

  return (
    <div className="relative w-full h-40 shrink-0 snap-center overflow-hidden rounded-xl bg-gradient-to-br from-[#0F172A] via-[#1E3A8A] to-[#2563EB] shadow-sm">
      {hasImage && (
        <img
          src={safeImageUrl}
          alt={safeTitle}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="absolute inset-0 w-full h-full object-cover"
        />
      )}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent pointer-events-none"
      />

      <div className={`absolute inset-0 flex flex-col justify-end p-4 z-10 ${effectiveTextColor}`}>
        <h2 className="font-display font-extrabold text-base sm:text-xl leading-tight line-clamp-1">
          {safeTitle}
        </h2>
        <p className="text-xs sm:text-sm opacity-90 max-w-2xl line-clamp-2 mt-0.5">
          {safeSubtitle}
        </p>
      </div>
    </div>
  );
};

type SortOption = 'latest' | 'price_asc';

interface BuyerHomePageProps {
  products: Product[];
  categories: Category[];
  platformSettings: PlatformSettings;
  displayCurrency: CurrencyCode;
  onChangeCurrency: (c: CurrencyCode) => void;
  favoriteIds: string[];
  onToggleFavorite: (productId: string) => void;
  onViewProduct: (product: Product) => void;
  onOpenCategories: (categoryId?: string) => void;
  loading: boolean;
  bannersLoading?: boolean;
}

const CONDITION_OPTIONS: ('all' | ProductCondition)[] = [
  'all',
  'Brand New',
  'Fairly Used',
  'Used',
  'Refurbished',
];

export const BuyerHomePage: React.FC<BuyerHomePageProps> = ({
  products,
  categories,
  platformSettings,
  displayCurrency,
  onChangeCurrency,
  favoriteIds,
  onToggleFavorite,
  onViewProduct,
  onOpenCategories,
  loading,
  bannersLoading = false,
}) => {
  const checkAdminSearchTrigger = useBuyerAdminSearchTrigger();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [selectedCondition, setSelectedCondition] = useState<'all' | ProductCondition>('all');
  const [sortBy, setSortBy] = useState<SortOption>('latest');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [promoDismissed, setPromoDismissed] = useState(false);
  const [activeBannerIndex, setActiveBannerIndex] = useState(0);
  const bannerCarouselRef = useRef<HTMLDivElement | null>(null);

  const safeFavoriteIds = useMemo(
    () => (Array.isArray(favoriteIds) ? favoriteIds : []),
    [favoriteIds]
  );

  const activeCategories = useMemo(
    () =>
      (Array.isArray(categories) ? categories : []).filter(
        (c) => Boolean(c && c.id && c.isActive !== false)
      ),
    [categories]
  );

  // Deduplicate input products defensively by ID
  const uniqueProducts = useMemo(() => {
    const seen = new Set<string>();
    const list: Product[] = [];
    for (const p of Array.isArray(products) ? products : []) {
      if (p && p.id && !seen.has(p.id)) {
        seen.add(p.id);
        list.push(p);
      }
    }
    return list;
  }, [products]);

  const countsByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of uniqueProducts) {
      const catId = p?.categoryId || 'other';
      map[catId] = (map[catId] || 0) + 1;
    }
    return map;
  }, [uniqueProducts]);

  const activeCategoryIds = useMemo(
    () => new Set(activeCategories.map((c) => c.id.toLowerCase())),
    [activeCategories]
  );

  const uncategorizedCount = useMemo(
    () =>
      uniqueProducts.filter(
        (p) => !activeCategoryIds.has((p?.categoryId || '').trim().toLowerCase())
      ).length,
    [uniqueProducts, activeCategoryIds]
  );

  // Real-time guard: if Admin deletes the currently selected category, reset cleanly to All Items
  useEffect(() => {
    if (selectedCategoryId === 'all') return;
    if (selectedCategoryId === 'uncategorized') {
      if (uncategorizedCount === 0) {
        setSelectedCategoryId('all');
      }
      return;
    }
    if (!activeCategoryIds.has(selectedCategoryId.toLowerCase())) {
      setSelectedCategoryId('all');
    }
  }, [activeCategoryIds, uncategorizedCount, selectedCategoryId]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = uniqueProducts.filter((p) => {
      const pCatId = (p.categoryId || '').trim().toLowerCase();
      const matchesCat =
        selectedCategoryId === 'all'
          ? true
          : selectedCategoryId === 'uncategorized'
          ? !activeCategoryIds.has(pCatId)
          : pCatId === selectedCategoryId.toLowerCase();
      const matchesCondition =
        selectedCondition === 'all' || p.condition === selectedCondition;
      const matchesSearch =
        !q ||
        (p.name || '').toLowerCase().includes(q) ||
        (p.categoryName || '').toLowerCase().includes(q);
      return matchesCat && matchesCondition && matchesSearch;
    });

    if (sortBy === 'price_asc') {
      return [...matched].sort((a, b) => (a?.price ?? 0) - (b?.price ?? 0));
    }
    return matched;
  }, [
    uniqueProducts,
    searchQuery,
    selectedCategoryId,
    selectedCondition,
    sortBy,
    activeCategoryIds,
  ]);

  const bannerList = useMemo(
    () =>
      (Array.isArray(platformSettings?.banners) ? platformSettings.banners : [])
        .filter((b) => Boolean(b && b.id && b.isActive !== false))
        .map((b) => ({
          id: b?.id || 'banner',
          title: b?.title || '',
          subtitle: b?.subtitle || '',
          imageUrl: b?.imageUrl || '',
        })),
    [platformSettings?.banners]
  );

  useEffect(() => {
    if (activeBannerIndex >= bannerList.length) {
      setActiveBannerIndex(0);
    }
  }, [activeBannerIndex, bannerList.length]);

  const handleBannerScroll = () => {
    const container = bannerCarouselRef.current;
    if (!container || bannerList.length <= 1) return;

    const containerCenter = container.scrollLeft + container.clientWidth / 2;
    const slides = Array.from(container.children) as HTMLElement[];
    let closestIdx = 0;
    let smallestDistance = Number.POSITIVE_INFINITY;

    slides.forEach((slide, idx) => {
      const slideCenter = slide.offsetLeft + slide.offsetWidth / 2;
      const distance = Math.abs(slideCenter - containerCenter);
      if (distance < smallestDistance) {
        smallestDistance = distance;
        closestIdx = idx;
      }
    });

    if (closestIdx !== activeBannerIndex) {
      setActiveBannerIndex(closestIdx);
    }
  };

  const scrollToBanner = (idx: number) => {
    const container = bannerCarouselRef.current;
    if (!container) return;
    const target = container.children[idx] as HTMLElement | undefined;
    if (!target) return;
    setActiveBannerIndex(idx);
    container.scrollTo({
      left: target.offsetLeft,
      behavior: 'smooth',
    });
  };

  const isFiltering =
    searchQuery.trim().length > 0 ||
    selectedCategoryId !== 'all' ||
    selectedCondition !== 'all' ||
    sortBy !== 'latest';

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategoryId('all');
    setSelectedCondition('all');
    setSortBy('latest');
  };

  const displayProducts = isFiltering ? filteredProducts : uniqueProducts;

  return (
    <div className="space-y-6 sm:space-y-8 pb-12">
      {/* Slim Dismissible Scrolling Marquee Announcement Bar */}
      {platformSettings?.promoBannerActive &&
        platformSettings?.promoBannerText &&
        !promoDismissed && (
          <div className="bg-[#1E3A8A] text-white overflow-hidden">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex items-center justify-between gap-3 text-xs sm:text-sm">
              <Bell className="w-3.5 h-3.5 text-[#DBEAFE] shrink-0" />
              <div className="flex-1 min-w-0 overflow-hidden marquee-container">
                <p className="animate-marquee font-medium">
                  {platformSettings.promoBannerText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPromoDismissed(true)}
                aria-label="Dismiss announcement"
                className="p-1 text-[#DBEAFE] hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 pt-3 sm:pt-4">
        {/* Top Search Bar + Filter Toggle */}
        <section aria-label="Search store products" className="space-y-3">
          <div className="flex items-center gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (checkAdminSearchTrigger(searchQuery)) {
                  setSearchQuery('');
                }
              }}
              className="relative flex-1"
            >
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 sm:left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  const next = e.target.value;
                  if (checkAdminSearchTrigger(next)) {
                    setSearchQuery('');
                    return;
                  }
                  setSearchQuery(next);
                }}
                placeholder="Search gadgets, fashion, accessories & everyday essentials..."
                className="w-full pl-10 sm:pl-11 pr-9 py-3 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 shadow-2xs focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#0F172A] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              type="button"
              onClick={() => setFiltersOpen((prev) => !prev)}
              aria-expanded={filtersOpen}
              aria-label="Filter listings"
              className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-3 rounded-xl border text-sm font-medium transition-colors shrink-0 cursor-pointer ${
                filtersOpen || selectedCondition !== 'all'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A]'
                  : 'border-slate-200 bg-white text-[#0F172A] hover:border-[#BFDBFE]'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">Filter</span>
            </button>
          </div>

          {/* Visible Sort Dropdown Below Search Bar */}
          <div className="flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2">
              <label
                htmlFor="home-sort-select"
                className="text-xs font-semibold text-slate-600 whitespace-nowrap"
              >
                Sort by:
              </label>
              <div className="relative">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#2563EB] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  id="home-sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="pl-8 pr-7 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-[#0F172A] shadow-2xs focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] cursor-pointer"
                >
                  <option value="latest">Newest</option>
                  <option value="price_asc">Price: Low to High</option>
                </select>
              </div>
            </div>

            {isFiltering && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>

          {/* Expandable Condition & Display Currency Strip */}
          {filtersOpen && (
            <div className="p-4 rounded-2xl border border-slate-200 bg-white grid grid-cols-1 sm:grid-cols-2 gap-3 shadow-xs">
              <div>
                <label
                  htmlFor="home-condition-select"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Item Condition
                </label>
                <select
                  id="home-condition-select"
                  value={selectedCondition}
                  onChange={(e) =>
                    setSelectedCondition(e.target.value as 'all' | ProductCondition)
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB] cursor-pointer"
                >
                  {(CONDITION_OPTIONS || []).map((cond) => (
                    <option key={cond} value={cond}>
                      {cond === 'all' ? 'All Conditions' : cond}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="currency-select"
                  className="block text-[11px] font-semibold text-slate-600 mb-1"
                >
                  Country / Currency
                </label>
                <select
                  id="currency-select"
                  value={displayCurrency}
                  onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-[#F8FAFC] text-xs font-medium text-[#0F172A] focus:outline-none focus:border-[#2563EB] cursor-pointer"
                >
                  {CURRENCY_OPTIONS.map((option) => (
                    <option key={option.code} value={option.code}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </section>

        {/* Dynamic Firestore Banner Carousel (Compact Rectangular Height + Dots) */}
        {!isFiltering &&
          (bannersLoading ? (
            <BannerSkeleton />
          ) : bannerList.length > 0 ? (
            <div className="space-y-2 mb-4">
              <div
                ref={bannerCarouselRef}
                onScroll={handleBannerScroll}
                aria-label="Store banners"
                className="flex overflow-x-auto snap-x snap-mandatory gap-4 no-scrollbar"
              >
                {(bannerList || []).map((banner) => (
                  <BannerSlideCard key={banner.id} banner={banner} />
                ))}
              </div>

              {/* Pagination Dots */}
              <div
                className="flex items-center justify-center gap-2"
                role="tablist"
                aria-label="Banner pagination"
              >
                {(bannerList || []).map((banner, idx) => {
                  const isActive = idx === activeBannerIndex;
                  return (
                    <button
                      key={banner.id || idx}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Banner ${idx + 1}`}
                      onClick={() => scrollToBanner(idx)}
                      className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                        isActive
                          ? 'w-5 bg-[#1E3A8A]'
                          : 'w-2 bg-slate-300 hover:bg-slate-400'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ) : null)}

        {/* Compact Categories Strip */}
        <section aria-label="Product categories" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-base sm:text-lg text-[#0F172A]">
              Categories
            </h2>
            <button
              type="button"
              onClick={() => onOpenCategories()}
              className="text-xs sm:text-sm font-semibold text-[#2563EB] hover:text-[#1E3A8A] transition-colors cursor-pointer"
            >
              See all ({activeCategories.length})
            </button>
          </div>

          <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                selectedCategoryId === 'all'
                  ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A] font-semibold'
                  : 'border-slate-200 bg-white text-[#0F172A] hover:border-[#BFDBFE]'
              }`}
            >
              <span>All Items</span>
              <span className="text-xs tabular-nums text-slate-400">
                ({uniqueProducts.length})
              </span>
            </button>

            {(activeCategories || []).map((cat) => {
              if (!cat || !cat.id) return null;
              const active = selectedCategoryId === cat.id;
              const count = countsByCategory[cat.id] || 0;
              const safeCatImage = sanitizeSafeImageUrl(cat.imageUrl || '');
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`inline-flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-xl border text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A] font-semibold'
                      : 'border-slate-200 bg-white text-[#0F172A] hover:border-[#BFDBFE]'
                  }`}
                >
                  {safeCatImage ? (
                    <span className="w-6 h-6 rounded-full overflow-hidden bg-[#EFF6FF] border border-slate-200 shrink-0">
                      <ProductImage
                        src={safeCatImage}
                        alt={cat.name || 'Category'}
                        className="w-full h-full object-cover"
                      />
                    </span>
                  ) : (
                    <CategoryIcon name={cat.iconName || 'Package'} className="w-4 h-4" />
                  )}
                  <span>{cat.name || 'Category'}</span>
                  <span className="text-xs tabular-nums text-slate-400">
                    ({count})
                  </span>
                </button>
              );
            })}

            {uncategorizedCount > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCategoryId('uncategorized')}
                className={`px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                  selectedCategoryId === 'uncategorized'
                    ? 'border-[#2563EB] bg-[#EFF6FF] text-[#1E3A8A] font-semibold'
                    : 'border-slate-200 bg-white text-[#0F172A] hover:border-[#BFDBFE]'
                }`}
              >
                <span>Uncategorized</span>
                <span className="text-xs tabular-nums text-slate-400">
                  ({uncategorizedCount})
                </span>
              </button>
            )}
          </div>
        </section>

        {/* Discover More / Store Catalog Area */}
        <div id="store-catalog" className="scroll-mt-20">
          {loading ? (
            <ProductRowSkeleton count={6} />
          ) : isFiltering ? (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display font-bold text-lg sm:text-xl text-[#0F172A]">
                    Filtered Store Products
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-500">
                    {displayProducts.length}{' '}
                    {displayProducts.length === 1 ? 'product' : 'products'} found
                    {selectedCategoryId !== 'all'
                      ? ` in ${
                          selectedCategoryId === 'uncategorized'
                            ? 'Uncategorized'
                            : activeCategories.find((c) => c.id === selectedCategoryId)
                                ?.name || ''
                        }`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="text-xs sm:text-sm font-semibold text-[#2563EB] hover:underline cursor-pointer"
                >
                  Reset filters
                </button>
              </div>

              {displayProducts.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-2">
                  <p className="font-display font-semibold text-base text-[#0F172A]">
                    No matching products found
                  </p>
                  <p className="text-sm text-slate-500">
                    Try clearing your search or adjusting your category and condition filters.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                  {(displayProducts || []).map((product) => {
                    if (!product || !product.id) return null;
                    return (
                      <ProductCard
                        key={product.id}
                        product={product}
                        displayCurrency={displayCurrency}
                        isFavorite={safeFavoriteIds.includes(product.id)}
                        onToggleFavorite={onToggleFavorite}
                        onViewProduct={onViewProduct}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          ) : uniqueProducts.length === 0 ? (
            <section className="rounded-2xl border border-slate-200 bg-white p-10 sm:p-14 text-center space-y-3">
              <h2 className="font-display font-bold text-xl text-[#0F172A]">
                Store Inventory is Updating
              </h2>
              <p className="text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
                New store items will appear here in real time as soon as they are published.
              </p>
            </section>
          ) : (
            <section className="space-y-4">
              <div className="flex items-end justify-between gap-4 border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold tracking-wider uppercase text-[#2563EB]">
                    Featured Selection
                  </p>
                  <h2 className="font-display font-bold text-lg sm:text-xl text-[#0F172A]">
                    Discover More
                  </h2>
                </div>
                <span className="text-xs text-slate-500 tabular-nums">
                  {uniqueProducts.length}{' '}
                  {uniqueProducts.length === 1 ? 'product' : 'products'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
                {(uniqueProducts || []).map((product) => {
                  if (!product || !product.id) return null;
                  return (
                    <ProductCard
                      key={product.id}
                      product={product}
                      displayCurrency={displayCurrency}
                      isFavorite={safeFavoriteIds.includes(product.id)}
                      onToggleFavorite={onToggleFavorite}
                      onViewProduct={onViewProduct}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

