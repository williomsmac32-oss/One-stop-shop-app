import React, { useEffect, useRef, useState } from 'react';
import { sendPasswordResetEmail, type User as FirebaseUser } from 'firebase/auth';
import { auth } from '../lib/firebase';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Heart,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  ShoppingBag,
  Smartphone,
  User,
  UserPlus,
  X,
  Globe,
} from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  getCurrencyForCountry,
  saveCurrencySelectionToStorage,
} from '../services/currencyService';
import {
  DEFAULT_STORE_WHATSAPP_NUMBER,
  createAccountWithEmail,
  signInWithEmail,
  signOutEmailAccount,
  updateUserAccountAvatar,
} from '../services/marketplaceService';
import type { UserBuyerProfile, UserOrderRecord } from '../types/marketplace';
import { normalizeWhatsAppNumber } from '../utils/formatters';
import { ProductImage } from './CampusMarketLogo';
import { useToast } from './Toast';

interface AccountViewProps {
  authUser: FirebaseUser | null;
  authLoading?: boolean;
  buyerProfile?: UserBuyerProfile | null;
  orders?: UserOrderRecord[];
  favoritesCount: number;
  storeWhatsappNumber?: string;
  isInstalled?: boolean;
  canInstallApp?: boolean;
  onInstallApp?: () => Promise<void> | void;
  onAuthSuccess: () => void;
  onBrowseHome: () => void;
  onOpenFavorites?: () => void;
}

type AuthMode = 'signin' | 'signup';

async function compressAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const size = 240;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = Math.max(0, (img.width - minSide) / 2);
        const sy = Math.max(0, (img.height - minSide) / 2);
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function formatOrderDate(order: UserOrderRecord): string {
  const rawMs =
    typeof order?.createdAtMs === 'number' && Number.isFinite(order.createdAtMs)
      ? order.createdAtMs
      : Date.now();
  try {
    return new Intl.DateTimeFormat('en-NG', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(rawMs));
  } catch {
    return new Date(rawMs).toLocaleDateString();
  }
}

export const AccountView: React.FC<AccountViewProps> = ({
  authUser,
  authLoading = false,
  buyerProfile,
  orders = [],
  favoritesCount,
  storeWhatsappNumber = DEFAULT_STORE_WHATSAPP_NUMBER,
  isInstalled = false,
  canInstallApp = false,
  onInstallApp,
  onAuthSuccess,
  onBrowseHome,
  onOpenFavorites,
}) => {
  const { showToast } = useToast();
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [username, setUsername] = useState('');
  const [country, setCountry] = useState('Nigeria');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loadingAction, setLoadingAction] = useState<
    'signin' | 'create' | 'reset' | 'signout' | 'avatar' | 'install' | null
  >(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);
  const [showInstallModal, setShowInstallModal] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const safeFavoritesCount = Number.isFinite(favoritesCount) ? favoritesCount : 0;
  const safeOrders = Array.isArray(orders) ? orders : [];
  const normalizedSupportWhatsapp = normalizeWhatsAppNumber(storeWhatsappNumber || '');
  const activeSupportWhatsapp = /^[0-9]{7,15}$/.test(normalizedSupportWhatsapp)
    ? normalizedSupportWhatsapp
    : DEFAULT_STORE_WHATSAPP_NUMBER;
  const storeSupportWhatsappUrl = `https://wa.me/${activeSupportWhatsapp}`;
  const isBusy = loadingAction !== null;
  const isStandaloneMode =
    typeof window !== 'undefined' &&
    ((typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true);
  const showInstallCard = !isInstalled && !isStandaloneMode;

  useEffect(() => {
    if (!showInstallModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowInstallModal(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showInstallModal]);

  const handleInstallClick = async () => {
    if (!showInstallCard || isBusy) return;
    if (canInstallApp && onInstallApp) {
      setLoadingAction('install');
      try {
        await onInstallApp();
      } finally {
        setLoadingAction(null);
      }
      return;
    }

    // Fallback when native beforeinstallprompt is blocked or unsupported (e.g., iOS Safari / preview iframe)
    setShowInstallModal(true);
  };

  const renderInstallCard = () => {
    if (!showInstallCard) return null;
    return (
      <section className="rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Smartphone className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h2 className="font-display font-bold text-base text-[#0F172A]">
              Get the App
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Install for faster loading &amp; offline access.
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={isBusy}
          onClick={handleInstallClick}
          className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {loadingAction === 'install' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span>{loadingAction === 'install' ? 'Installing...' : 'Install App'}</span>
        </button>
      </section>
    );
  };

  const renderInstallFallbackModal = () => {
    if (!showInstallModal) return null;
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-fallback-title"
        onClick={() => setShowInstallModal(false)}
        className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <h3
                id="install-fallback-title"
                className="font-display font-bold text-base text-[#0F172A]"
              >
                Install ONE STOP SHOP
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowInstallModal(false)}
              aria-label="Close install instructions"
              className="w-8 h-8 rounded-full bg-[#F8FAFC] hover:bg-[#EFF6FF] text-slate-500 hover:text-[#1E3A8A] flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            To install this app: Tap the Share icon (or browser menu) and select &lsquo;Add to Home Screen&rsquo;.
          </p>

          <button
            type="button"
            onClick={() => setShowInstallModal(false)}
            className="w-full min-h-[44px] inline-flex items-center justify-center px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    );
  };

  const validateInputs = (mode: AuthMode): boolean => {
    if (mode === 'signup') {
      const trimmedUsername = username.trim();
      if (trimmedUsername.length < 2) {
        setAuthError('Please enter a username (at least 2 characters).');
        return false;
      }
    }
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setAuthError('Please enter a valid email address.');
      return false;
    }
    if (!password || password.length < 6) {
      setAuthError('Please enter a password of at least 6 characters.');
      return false;
    }
    return true;
  };

  const handleForgotPassword = async () => {
    if (isBusy) return;
    setAuthError(null);
    setResetSuccess(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      const msg = 'Please enter your email address first.';
      setAuthError(msg);
      showToast(msg, 'error');
      return;
    }

    setLoadingAction('reset');
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      const successMsg =
        'Password reset link sent to your email! Please check your inbox.';
      setResetSuccess(successMsg);
      showToast(successMsg, 'success');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      let errorMsg =
        err instanceof Error
          ? err.message
          : 'Unable to send password reset email. Please try again.';
      if (code === 'auth/user-not-found') {
        errorMsg = 'No account found with that email address.';
      } else if (code === 'auth/invalid-email') {
        errorMsg = 'Please enter a valid email address.';
      } else if (code === 'auth/too-many-requests') {
        errorMsg = 'Too many requests. Please wait a moment and try again.';
      }
      setAuthError(errorMsg);
      showToast(errorMsg, 'error');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isBusy) return;
    setAuthError(null);
    setResetSuccess(null);
    if (!validateInputs(authMode)) return;

    if (authMode === 'signin') {
      setLoadingAction('signin');
      try {
        await signInWithEmail(email, password);
        setPassword('');
        showToast('Signed in successfully!', 'success');
        onAuthSuccess();
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to sign in. Please check your email and password.';
        setAuthError(msg);
        showToast(msg, 'error');
      } finally {
        setLoadingAction(null);
      }
      return;
    }

    setLoadingAction('create');
    try {
      const selectedCurrency = getCurrencyForCountry(country);
      saveCurrencySelectionToStorage(selectedCurrency, country);
      await createAccountWithEmail(
        email,
        password,
        username,
        country,
        selectedCurrency
      );
      setPassword('');
      showToast('Account created! Welcome to ONE STOP SHOP.', 'success');
      onAuthSuccess();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to create account. Please try again.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleSignOut = async () => {
    if (isBusy) return;
    setAuthError(null);
    setLoadingAction('signout');
    try {
      await signOutEmailAccount();
      showToast('Signed out of your account.', 'info');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to sign out right now.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setLoadingAction(null);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !authUser?.uid || isBusy) return;

    setLoadingAction('avatar');
    setAuthError(null);
    try {
      const dataUrl = await compressAvatarFile(file);
      await updateUserAccountAvatar(authUser.uid, dataUrl, buyerProfile);
      showToast('Profile photo updated!', 'success');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to update profile photo.';
      setAuthError(msg);
      showToast(msg, 'error');
    } finally {
      setLoadingAction(null);
    }
  };

  if (authLoading) {
    return (
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-14">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-6 h-6 text-[#2563EB] animate-spin" />
          <p className="text-sm text-slate-500">Checking your account session...</p>
        </div>
      </div>
    );
  }

  if (authUser) {
    const userEmail = buyerProfile?.email || authUser.email || 'Signed-in shopper';
    const displayUsername =
      buyerProfile?.username?.trim() ||
      authUser.displayName?.trim() ||
      userEmail.split('@')[0] ||
      'Buyer';
    const initial = displayUsername.charAt(0).toUpperCase() || 'B';
    const avatarUrl = buyerProfile?.photoURL || authUser.photoURL || '';
    const accountStatus = 'Active Buyer';

    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        {/* Profile Header Card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-6 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
                {avatarUrl ? (
                  <img
                    src={avatarUrl}
                    alt={`${displayUsername} avatar`}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-full object-cover border-2 border-[#DBEAFE]"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-full bg-[#2563EB] text-white flex items-center justify-center font-display font-bold text-2xl border-2 border-[#DBEAFE]">
                    {initial}
                  </div>
                )}
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => avatarInputRef.current?.click()}
                  aria-label="Upload profile avatar"
                  title="Upload profile photo"
                  className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-white border border-slate-200 shadow-sm flex items-center justify-center text-[#2563EB] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                >
                  {loadingAction === 'avatar' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>

              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display font-bold text-xl text-[#0F172A] truncate">
                    {displayUsername}
                  </h1>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>{accountStatus}</span>
                  </span>
                </div>
                <p className="text-sm text-slate-600 truncate">{userEmail}</p>
                {(buyerProfile?.country || buyerProfile?.currency) && (
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Globe className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>
                      {buyerProfile?.country || 'Global'}
                      {buyerProfile?.currency ? ` · ${buyerProfile.currency}` : ''}
                    </span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {authError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800"
            >
              {authError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {onOpenFavorites && (
              <button
                type="button"
                onClick={onOpenFavorites}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1E3A8A] text-sm font-semibold transition-colors cursor-pointer"
              >
                <Heart className="w-4 h-4" />
                <span>Saved Favorites ({safeFavoritesCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBrowseHome}
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <span>Browse Store</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* Conditional PWA Install App Card (Hidden when installed or prompt unavailable) */}
        {renderInstallCard()}

        {/* Order History Section */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-4 shadow-xs">
          <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base sm:text-lg text-[#0F172A]">
                  Order History
                </h2>
                <p className="text-xs text-slate-500">
                  Products you clicked to order on WhatsApp
                </p>
              </div>
            </div>
            <span className="text-xs font-mono font-semibold text-[#1E3A8A] tabular-nums">
              {safeOrders.length} {safeOrders.length === 1 ? 'order' : 'orders'}
            </span>
          </div>

          {safeOrders.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-medium text-slate-700">No WhatsApp orders yet</p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Tap &ldquo;Chat on WhatsApp&rdquo; on any product page and your order activity will appear here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {safeOrders.map((order) => (
                <div
                  key={order.id}
                  className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shrink-0">
                      <ProductImage
                        src={order?.imageUrl}
                        alt={order?.productName || 'Ordered product'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="font-display font-semibold text-sm text-[#0F172A] truncate">
                        {order?.productName || 'Product'}
                      </p>
                      <p className="text-xs text-slate-500 inline-flex items-center gap-1">
                        <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                        <span>{formatOrderDate(order)}</span>
                      </p>
                    </div>
                  </div>

                  <p className="font-mono font-bold text-sm text-[#1E3A8A] tabular-nums shrink-0">
                    {order?.price || '₦0'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Sign Out */}
        <button
          type="button"
          disabled={isBusy}
          onClick={handleSignOut}
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-60 text-sm font-semibold text-[#0F172A] transition-colors cursor-pointer shadow-2xs"
        >
          {loadingAction === 'signout' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LogOut className="w-4 h-4" />
          )}
          <span>
            {loadingAction === 'signout' ? 'Signing Out...' : 'Sign Out'}
          </span>
        </button>

        {renderInstallFallbackModal()}
      </div>
    );
  }

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-7 sm:p-8 space-y-6 shadow-xs">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center mx-auto">
            <User className="w-7 h-7" />
          </div>
          <h1 className="font-display font-bold text-2xl text-[#0F172A]">
            {authMode === 'signup' ? 'Create Account' : 'Sign In to ONE STOP SHOP'}
          </h1>
          <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
            {authMode === 'signup'
              ? 'Create your personal buyer account to save favorites and track WhatsApp orders.'
              : 'Welcome back! Sign in with your email and password to browse and order via WhatsApp.'}
          </p>
        </div>

        {/* Clean Mode Switch: Sign In / Create Account */}
        <div
          className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F8FAFC] border border-slate-200"
          role="tablist"
          aria-label="Authentication mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'signin'}
            onClick={() => {
              setAuthMode('signin');
              setAuthError(null);
              setResetSuccess(null);
            }}
            className={`min-h-[42px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              authMode === 'signin'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={authMode === 'signup'}
            onClick={() => {
              setAuthMode('signup');
              setAuthError(null);
              setResetSuccess(null);
            }}
            className={`min-h-[42px] px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
              authMode === 'signup'
                ? 'bg-[#2563EB] text-white shadow-xs'
                : 'text-slate-600 hover:text-[#0F172A]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {authMode === 'signup' && (
            <>
              <div>
                <label
                  htmlFor="account-auth-username"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="account-auth-username"
                    type="text"
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    disabled={isBusy}
                    autoComplete="username"
                    placeholder="e.g., AlexShopper"
                    minLength={2}
                    maxLength={80}
                    required
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="account-auth-country"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Country
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    id="account-auth-country"
                    value={country}
                    onChange={(e) => {
                      setCountry(e.target.value);
                      if (authError) setAuthError(null);
                    }}
                    disabled={isBusy}
                    required
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50 cursor-pointer"
                  >
                    {COUNTRY_OPTIONS.map((opt) => (
                      <option key={opt.name} value={opt.name}>
                        {opt.name} ({opt.currency})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          )}

          <div>
            <label
              htmlFor="account-auth-email"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="account-auth-email"
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (authError) setAuthError(null);
                  if (resetSuccess) setResetSuccess(null);
                }}
                disabled={isBusy}
                autoComplete="email"
                placeholder="you@example.com"
                required
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="account-auth-password"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="account-auth-password"
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (authError) setAuthError(null);
                  if (resetSuccess) setResetSuccess(null);
                }}
                disabled={isBusy}
                autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
                placeholder="At least 6 characters"
                minLength={6}
                required
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
              />
            </div>
            {authMode === 'signin' && (
              <div className="flex justify-end mt-1.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleForgotPassword}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:text-[#1E3A8A] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loadingAction === 'reset' && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  )}
                  <span>
                    {loadingAction === 'reset' ? 'Sending...' : 'Forgot Password?'}
                  </span>
                </button>
              </div>
            )}
          </div>

          {resetSuccess && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-xs text-[#1E3A8A] leading-relaxed"
            >
              {resetSuccess}
            </div>
          )}

          {authError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed"
            >
              {authError}
            </div>
          )}

          <button
            type="submit"
            disabled={isBusy}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold shadow-sm transition-colors cursor-pointer"
          >
            {isBusy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : authMode === 'signup' ? (
              <UserPlus className="w-4 h-4" />
            ) : (
              <ArrowRight className="w-4 h-4" />
            )}
            <span>
              {loadingAction === 'signin'
                ? 'Signing In...'
                : loadingAction === 'create'
                ? 'Creating Account...'
                : authMode === 'signup'
                ? 'Create Account'
                : 'Sign In'}
            </span>
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 flex flex-col items-center gap-2.5 text-center">
          {onOpenFavorites && (
            <button
              type="button"
              onClick={onOpenFavorites}
              className="inline-flex items-center justify-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold text-[#2563EB] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
            >
              <Heart className="w-3.5 h-3.5" />
              <span>Saved Favorites ({safeFavoritesCount})</span>
            </button>
          )}

          <a
            href={storeSupportWhatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 text-xs font-medium text-slate-600 hover:text-[#2563EB] transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
            <span>Need help? Chat with ONE STOP SHOP on WhatsApp</span>
          </a>
        </div>
      </div>

      {/* Conditional PWA Install App Card (Visible when not installed) */}
      {renderInstallCard()}
      {renderInstallFallbackModal()}
    </div>
  );
};
