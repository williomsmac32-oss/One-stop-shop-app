import React, { useEffect, useMemo, useState } from 'react';
import { Heart, Package } from 'lucide-react';
import type { Category, CurrencyCode, Product } from '../types/marketplace';
import { formatPrice } from '../utils/formatters';
import { CategoryIcon } from './CategoryIcon';
import { ProductImage } from './CampusMarketLogo';

interface CategoriesViewProps {
  categories: Category[];
  products: Product[];
  displayCurrency: CurrencyCode;
  favoriteIds: string[];
  initialCategoryId?: string;
  onToggleFavorite: (productId: string) => void;
  onViewProduct: (product: Product) => void;
}

interface SidebarCategoryItem {
  id: string;
  name: string;
  iconName: string;
  aliasIds: string[];
}

const ORDERED_CATEGORIES: SidebarCategoryItem[] = [
  {
    id: 'beauty-care',
    name: 'Beauty & Care',
    iconName: 'Sparkles',
    aliasIds: ['beauty-care', 'beauty'],
  },
  {
    id: 'beddings',
    name: 'Beddings',
    iconName: 'Home',
    aliasIds: ['beddings', 'bedding', 'home-living'],
  },
  {
    id: 'books-study',
    name: 'Books & Study',
    iconName: 'BookOpen',
    aliasIds: ['books-study', 'books', 'study', 'stationery'],
  },
  {
    id: 'electronics',
    name: 'Electronics',
    iconName: 'Headphones',
    aliasIds: ['electronics', 'gaming'],
  },
  {
    id: 'fashion-style',
    name: 'Fashion & Style',
    iconName: 'Shirt',
    aliasIds: ['fashion-style', 'fashion', 'shoes', 'accessories'],
  },
  {
    id: 'food-provisions',
    name: 'Food & Provisions',
    iconName: 'Utensils',
    aliasIds: ['food-provisions', 'food', 'provisions', 'groceries'],
  },
  {
    id: 'hostel-essentials',
    name: 'Hostel Essentials',
    iconName: 'Armchair',
    aliasIds: ['hostel-essentials', 'furniture', 'appliances'],
  },
  {
    id: 'houses-rentals',
    name: 'Houses & Rentals',
    iconName: 'Building2',
    aliasIds: ['houses-rentals', 'houses', 'rentals', 'accommodation', 'apartments'],
  },
  {
    id: 'phones-gadgets',
    name: 'Phones & Gadgets',
    iconName: 'Smartphone',
    aliasIds: ['phones-gadgets', 'phones', 'laptops', 'gadgets'],
  },
  {
    id: 'services',
    name: 'Services',
    iconName: 'Wrench',
    aliasIds: ['services', 'sports'],
  },
];

function resolveCategorySelection(rawId?: string): string {
  const normalized = (rawId || '').trim().toLowerCase();
  if (!normalized || normalized === 'all') {
    return ORDERED_CATEGORIES[0].id;
  }
  const found = ORDERED_CATEGORIES.find(
    (cat) =>
      cat.id === normalized ||
      cat.name.toLowerCase() === normalized ||
      (cat.aliasIds || []).includes(normalized)
  );
  return found ? found.id : ORDERED_CATEGORIES[0].id;
}

function productMatchesSidebarCategory(
  product: Product,
  cat: SidebarCategoryItem
): boolean {
  const pCatId = (product?.categoryId || '').trim().toLowerCase();
  const pCatName = (product?.categoryName || '').trim().toLowerCase();
  const aliases = cat.aliasIds || [];
  return (
    pCatId === cat.id ||
    pCatName === cat.name.toLowerCase() ||
    aliases.includes(pCatId) ||
    aliases.some((alias) => pCatName === alias.replace('-', ' '))
  );
}

export const CategoriesView: React.FC<CategoriesViewProps> = ({
  categories,
  products,
  displayCurrency,
  favoriteIds,
  initialCategoryId,
  onToggleFavorite,
  onViewProduct,
}) => {
  const safeCategories = useMemo(
    () => (ORDERED_CATEGORIES || []).length > 0 ? ORDERED_CATEGORIES : (categories || []),
    [categories]
  );
  const safeProducts = useMemo(
    () => (Array.isArray(products) ? products : []).filter((p) => Boolean(p && p.id)),
    [products]
  );
  const safeFavoriteIds = useMemo(
    () => (Array.isArray(favoriteIds) ? favoriteIds : []),
    [favoriteIds]
  );

  const [selectedId, setSelectedId] = useState<string>(() =>
    resolveCategorySelection(initialCategoryId)
  );

  useEffect(() => {
    setSelectedId(resolveCategorySelection(initialCategoryId));
  }, [initialCategoryId]);

  const activeCategory = useMemo(
    () =>
      ORDERED_CATEGORIES.find((cat) => cat.id === selectedId) || ORDERED_CATEGORIES[0],
    [selectedId]
  );

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const cat of ORDERED_CATEGORIES || []) {
      counts[cat.id] = (safeProducts || []).filter((p) =>
        productMatchesSidebarCategory(p, cat)
      ).length;
    }
    return counts;
  }, [safeProducts]);

  const visibleProducts = useMemo(
    () =>
      (safeProducts || []).filter((p) =>
        productMatchesSidebarCategory(p, activeCategory)
      ),
    [safeProducts, activeCategory]
  );

  return (
    <div className="max-w-7xl mx-auto sm:px-6 lg:px-8 sm:py-5 flex flex-col">
      {/* Top Header */}
      <div className="px-4 sm:px-0 py-3.5 sm:pb-4 bg-white sm:bg-transparent border-b sm:border-b-0 border-slate-200 shrink-0">
        <h1 className="font-display font-extrabold text-xl sm:text-2xl text-[#0F172A]">
          Categories
        </h1>
      </div>

      {/* Split-Screen 30% Left Sidebar + 70% Right 2-Column Product Grid */}
      <div className="flex w-full h-[calc(100dvh-11.25rem)] md:h-[calc(100dvh-9.5rem)] min-h-[440px] sm:rounded-2xl border-b sm:border border-slate-200 bg-white overflow-hidden shadow-[0_4px_20px_rgba(15,23,42,0.04)]">
        {/* LEFT SIDEBAR (~30% width): Vertically scrollable ordered categories */}
        <aside
          aria-label="Categories list"
          className="w-[32%] sm:w-[30%] max-w-[260px] shrink-0 h-full overflow-y-auto bg-[#F8FAFC] border-r border-slate-200 divide-y divide-slate-200/70"
        >
          {(safeCategories || []).map((cat) => {
            const catId = cat?.id || '';
            const catName = cat?.name || 'Category';
            const isSelected = selectedId === catId;
            const count = countsByCategory[catId] ?? 0;

            return (
              <button
                key={catId}
                type="button"
                onClick={() => setSelectedId(catId)}
                className={`w-full text-left px-2.5 sm:px-4 py-3.5 sm:py-4 transition-colors flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-3 cursor-pointer relative ${
                  isSelected
                    ? 'bg-[#2563EB] text-white font-semibold'
                    : 'bg-[#F8FAFC] text-[#0F172A] hover:bg-[#EFF6FF] hover:text-[#1E3A8A]'
                }`}
              >
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 inset-y-0 w-1 bg-[#1E3A8A]"
                  />
                )}
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-white/20 text-white'
                      : 'bg-white text-[#1E3A8A] border border-slate-200/80'
                  }`}
                >
                  <CategoryIcon
                    name={cat?.iconName || 'Package'}
                    className="w-4 h-4"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-xs sm:text-sm leading-snug line-clamp-2">
                    {catName}
                  </p>
                  <p
                    className={`text-[10px] sm:text-[11px] tabular-nums mt-0.5 ${
                      isSelected ? 'text-[#DBEAFE]' : 'text-slate-500'
                    }`}
                  >
                    {count} {count === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </button>
            );
          })}
        </aside>

        {/* RIGHT SIDE (~70% width): Selected category header + 2-column product grid */}
        <section
          aria-label={activeCategory?.name || 'Category products'}
          className="flex-1 min-w-0 w-[68%] sm:w-[70%] h-full overflow-y-auto bg-white p-3 sm:p-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-100">
            <h2 className="font-display font-bold text-sm sm:text-lg text-[#0F172A] truncate">
              {activeCategory?.name || 'Category'}
            </h2>
            <span className="text-[11px] sm:text-xs font-medium text-slate-500 tabular-nums shrink-0">
              {visibleProducts.length}{' '}
              {visibleProducts.length === 1 ? 'product' : 'products'}
            </span>
          </div>

          {visibleProducts.length === 0 ? (
            <div className="h-[calc(100%-3.5rem)] flex flex-col items-center justify-center text-center px-4 py-10 space-y-2">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                <Package className="w-6 h-6" />
              </div>
              <p className="font-display font-semibold text-sm text-[#0F172A]">
                No products in {activeCategory?.name || 'this category'} yet
              </p>
              <p className="text-xs text-slate-500 max-w-xs">
                Items added to this category will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
              {(visibleProducts || []).map((product) => {
                if (!product || !product.id) return null;
                const safeName = product?.name || 'Product';
                const safeImages = Array.isArray(product?.images)
                  ? product.images.filter(Boolean)
                  : [];
                const safePrice = Number.isFinite(Number(product?.price))
                  ? Number(product.price)
                  : 0;
                const safeOriginalPrice =
                  typeof product?.originalPrice === 'number' &&
                  Number.isFinite(product.originalPrice)
                    ? product.originalPrice
                    : undefined;
                const isOnSale =
                  safeOriginalPrice !== undefined && safeOriginalPrice > safePrice;
                const safeCurrency = product?.currency || 'NGN';
                const isFavorite = safeFavoriteIds.includes(product.id);

                return (
                  <article
                    key={product.id}
                    className="group bg-white rounded-2xl border border-slate-100 overflow-hidden flex flex-col shadow-[0_2px_12px_rgba(15,23,42,0.06)] hover:shadow-[0_8px_22px_rgba(37,99,235,0.12)] hover:border-[#BFDBFE] transition-all"
                  >
                    {/* Product Image with Top-Left SALE Badge & Top-Right Favorite Icon */}
                    <div className="relative aspect-[4/3] w-full bg-[#F8FAFC] overflow-hidden">
                      <button
                        type="button"
                        onClick={() => onViewProduct(product)}
                        aria-label={`View ${safeName}`}
                        className="w-full h-full block cursor-pointer focus-visible:outline-none"
                      >
                        <ProductImage
                          src={safeImages[0]}
                          alt={safeName}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      </button>

                      {isOnSale && (
                        <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] sm:text-[10px] font-extrabold tracking-wider uppercase shadow-sm pointer-events-none">
                          SALE
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavorite(product.id);
                        }}
                        aria-label={
                          isFavorite ? 'Remove from favorites' : 'Save to favorites'
                        }
                        className={`absolute top-2 right-2 w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center shadow-sm transition-colors cursor-pointer ${
                          isFavorite
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-white/95 text-slate-600 hover:text-[#2563EB]'
                        }`}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                            isFavorite ? 'fill-current' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {/* Product Name & Price Only */}
                    <button
                      type="button"
                      onClick={() => onViewProduct(product)}
                      className="w-full text-left p-2.5 sm:p-3.5 space-y-1 flex-1 flex flex-col justify-between cursor-pointer focus-visible:outline-none"
                    >
                      <h3 className="font-display font-semibold text-xs sm:text-sm text-[#0F172A] leading-snug line-clamp-2 group-hover:text-[#1E3A8A] transition-colors">
                        {safeName}
                      </h3>

                      <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 pt-0.5">
                        <p className="font-mono font-bold text-xs sm:text-sm md:text-base text-[#1E3A8A] tabular-nums">
                          {formatPrice(safePrice, safeCurrency, displayCurrency)}
                        </p>
                        {isOnSale && safeOriginalPrice !== undefined && (
                          <span className="font-mono text-[10px] sm:text-xs text-gray-400 line-through tabular-nums">
                            {formatPrice(safeOriginalPrice, safeCurrency, displayCurrency)}
                          </span>
                        )}
                      </div>
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
