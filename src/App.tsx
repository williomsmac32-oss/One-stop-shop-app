import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { AccountView } from './components/AccountView';
import {
  AdminConsole,
  parseAdminTab,
  type AdminTab,
} from './components/AdminConsole';
import {
  ADMIN_SESSION_STORAGE_KEY,
  AdminPasswordModal,
} from './components/AdminPasswordModal';
import { BuyerHomePage } from './components/BuyerHomePage';
import { BuyerLayout } from './components/BuyerLayout';
import { CategoriesView } from './components/CategoriesView';
import { FavoritesView } from './components/FavoritesView';
import { FloatingAiChat } from './components/FloatingAiChat';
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
  updateUserCurrencyPreference,
} from './services/marketplaceService';
import {
  fetchExchangeRates,
  loadCurrencySelectionFromStorage,
  normalizeCurrencyCode,
  saveCurrencySelectionToStorage,
} from './services/currencyService';
import { verifyPaystackPayment } from './services/paystackService';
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
const ADMIN_TAB_STORAGE_KEY = 'onestopshop_admin_tab';
const LEGACY_ADMIN_SESSION_STORAGE_KEY = 'campus_market_admin_authed';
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
    const search = window.location.search.toLowerCase();
    return (
      path === '/admin' ||
      path.startsWith('/admin/') ||
      hash === '#admin' ||
      hash.startsWith('#/admin') ||
      search.includes('admin=')
    );
  } catch {
    return false;
  }
}

function isAdminSessionAuthenticated(): boolean {
  return safeGetSession(ADMIN_SESSION_STORAGE_KEY) === 'true';
}

function resolveInitialAdminTab(allowUrlTab: boolean): AdminTab {
  if (allowUrlTab && typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const queryTab = parseAdminTab(params.get('tab'));
      if (queryTab) return queryTab;
      const hashTab = parseAdminTab(window.location.hash.replace(/^#/, ''));
      if (hashTab) return hashTab;
    } catch {
      // Ignore URL parse errors
    }
  }
  const stored = parseAdminTab(safeGetSession(ADMIN_TAB_STORAGE_KEY));
  return stored || 'all-live-products';
}

function clearAdminTabUrlParam(): void {
  try {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('tab');
    const cleanHash = parseAdminTab(url.hash.replace(/^#/, '')) ? '' : url.hash;
    window.history.replaceState(null, '', url.pathname + url.search + cleanHash);
  } catch {
    // Ignore history restrictions
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary caught error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-5">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-7 text-center space-y-4 shadow-xs">
            <h1 className="font-display font-bold text-lg text-[#0F172A]">
              Oops, something went wrong. Please refresh.
            </h1>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                window.location.reload();
              }}
              className="inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

function AppContent() {
  const { showToast } = useToast();
  const initialDirectAdminAttempt = isDirectAdminUrlAttempt();

  const [adminAuthed, setAdminAuthed] = useState<boolean>(() =>
    isAdminSessionAuthenticated()
  );
  const [showAdminPrompt, setShowAdminPrompt] = useState<boolean>(false);
  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (
      !initialDirectAdminAttempt &&
      isAdminSessionAuthenticated() &&
      safeGetSession(ADMIN_SCREEN_STORAGE_KEY) === '1'
    ) {
      return false;
    }
    return safeGetLocal(SPLASH_SEEN_KEY) !== '1';
  });

  const [screen, setScreen] = useState<AppScreen>(() => {
    if (initialDirectAdminAttempt) {
      safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
      safeRemoveSession(ADMIN_TAB_STORAGE_KEY);
      try {
        window.history.replaceState(null, '', '/');
      } catch {
        // Ignore history restrictions
      }
      return 'buyer-home';
    }
    if (
      isAdminSessionAuthenticated() &&
      safeGetSession(ADMIN_SCREEN_STORAGE_KEY) === '1'
    ) {
      return 'admin-console';
    }
    return 'buyer-home';
  });

  const [adminTab, setAdminTab] = useState<AdminTab>(() =>
    resolveInitialAdminTab(!initialDirectAdminAttempt && isAdminSessionAuthenticated())
  );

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
  const [displayCurrency, setDisplayCurrency] = useState<CurrencyCode>(
    () => loadCurrencySelectionFromStorage().currency
  );
  const hasAppliedInitialAuthRoute = useRef(false);
  const handledSharedProductRef = useRef(false);
  const syncedProfileCurrencyUidRef = useRef<string | null>(null);
  const handledPaystackRefRef = useRef<string | null>(null);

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

  // Block direct /admin URL/hash navigation at runtime and enforce strict admin_auth session guard
  useEffect(() => {
    const handleRouteGuard = () => {
      if (isDirectAdminUrlAttempt()) {
        safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
        setShowAdminPrompt(false);
        try {
          window.history.replaceState(null, '', '/');
        } catch {
          // Ignore history restrictions
        }
        setScreen('buyer-home');
      }
    };

    window.addEventListener('popstate', handleRouteGuard);
    window.addEventListener('hashchange', handleRouteGuard);
    return () => {
      window.removeEventListener('popstate', handleRouteGuard);
      window.removeEventListener('hashchange', handleRouteGuard);
    };
  }, []);

  useEffect(() => {
    const handleProductBack = () => {
      if (screen === 'product-detail') {
        setScreen('buyer-home');
      }
    };

    window.addEventListener('popstate', handleProductBack);
    return () => window.removeEventListener('popstate', handleProductBack);
  }, [screen]);

  useEffect(() => {
    if (screen === 'admin-console' && (!adminAuthed || !isAdminSessionAuthenticated())) {
      safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
      setAdminAuthed(false);
      setScreen('buyer-home');
    }
  }, [screen, adminAuthed]);

  // Firebase Auth session persistence listener (Email/Password users stay logged in across reloads)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthLoading(false);

      if (!hasAppliedInitialAuthRoute.current) {
        hasAppliedInitialAuthRoute.current = true;
        setScreen((prev) => {
          if (prev === 'admin-console' && isAdminSessionAuthenticated()) return prev;
          if (initialDirectAdminAttempt) return 'buyer-home';
          return user ? 'buyer-home' : 'buyer-account';
        });
      }
    });
    return () => unsubAuth();
  }, [initialDirectAdminAttempt]);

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

  // Hydrate displayCurrency from signed-in Firestore profile once per authenticated user
  useEffect(() => {
    if (!authUser?.uid) {
      syncedProfileCurrencyUidRef.current = null;
      return;
    }
    if (!buyerProfile || buyerProfile.uid !== authUser.uid) return;
    if (syncedProfileCurrencyUidRef.current === authUser.uid) return;

    if (buyerProfile.currency) {
      const normalized = normalizeCurrencyCode(buyerProfile.currency);
      setDisplayCurrency(normalized);
      saveCurrencySelectionToStorage(normalized, buyerProfile.country);
      syncedProfileCurrencyUidRef.current = authUser.uid;
    }
  }, [authUser?.uid, buyerProfile]);

  const handleChangeCurrency = (nextCurrency: CurrencyCode) => {
    const normalized = normalizeCurrencyCode(nextCurrency);
    setDisplayCurrency(normalized);
    saveCurrencySelectionToStorage(normalized);
    if (authUser?.uid) {
      syncedProfileCurrencyUidRef.current = authUser.uid;
      void updateUserCurrencyPreference(authUser.uid, normalized, buyerProfile);
    }
  };

  // Real-time Exchange Rate API sync (cached in localStorage for 1 hour)
  useEffect(() => {
    void fetchExchangeRates();
    const interval = window.setInterval(() => {
      void fetchExchangeRates();
    }, 60 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, []);

  // Paystack redirect callback verification (?reference=... or ?trxref=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const ref = (
        url.searchParams.get('reference') ||
        url.searchParams.get('trxref') ||
        ''
      ).trim();
      if (!ref || handledPaystackRefRef.current === ref) return;
      handledPaystackRefRef.current = ref;

      url.searchParams.delete('reference');
      url.searchParams.delete('trxref');
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);

      void verifyPaystackPayment(ref)
        .then((verification) => {
          if (verification.verified) {
            showToast(
              `Payment confirmed (${verification.reference})`,
              'success'
            );
          } else {
            showToast(
              `Payment status: ${verification.status || 'pending'}`,
              'info'
            );
          }
        })
        .catch(() => {
          // Ignore verification errors when key is not configured or reference is stale
        });
    } catch {
      // Ignore malformed URL parameters
    }
  }, [showToast]);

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
    try {
      window.history.pushState({ screen: 'product-detail' }, '');
    } catch {
      // Ignore history restrictions
    }
    setSelectedProduct(product);
    setScreen('product-detail');
    window.scrollTo(0, 0);
  };

  const safeCategories = Array.isArray(categories) ? categories : DEFAULT_CATEGORIES;
  const safeSplashScreens =
    Array.isArray(splashScreens) && splashScreens.length > 0
      ? splashScreens
      : DEFAULT_SPLASH_SCREENS;
  const safeFavoriteIds = Array.isArray(favoriteIds) ? favoriteIds : [];
  const safeUserOrders = Array.isArray(userOrders) ? userOrders : [];
  const isAdminUnlocked = adminAuthed && isAdminSessionAuthenticated();

  // ============================================================================
  // Render Routing: 3-Screen Splash -> Login/Sign-Up Screen -> Home Page
  // ============================================================================

  // 0. Dynamic 3-Screen Splash Sequence (first visit only via hasSeenSplash)
  if (showSplash && !(screen === 'admin-console' && isAdminUnlocked)) {
    return (
      <div className="min-h-screen max-w-md mx-auto bg-[#F8FAFC] shadow-sm relative overflow-x-hidden">
        <SplashScreen
          initialScreens={safeSplashScreens}
          onComplete={() => {
            safeSetLocal(SPLASH_SEEN_KEY, '1');
            setShowSplash(false);
            setScreen(authUser ? 'buyer-home' : 'buyer-account');
          }}
        />
      </div>
    );
  }

  // 1. Private Admin Console (Strictly guarded by admin_auth === 'true' + admin search trigger)
  if (screen === 'admin-console' && isAdminUnlocked) {
    return (
      <AdminConsole
        categories={safeCategories}
        platformSettings={platformSettings || DEFAULT_PLATFORM_SETTINGS}
        storeWhatsappNumber={storeWhatsappNumber}
        trustedNowMs={trustedNowMs}
        initialTab={adminTab}
        onTabChange={(nextTab) => {
          setAdminTab(nextTab);
          safeSetSession(ADMIN_TAB_STORAGE_KEY, nextTab);
        }}
        onLockAdmin={() => {
          safeRemoveSession(ADMIN_SESSION_STORAGE_KEY);
          safeRemoveSession(LEGACY_ADMIN_SESSION_STORAGE_KEY);
          safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
          safeRemoveSession(ADMIN_TAB_STORAGE_KEY);
          clearAdminTabUrlParam();
          setAdminAuthed(false);
          setAdminTab('all-live-products');
          setShowAdminPrompt(false);
          setScreen('buyer-home');
        }}
        onExitAdmin={() => {
          safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
          safeRemoveSession(ADMIN_TAB_STORAGE_KEY);
          clearAdminTabUrlParam();
          setScreen('buyer-home');
        }}
      />
    );
  }

  // 2. Storefront Interface (Home, Categories, Favorites, Product Detail, Account)
  const featuredProducts = (effectiveProducts || []).filter((p) => Boolean(p?.featured));
  const activeBuyerScreen: AppScreen =
    screen === 'admin-console' ? 'buyer-home' : screen;

  return (
    <div className="min-h-screen max-w-md mx-auto bg-[#F8FAFC] shadow-sm relative overflow-x-hidden">
      <BuyerLayout
        activeScreen={activeBuyerScreen}
        onNavigate={(next) => {
          if (next === 'buyer-categories') {
            setInitialCategoryFilter('all');
          }
          setScreen(next);
        }}
        userProfile={layoutUserProfile}
        platformSettings={platformSettings || DEFAULT_PLATFORM_SETTINGS}
        featuredProducts={featuredProducts}
        onSelectProduct={handleViewProduct}
        favoritesCount={authUser ? safeFavoriteIds.length : 0}
        displayCurrency={displayCurrency}
        onChangeCurrency={handleChangeCurrency}
        onAdminTrigger={() => {
          const unlocked = isAdminSessionAuthenticated();
          setAdminAuthed(unlocked);
          if (unlocked) {
            safeSetSession(ADMIN_SCREEN_STORAGE_KEY, '1');
            setScreen('admin-console');
          } else {
            safeRemoveSession(ADMIN_SCREEN_STORAGE_KEY);
            setShowAdminPrompt(true);
          }
        }}
      >
        {activeBuyerScreen === 'buyer-home' && (
          <BuyerHomePage
            products={effectiveProducts}
            categories={safeCategories}
            platformSettings={platformSettings || DEFAULT_PLATFORM_SETTINGS}
            displayCurrency={displayCurrency}
            onChangeCurrency={handleChangeCurrency}
            favoriteIds={authUser ? safeFavoriteIds : []}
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

        {activeBuyerScreen === 'buyer-categories' && (
          <CategoriesView
            categories={safeCategories}
            products={effectiveProducts}
            displayCurrency={displayCurrency}
            favoriteIds={authUser ? safeFavoriteIds : []}
            initialCategoryId={initialCategoryFilter}
            onToggleFavorite={handleToggleFavorite}
            onViewProduct={handleViewProduct}
          />
        )}

        {activeBuyerScreen === 'product-detail' && selectedProduct && (
          <ProductDetailView
            product={
              effectiveProducts.find((p) => p.id === selectedProduct.id) ||
              selectedProduct
            }
            userId={authUser?.uid}
            userEmail={buyerProfile?.email || authUser?.email || ''}
            buyerProfile={buyerProfile}
            platformSettings={platformSettings || DEFAULT_PLATFORM_SETTINGS}
            storeWhatsappNumber={storeWhatsappNumber}
            trustedNowMs={trustedNowMs}
            displayCurrency={displayCurrency}
            onChangeCurrency={handleChangeCurrency}
            isFavorite={Boolean(authUser && safeFavoriteIds.includes(selectedProduct.id))}
            onToggleFavorite={handleToggleFavorite}
            onRequireAuth={() => {
              setScreen('buyer-account');
              window.scrollTo(0, 0);
            }}
            onBack={() => setScreen('buyer-home')}
          />
        )}

        {activeBuyerScreen === 'product-detail' && !selectedProduct && (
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

        {activeBuyerScreen === 'buyer-favorites' && (
          <FavoritesView
            products={effectiveProducts}
            favoriteIds={authUser ? safeFavoriteIds : []}
            isAuthenticated={Boolean(authUser)}
            displayCurrency={displayCurrency}
            onToggleFavorite={handleToggleFavorite}
            onViewProduct={handleViewProduct}
            onBrowseHome={() => setScreen('buyer-home')}
            onGoToAccount={() => setScreen('buyer-account')}
          />
        )}

        {activeBuyerScreen === 'buyer-account' && (
          <AccountView
            authUser={authUser}
            authLoading={authLoading}
            buyerProfile={buyerProfile}
            orders={safeUserOrders}
            favoritesCount={authUser ? safeFavoriteIds.length : 0}
            storeWhatsappNumber={storeWhatsappNumber}
            isInstalled={isInstalled}
            canInstallApp={!isInstalled && deferredPrompt !== null}
            onInstallApp={handleInstallApp}
            onAuthSuccess={() => setScreen('buyer-home')}
            onBrowseHome={() => setScreen('buyer-home')}
            onOpenFavorites={() => setScreen('buyer-favorites')}
          />
        )}
      </BuyerLayout>

      {showAdminPrompt && (
        <AdminPasswordModal
          onUnlock={() => {
            safeSetSession(ADMIN_SCREEN_STORAGE_KEY, '1');
            setAdminAuthed(true);
            setShowAdminPrompt(false);
            setScreen('admin-console');
          }}
          onCancel={() => setShowAdminPrompt(false)}
        />
      )}

      {!showAdminPrompt && (
        <FloatingAiChat elevatedBottom={activeBuyerScreen === 'product-detail'} />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <div className="min-h-screen w-full bg-[#F1F5F9]">
        <AppContent />
      </div>
    </ErrorBoundary>
  );
}
