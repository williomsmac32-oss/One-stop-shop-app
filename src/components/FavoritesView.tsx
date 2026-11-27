import React from 'react';
import { ArrowRight, Heart, LogIn } from 'lucide-react';
import type { CurrencyCode, Product } from '../types/marketplace';
import { ProductCard } from './ProductCard';

interface FavoritesViewProps {
  isAuthenticated: boolean;
  products: Product[];
  favoriteIds: string[];
  displayCurrency: CurrencyCode;
  onToggleFavorite: (productId: string) => void;
  onViewProduct: (product: Product) => void;
  onBrowseHome: () => void;
  onGoToAccount: () => void;
}

export const FavoritesView: React.FC<FavoritesViewProps> = ({
  isAuthenticated,
  products,
  favoriteIds,
  displayCurrency,
  onToggleFavorite,
  onViewProduct,
  onBrowseHome,
  onGoToAccount,
}) => {
  const safeProducts = Array.isArray(products) ? products : [];
  const safeFavoriteIds = Array.isArray(favoriteIds) ? favoriteIds : [];
  const favoriteProducts = safeProducts.filter(
    (p) => Boolean(p && p.id && safeFavoriteIds.includes(p.id))
  );

  if (!isAuthenticated) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#0F172A]">
            Saved Favorites
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Sign in to view and manage your saved items
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-10 sm:p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#2563EB] border border-[#DBEAFE] flex items-center justify-center mx-auto">
            <Heart className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <p className="font-display font-semibold text-base text-[#0F172A]">
              Please sign in to view your saved items
            </p>
            <p className="text-sm text-slate-500 max-w-sm mx-auto">
              Log in with your email and password on the Account page to save favorite items and order directly via WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToAccount}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>Sign In</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-display font-bold text-2xl sm:text-3xl text-[#0F172A]">
          Saved Favorites
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          {favoriteProducts.length}{' '}
          {favoriteProducts.length === 1 ? 'saved product' : 'saved products'}
        </p>
      </div>

      {favoriteProducts.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 sm:p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] text-[#2563EB] border border-[#DBEAFE] flex items-center justify-center mx-auto">
            <Heart className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <p className="font-display font-semibold text-base text-[#0F172A]">
              No favorites saved yet
            </p>
            <p className="text-sm text-slate-500 max-w-sm mx-auto">
              Welcome to ONE STOP SHOP! Tap the heart icon on any product to save it here and order easily via WhatsApp.
            </p>
          </div>
          <button
            type="button"
            onClick={onBrowseHome}
            className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>Browse Store</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
          {favoriteProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              displayCurrency={displayCurrency}
              isFavorite={true}
              onToggleFavorite={onToggleFavorite}
              onViewProduct={onViewProduct}
            />
          ))}
        </div>
      )}
    </div>
  );
};
