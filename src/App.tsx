import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { AccountView } from './components/AccountView';
import { AdminConsole } from './components/AdminConsole';
import {
  ADMIN_SESSION_STORAGE_KEY,
  AdminPasswordModal,
} from './components/AdminPasswordModal';
import { BuyerHomePage } from './components/BuyerHomePage';
import { BuyerLayout } from './components/BuyerLayout';
import { CategoriesView } from './components/CategoriesView';
import { FavoritesView } from './components/FavoritesView';
import { ProductDetailView } from './components/ProductDetailView';
import { SplashScreen } from './components/SplashScreen';
import { useToast } from './components/Toast';
import { auth } from './lib/firebase';
import {
  getCampusExtensionsSnapshot,
  hydrateProductWithCampusMetadata,
  subscribeCampusExtensions,
} from './services/campusMetadataService';
import {
  DEFAULT_PLATFORM_SETTINGS,
  DEFAULT_SPLASH_SCREENS,
  DEFAULT_STORE_WHATSAPP_NUMBER,
  getDeletedProductIds,
  subscribeAdminOverlay,
  subscribeApprovedProducts,
  subscribeCategories,
  subscribePlatformSettings,
  subscribeSplashScreens,
  subscribeStoreWhatsAppNumber,
  subscribeUserAccountProfile,
  subscribeUserOrders,
} from './services/marketplaceService';
import {
  getTrustedServerNowMs,
  syncTrustedServerTime,
} from './services/serverTimeService';
import {
  DEFAULT_CATEGORIES,
  type AppScreen,
  type Category,
  type CurrencyCode,
  type PlatformSettings,
  type Product,
  type SplashScreenItem,
  type UserBuyerProfile,
  type UserOrderRecord,
  type UserProfile,
} from './types/marketplace';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const ADMIN_SCREEN_STORAGE_KEY = 'onestopshop_admin_screen';
const SAVED_FAVORITES_STORAGE_KEY = 'onestopshop_saved_favorites';
const LEGACY_FAVORITES_STORAGE_KEY = 'campus_market_guest_favorites';
const SPLASH_SEEN_KEY = 'hasSeenSplash';

function isRunningStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(matchStandalone || iosStandalone);
}

function safeGetSession(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.sessionStorage
      ? window.sessionStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

function safeSetSession(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors
  }
}

function safeRemoveSession(key: string): void {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

function safeGetLocal(key: string): string | null {
  try {
    return typeof window !== 'undefined' && window.localStorage
      ? window.localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

function safeSetLocal(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors
  }
}

function loadSavedFavorites(): string[] {
  try {
    const raw =
      safeGetLocal(SAVED_FAVORITES_STORAGE_KEY) ||
      safeGetLocal(LEGACY_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.length > 0);
  } catch {
    return [];
  }
}

function isDirectAdminUrlAttempt(): boolean {
  try {
    const path = window.location.pathname.toLowerCase();
    const hash = window.location.hash.toLowerCase();
    return path === '/admin' || hash === '#admin' || hash === '#/admin';
  } catch {
    return false;
  }
}

export default function App() {
  const { showToast } = useToast();
  const [adminAuthed, setAdminAuthed] = useState<boolean>(
    () => safeGetSession(ADMIN_SESSION_STORAGE_KEY) === '1'
  );
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (
      safeGetSession(ADMIN_SESSION_STORAGE_KEY) === '1' &&
      safeGetSession(ADMIN_SCREEN_STORAGE_KEY) === '1'
    ) {
      return false;
    }
    return safeGetLocal(SPLASH_SEEN_KEY) !== '1';
  });

  const [screen, setScreen] = useState<AppScreen>(() => {
    if (isDirectAdminUrlAttempt()) {
      try {
        window.history.replaceState(null, '', '/');
      } catch {
        // Ignore history restrictions
      }
      return 'buyer-account';
    }
    if (
      safeGetSession(ADMIN_SESSION_STORAGE_KEY) === '1' &&
      safeGetSession(ADMIN_SCREEN_STORAGE_KEY) === '1'
    ) {
      return 'admin-console';
    }
    return 'buyer-home';
  });

  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [buyerProfile, setBuyerProfile] = useState<UserBuyerProfile | null>(null);
  const [userOrders, setUserOrders] = useState<UserOrderRecord[]>([]);
  const [trustedNowMs, setTrustedNowMs] = useState<number>(() =>
    getTrustedServerNowMs()
  );

  // PWA Install State & Prompt Capture
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isRunningStandalone());
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  const [approvedProducts, setApprovedProducts] = useState<Product[]>([]);
  const [productsLoading, setProductsLoading] = useState(true);
  const [categories, setCategories] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings>(
    DEFAULT_PLATFORM_SETTINGS
  );
  const [splashScreens, setSplashScreens] = useState<SplashScreenItem[]>(
    DEFAULT_SPLASH_SCREENS
  );
  const [storeWhatsappNumber, setStoreWhatsappNumber] = useState<string>(
    DEFAULT_STORE_WHATSAPP_NUMBER
  );
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [campusStore, setCampusStore] = useState(() =>
    getCampusExtensionsSnapshot()
  );
  const [deletedProductIds, setDeletedProductIds] = useState<string[]>(() =>
    getDeletedProductIds()
  );
  const [favoriteIds, setFavoriteIds] = useState<string[]>(() =>
    loadSavedFavorites()
  );

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [initialCategoryFilter, setInitialCategoryFilter] = useState<string>('all');
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>('NGN');
  const hasAppliedInitialAuthRoute = useRef(false);
  const handledSharedProductRef = useRef(false);

  // Global PWA Install Prompt & Standalone Detection
  useEffect(() => {
    setIsInstalled(isRunningStandalone());

    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayModeChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };
    mediaQuery?.addEventListener?.('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery?.removeEventListener?.('change', handleDisplayModeChange);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
      }
    } catch {
      // Ignore user prompt cancellation errors
    } finally {
      setDeferredPrompt(null);
    }
  };

  // Firebase Auth session persistence listener (Email/Password users stay logged in across reloads)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthLoading(false);

      if (!hasAppliedInitialAuthRoute.current) {
        hasAppliedInitialAuthRoute.current = true;
        setScreen((prev) => {
          if (prev === 'admin-console') return prev;
          return user ? 'buyer-home' : 'buyer-account';
        });
      }
    });
    return () => unsubAuth();
  }, []);

  // Subscribe to signed-in user's Firestore/cached profile (username, avatar, status) & WhatsApp order history
  useEffect(() => {
    if (!authUser?.uid) {
      setBuyerProfile(null);
      setUserOrders([]);
      return;
    }

    const unsubProfile = subscribeUserAccountProfile(
      authUser.uid,
      authUser.email || '',
      authUser.displayName || '',
      setBuyerProfile
    );
    const unsubOrders = subscribeUserOrders(authUser.uid, setUserOrders);

    return () => {
      unsubProfile();
      unsubOrders();
    };
  }, [authUser?.uid, authUser?.email, authUser?.displayName]);

  // Trusted Server Time Sync (monotonic elapsed anchor; immune to device clock spoofing)
  useEffect(() => {
    let active = true;
    syncTrustedServerTime().then((nowMs) => {
      if (active) setTrustedNowMs(nowMs);
    });
    const interval = window.setInterval(() => {
      setTrustedNowMs(getTrustedServerNowMs());
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  // Store metadata & admin overlay subscriptions
  useEffect(() => {
    const unsubCampus = subscribeCampusExtensions(setCampusStore);
    const unsubOverlay = subscribeAdminOverlay(() => {
      setDeletedProductIds(getDeletedProductIds());
    });
    return () => {
      unsubCampus();
      unsubOverlay();
    };
  }, []);

  // Public Marketplace Subscriptions (Approved Products, Categories, Platform Settings, Splash Screens, Global Store WhatsApp)
  useEffect(() => {
    const unsubProducts = subscribeApprovedProducts((list) => {
      setApprovedProducts(list);
      setProductsLoading(false);
    });
    const unsubCategories = subscribeCategories(setCategories);
    const unsubSettings = subscribePlatformSettings((settings) => {
      setPlatformSettings(settings);
      setSettingsLoading(false);
    });
    const unsubSplash = subscribeSplashScreens(setSplashScreens);
    const unsubStoreWhatsapp = subscribeStoreWhatsAppNumber(setStoreWhatsappNumber);

    return () => {
      unsubProducts();
      unsubCategories();
      unsubSettings();
      unsubSplash();
      unsubStoreWhatsapp();
    };
  }, []);

  // Live Firestore product hydration & deleted product filtering
  const effectiveProducts = useMemo(() => {
    const normalizeAndHydrate = (p: Product): Product =>
      hydrateProductWithCampusMetadata(p, campusStore);

    const deletedSet = new Set(Array.isArray(deletedProductIds) ? deletedProductIds : []);
    return (Array.isArray(approvedProducts) ? approvedProducts : [])
      .filter((p) => Boolean(p && p.id && !deletedSet.has(p.id)))
      .map(normalizeAndHydrate);
  }, [approvedProducts, campusStore, deletedProductIds]);

  const layoutUserProfile: UserProfile | null = useMemo(() => {
    if (!authUser) return null;
    const emailPrefix = authUser.email?.split('@')[0] || 'Account';
    const resolvedUsername =
      buyerProfile?.username?.trim() || authUser.displayName?.trim() || emailPrefix;
    return {
      uid: authUser.uid,
      displayName: resolvedUsername,
      username: resolvedUsername,
      email: buyerProfile?.email || authUser.email || '',
      photoURL: buyerProfile?.photoURL || authUser.photoURL || '',
      role: 'buyer',
    };
  }, [authUser, buyerProfile]);

  // Open shared ?product=<id> link automatically once products are loaded
  useEffect(() => {
    if (handledSharedProductRef.current || effectiveProducts.length === 0) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const sharedId = params.get('product');
      if (!sharedId) {
        handledSharedProductRef.current = true;
        return;
      }
      const match = effectiveProducts.find((p) => p.id === sharedId);
      if (match) {
        handledSharedProductRef.current = true;
        setSelectedProduct(match);
        setScreen('product-detail');
      }
    } catch {
      handledSharedProductRef.current = true;
    }
  }, [effectiveProducts]);

  const handleToggleFavorite = (productId: string) => {
    if (!authUser) {
      showToast('Sign in to save favorites to your account.', 'info');
      setScreen('buyer-account');
      window.scrollTo(0, 0);
      return;
    }
    const alreadySaved = favoriteIds.includes(productId);
    const next = alreadySaved
      ? favoriteIds.filter((id) => id !== productId)
      : [...favoriteIds, productId];
    setFavoriteIds(next);
    safeSetLocal(SAVED_FAVORITES_STORAGE_KEY, JSON.stringify(next));
    showToast(
      alreadySaved ? 'Removed from Favorites' : 'Added to Favorites',
      alreadySaved ? 'info' : 'success'
    );
  };

  const handleViewProduct = (product: Product) => {
    setSelectedProduct(product);
    setScreen('product-detail');
    window.scrollTo(0, 0);
  };

  // ============================================================================
  // Render Routing: 3-Screen Splash -> Login/Sign-Up Screen -> Home Page
  // ============================================================================

  // 0. Dynamic 3-Screen Splash Sequence (first visit only via hasSeenSplash)
  if (showSplash && screen !== 'admin-console') {
    return (
      <SplashScreen
        initialScreens={splashScreens}
        onComplete={() => {
          safeSetLocal(SPLASH_SEEN_KEY, '1');
          setShowSplash(false);
          setScreen(authUser ? 'buyer-home' : 'buyer-account');
        }}
      />
    );
  }

  // 1. Private Admin Console (Password-gated via "admin120" search trigger, completely separate)
  if (screen === 'admin-console') {
    const isSessionUnlocked = adminAuthed;

    if (!isSessionUnlocked) {
      return (
        <AdminPasswordModal
          onUnlock={() => {
            safeSetSession(ADMIN_SCREEN_STORAGE_KEY, '1');
            setAdminAuthed(true);
          }}
        />
      );
    }

    return (
      <AdminConsole
        categories={categories}
        platformSettings={platformSettings}
        storeWhatsappNumber={storeWhatsappNumber}
        trustedNowMs={trustedNowMs}
        onLockAdmin={() => {
          safeRemoveSession(ADMIN_SESSION_STORAGE_KEY);
          safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
          setAdminAuthed(false);
          setScreen(authUser ? 'buyer-home' : 'buyer-account');
        }}
        onExitAdmin={() => {
          safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
          setScreen(authUser ? 'buyer-home' : 'buyer-account');
        }}
      />
    );
  }

  // 2. Storefront Interface (Home, Categories, Favorites, Product Detail, Account)
  const featuredProducts = (effectiveProducts || []).filter((p) => Boolean(p?.featured));

  return (
    <BuyerLayout
      activeScreen={screen}
      onNavigate={(next) => {
        if (next === 'buyer-categories') {
          setInitialCategoryFilter('all');
        }
        setScreen(next);
      }}
      userProfile={layoutUserProfile}
      platformSettings={platformSettings}
      featuredProducts={featuredProducts}
      onSelectProduct={handleViewProduct}
      favoritesCount={authUser ? favoriteIds.length : 0}
      onAdminTrigger={() => {
        const unlocked = safeGetSession(ADMIN_SESSION_STORAGE_KEY) === '1';
        setAdminAuthed(unlocked);
        if (unlocked) {
          safeSetSession(ADMIN_SCREEN_STORAGE_KEY, '1');
        }
        setScreen('admin-console');
      }}
    >
      {screen === 'buyer-home' && (
        <BuyerHomePage
          products={effectiveProducts}
          categories={categories}
          platformSettings={platformSettings}
          displayCurrency={displayCurrency}
          onChangeCurrency={setDisplayCurrency}
          favoriteIds={authUser ? favoriteIds : []}
          onToggleFavorite={handleToggleFavorite}
          onViewProduct={handleViewProduct}
          onOpenCategories={(categoryId) => {
            setInitialCategoryFilter(categoryId || 'all');
            setScreen('buyer-categories');
          }}
          loading={productsLoading}
          bannersLoading={settingsLoading}
        />
      )}

      {screen === 'buyer-categories' && (
        <CategoriesView
          categories={categories}
          products={effectiveProducts}
          displayCurrency={displayCurrency}
          favoriteIds={authUser ? favoriteIds : []}
          initialCategoryId={initialCategoryFilter}
          onToggleFavorite={handleToggleFavorite}
          onViewProduct={handleViewProduct}
        />
      )}

      {screen === 'product-detail' && selectedProduct && (
        <ProductDetailView
          product={
            effectiveProducts.find((p) => p.id === selectedProduct.id) ||
            selectedProduct
          }
          userId={authUser?.uid}
          platformSettings={platformSettings}
          storeWhatsappNumber={storeWhatsappNumber}
          trustedNowMs={trustedNowMs}
          displayCurrency={displayCurrency}
          onChangeCurrency={setDisplayCurrency}
          isFavorite={Boolean(authUser && (favoriteIds || []).includes(selectedProduct.id))}
          onToggleFavorite={handleToggleFavorite}
          onBack={() => setScreen('buyer-home')}
        />
      )}

      {screen === 'product-detail' && !selectedProduct && (
        <div className="h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center px-4 text-center space-y-4">
          <h2 className="font-display font-bold text-2xl text-[#0F172A]">
            Product Unavailable
          </h2>
          <p className="text-sm text-slate-600 max-w-sm">
            This item is no longer selected. Return to the store catalog to keep browsing.
          </p>
          <button
            type="button"
            onClick={() => setScreen('buyer-home')}
            className="px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Back to Store
          </button>
        </div>
      )}

      {screen === 'buyer-favorites' && (
        <FavoritesView
          products={effectiveProducts}
          favoriteIds={authUser ? favoriteIds : []}
          isAuthenticated={Boolean(authUser)}
          displayCurrency={displayCurrency}
          onToggleFavorite={handleToggleFavorite}
          onViewProduct={handleViewProduct}
          onBrowseHome={() => setScreen('buyer-home')}
          onGoToAccount={() => setScreen('buyer-account')}
        />
      )}

      {screen === 'buyer-account' && (
        <AccountView
          authUser={authUser}
          authLoading={authLoading}
          buyerProfile={buyerProfile}
          orders={userOrders}
          favoritesCount={authUser ? favoriteIds.length : 0}
          isInstalled={isInstalled}
          canInstallApp={!isInstalled && deferredPrompt !== null}
          onInstallApp={handleInstallApp}
          onAuthSuccess={() => setScreen('buyer-home')}
          onBrowseHome={() => setScreen('buyer-home')}
          onOpenFavorites={() => setScreen('buyer-favorites')}
        />
      )}
    </BuyerLayout>
  );
}
