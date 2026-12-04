import React, { createContext, useCallback, useContext, useState } from 'react';
import {
  Bell,
  Globe,
  Grid,
  Heart,
  Home,
  User,
} from 'lucide-react';
import { CURRENCY_OPTIONS } from '../services/currencyService';
import type {
  AppScreen,
  CurrencyCode,
  PlatformSettings,
  Product,
  UserProfile,
} from '../types/marketplace';
import { CampusMarketLogo } from './CampusMarketLogo';
import { NotificationsBottomSheet } from './NotificationsBottomSheet';
import { ADMIN_ACCESS_PASSWORD } from '../config/admin';


type AdminSearchTriggerFn = (rawValue: string) => boolean;

const BuyerAdminSearchContext = createContext<AdminSearchTriggerFn>(() => false);

export function useBuyerAdminSearchTrigger(): AdminSearchTriggerFn {
  return useContext(BuyerAdminSearchContext);
}

interface BuyerLayoutProps {
  activeScreen: AppScreen;
  onNavigate: (screen: AppScreen) => void;
  userProfile: UserProfile | null;
  platformSettings: PlatformSettings;
  featuredProducts: Product[];
  onSelectProduct: (product: Product) => void;
  favoritesCount: number;
  displayCurrency: CurrencyCode;
  onChangeCurrency: (currency: CurrencyCode) => void;
  onAdminTrigger?: () => void;
  children: React.ReactNode;
}

export const BuyerLayout: React.FC<BuyerLayoutProps> = ({
  activeScreen,
  onNavigate,
  userProfile,
  platformSettings,
  featuredProducts,
  onSelectProduct,
  favoritesCount,
  displayCurrency,
  onChangeCurrency,
  onAdminTrigger,
  children,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);

  const safeFeatured = Array.isArray(featuredProducts) ? featuredProducts : [];
  const safeFavoritesCount = Number.isFinite(favoritesCount) ? favoritesCount : 0;

  const checkAndTriggerAdmin = useCallback(
    (rawValue: string): boolean => {
      if (String(rawValue ?? '').trim() === ADMIN_ACCESS_PASSWORD) {
        onAdminTrigger?.();
        return true;
      }
      return false;
    },
    [onAdminTrigger]
  );

  const navItems: { id: AppScreen; label: string; icon: React.ReactNode }[] = [
    { id: 'buyer-home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'buyer-categories', label: 'Categories', icon: <Grid className="w-5 h-5" /> },
    { id: 'buyer-favorites', label: 'Saved', icon: <Heart className="w-5 h-5" /> },
    { id: 'buyer-account', label: 'Account', icon: <User className="w-5 h-5" /> },
  ];

  const isNavActive = (id: AppScreen) => {
    if (id === 'buyer-home' && activeScreen === 'product-detail') return true;
    return activeScreen === id;
  };

  if (activeScreen === 'product-detail') {
    return (
      <div className="h-[100dvh] w-full overflow-hidden flex flex-col bg-[#F8FAFC] text-[#0F172A]">
        <BuyerAdminSearchContext.Provider value={checkAndTriggerAdmin}>
          {children}
        </BuyerAdminSearchContext.Provider>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col pb-20 md:pb-0 text-[#0F172A]">
      {/* Top 3-Zone Navigation Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => onNavigate('buyer-home')}
            className="text-left cursor-pointer focus-visible:outline-none"
          >
            <CampusMarketLogo size="sm" />
          </button>

          {/* Zone 2: Desktop Single-Line Navigation */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isNavActive(item.id)
                    ? 'text-[#1E3A8A] font-semibold border-b-2 border-[#2563EB]'
                    : 'hover:text-[#2563EB]'
                }`}
              >
                {item.label}
                {item.id === 'buyer-favorites' && safeFavoritesCount > 0
                  ? ` (${safeFavoritesCount})`
                  : ''}
              </button>
            ))}
          </nav>

          {/* Zone 3: Currency Switcher, Notification Control & Account */}
          <div className="flex items-center gap-2 shrink-0 relative">
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 text-[#2563EB] absolute left-2.5 pointer-events-none" />
              <label htmlFor="header-currency-select" className="sr-only">
                Country and Currency
              </label>
              <select
                id="header-currency-select"
                aria-label="Select country and currency"
                value={displayCurrency}
                onChange={(e) => onChangeCurrency(e.target.value as CurrencyCode)}
                className="h-10 max-w-[138px] sm:max-w-[200px] pl-7 pr-2.5 rounded-xl border border-slate-200 bg-white hover:border-[#BFDBFE] text-xs font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] cursor-pointer truncate"
              >
                {CURRENCY_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              aria-label="Store notifications"
              className="w-10 h-10 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:text-[#2563EB] hover:border-[#BFDBFE] hover:bg-[#EFF6FF] transition-colors cursor-pointer relative"
            >
              <Bell className="w-4 h-4" />
              {(platformSettings?.promoBannerActive || safeFeatured.length > 0) && (
                <span className="absolute top-2.5 right-2.5 w-1.5 h-1.5 rounded-full bg-[#2563EB]" />
              )}
            </button>

            {userProfile && (
              <button
                type="button"
                onClick={() => onNavigate('buyer-account')}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-semibold text-[#1E3A8A] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#DBEAFE] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <User className="w-4 h-4" />
                <span className="max-w-[110px] truncate">
                  {userProfile.displayName || 'Account'}
                </span>
              </button>
            )}

            {/* Notification trigger stays in header */}
          </div>
        </div>
      </header>

      {/* Notifications Bottom Sheet (rendered outside backdrop-filtered header for true viewport fixed positioning) */}
      <NotificationsBottomSheet
        isOpen={notifOpen}
        onClose={() => setNotifOpen(false)}
        platformSettings={platformSettings}
        featuredProducts={safeFeatured}
        onSelectProduct={onSelectProduct}
      />

      {/* Main Content */}
      <main className="flex-1 bg-[#F8FAFC]">
        <BuyerAdminSearchContext.Provider value={checkAndTriggerAdmin}>
          {children}
        </BuyerAdminSearchContext.Provider>
      </main>

      {/* Footer */}
      <footer className="hidden md:block border-t border-slate-200 bg-white mt-16">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-600">
          <CampusMarketLogo size="sm" showPoweredBy />
          <div className="flex items-center gap-5">
            <p>
              ONE STOP SHOP &middot; Quality electronics, fashion, accessories &amp; everyday essentials.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('buyer-account')}
              className="font-semibold text-[#1E3A8A] hover:text-[#2563EB] whitespace-nowrap cursor-pointer"
            >
              My Account
            </button>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation (<= 15% viewport height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 grid grid-cols-4 gap-1"
      >
        {navItems.map((item) => {
          const active = isNavActive(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[#2563EB] bg-[#EFF6FF] font-semibold'
                  : 'text-slate-500 hover:text-[#1E3A8A]'
              }`}
            >
              {item.icon}
              <span className="mt-0.5 truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
