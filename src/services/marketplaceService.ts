import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  collectionGroup,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { MARKETPLACE_ASSETS } from '../assets/marketplaceAssets';
import { ADMIN_LOGIN_PASSWORD } from '../config/admin';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_OPAY_ACCOUNT_NAME,
  DEFAULT_OPAY_ACCOUNT_NUMBER,
  DEFAULT_OPAY_BANK_NAME,
  DEFAULT_OPAY_PAYMENT_INSTRUCTIONS,
  SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
  type AdminNotification,
  type AuditLog,
  type Category,
  type CurrencyCode,
  type PlatformSettings,
  type Product,
  type ProductAvailability,
  type ProductCondition,
  type ProductSpecifications,
  type ProductStatus,
  type SellerNotification,
  type SellerPaymentClaim,
  type SellerProfile,
  type SellerStatus,
  type SplashScreenItem,
  type StoreBanner,
  type SubscriptionPaymentRecord,
  type UserBuyerProfile,
  type UserOrderRecord,
  type UserProfile,
  type UserRole,
} from '../types/marketplace';
import {
  createSafeId,
  normalizeWhatsAppNumber,
  slugify,
  validateAndNormalizeWhatsApp,
} from '../utils/formatters';
import {
  evaluateSellerSubscription,
  formatSubscriptionDate,
  timestampToMillis,
} from '../utils/subscription';
import {
  fetchServerCalculatedSubscription,
  getTrustedServerNowMs,
  syncTrustedServerTime,
} from './serverTimeService';

function trimTo(val: string | undefined, max: number): string {
  return (val || '').trim().slice(0, max);
}

function cleanSpecifications(
  specs?: ProductSpecifications
): ProductSpecifications | undefined {
  if (!specs) return undefined;
  const cleaned: ProductSpecifications = {};
  if (specs.usageAge?.trim()) cleaned.usageAge = trimTo(specs.usageAge, 120);
  if (specs.disclosedDefects?.trim())
    cleaned.disclosedDefects = trimTo(specs.disclosedDefects, 200);
  if (specs.includedAccessories?.trim())
    cleaned.includedAccessories = trimTo(specs.includedAccessories, 200);
  if (specs.warrantyInfo?.trim())
    cleaned.warrantyInfo = trimTo(specs.warrantyInfo, 120);
  if (specs.deliveryInfo?.trim())
    cleaned.deliveryInfo = trimTo(specs.deliveryInfo, 200);
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function reportSnapshotError(
  error: unknown,
  operationType: OperationType,
  path: string
): Error {
  try {
    handleFirestoreError(error, operationType, path);
    return new Error(String(error));
  } catch (wrapped) {
    return wrapped instanceof Error ? wrapped : new Error(String(wrapped));
  }
}

const ADMIN_OVERLAY_STORAGE_KEY = 'my_store_admin_overlay_v1';
const ADMIN_OVERLAY_EVENT = 'my-store-admin-overlay-updated';

interface AdminLocalOverlay {
  createdProducts: Record<string, Product>;
  productPatches: Record<string, Partial<Product>>;
  deletedProductIds: string[];
  categoriesOverride?: Category[];
  platformSettingsPatch?: Partial<PlatformSettings>;
  adminPassword?: string;
  adminPasswordUpdatedAt?: number;
  adminPasswordSynced?: boolean;
  storeWhatsappNumber?: string;
  storeWhatsappUpdatedAt?: number;
  storeWhatsappSynced?: boolean;
  splashScreens?: SplashScreenItem[];
  splashScreensUpdatedAt?: number;
  splashScreensSynced?: boolean;
}

const EMPTY_ADMIN_OVERLAY: AdminLocalOverlay = {
  createdProducts: {},
  productPatches: {},
  deletedProductIds: [],
};

let memoryAdminOverlay: AdminLocalOverlay = {
  createdProducts: {},
  productPatches: {},
  deletedProductIds: [],
};

const overlayListeners = new Set<() => void>();
let overlayStorageBridgeAttached = false;

function readAdminOverlay(): AdminLocalOverlay {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return memoryAdminOverlay;
    }
    const raw = window.localStorage.getItem(ADMIN_OVERLAY_STORAGE_KEY);
    if (!raw) return memoryAdminOverlay;
    const parsed = JSON.parse(raw) as Partial<AdminLocalOverlay>;
    return {
      createdProducts:
        parsed.createdProducts && typeof parsed.createdProducts === 'object'
          ? parsed.createdProducts
          : {},
      productPatches:
        parsed.productPatches && typeof parsed.productPatches === 'object'
          ? parsed.productPatches
          : {},
      deletedProductIds: Array.isArray(parsed.deletedProductIds)
        ? parsed.deletedProductIds.filter((id): id is string => typeof id === 'string')
        : [],
      categoriesOverride: Array.isArray(parsed.categoriesOverride)
        ? parsed.categoriesOverride
        : undefined,
      platformSettingsPatch:
        parsed.platformSettingsPatch && typeof parsed.platformSettingsPatch === 'object'
          ? parsed.platformSettingsPatch
          : undefined,
      adminPassword:
        typeof parsed.adminPassword === 'string' && parsed.adminPassword.length > 0
          ? parsed.adminPassword
          : undefined,
      adminPasswordUpdatedAt: Number.isFinite(Number(parsed.adminPasswordUpdatedAt))
        ? Number(parsed.adminPasswordUpdatedAt)
        : undefined,
      adminPasswordSynced:
        typeof parsed.adminPasswordSynced === 'boolean'
          ? parsed.adminPasswordSynced
          : undefined,
      storeWhatsappNumber:
        typeof parsed.storeWhatsappNumber === 'string' && parsed.storeWhatsappNumber.length > 0
          ? normalizeWhatsAppNumber(parsed.storeWhatsappNumber)
          : undefined,
      storeWhatsappUpdatedAt: Number.isFinite(Number(parsed.storeWhatsappUpdatedAt))
        ? Number(parsed.storeWhatsappUpdatedAt)
        : undefined,
      storeWhatsappSynced:
        typeof parsed.storeWhatsappSynced === 'boolean'
          ? parsed.storeWhatsappSynced
          : undefined,
      splashScreens: Array.isArray(parsed.splashScreens)
        ? parsed.splashScreens
        : undefined,
      splashScreensUpdatedAt: Number.isFinite(Number(parsed.splashScreensUpdatedAt))
        ? Number(parsed.splashScreensUpdatedAt)
        : undefined,
      splashScreensSynced:
        typeof parsed.splashScreensSynced === 'boolean'
          ? parsed.splashScreensSynced
          : undefined,
    };
  } catch {
    return memoryAdminOverlay;
  }
}

function writeAdminOverlay(next: AdminLocalOverlay): void {
  memoryAdminOverlay = next;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(ADMIN_OVERLAY_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage quota / iframe restrictions
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(ADMIN_OVERLAY_EVENT));
    } catch {
      // Ignore CustomEvent issues
    }
  }
  overlayListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

function updateAdminOverlay(
  updater: (current: AdminLocalOverlay) => AdminLocalOverlay
): AdminLocalOverlay {
  const current = readAdminOverlay();
  const next = updater({
    createdProducts: { ...current.createdProducts },
    productPatches: { ...current.productPatches },
    deletedProductIds: [...current.deletedProductIds],
    categoriesOverride: current.categoriesOverride
      ? [...current.categoriesOverride]
      : undefined,
    platformSettingsPatch: current.platformSettingsPatch
      ? { ...current.platformSettingsPatch }
      : undefined,
    adminPassword: current.adminPassword,
    adminPasswordUpdatedAt: current.adminPasswordUpdatedAt,
    adminPasswordSynced: current.adminPasswordSynced,
    storeWhatsappNumber: current.storeWhatsappNumber,
    storeWhatsappUpdatedAt: current.storeWhatsappUpdatedAt,
    storeWhatsappSynced: current.storeWhatsappSynced,
    splashScreens: current.splashScreens
      ? current.splashScreens.map((item) => ({ ...item }))
      : undefined,
    splashScreensUpdatedAt: current.splashScreensUpdatedAt,
    splashScreensSynced: current.splashScreensSynced,
  });
  writeAdminOverlay(next);
  return next;
}

export function getDeletedProductIds(): string[] {
  return readAdminOverlay().deletedProductIds;
}

export function subscribeAdminOverlay(listener: () => void): () => void {
  overlayListeners.add(listener);
  if (typeof window !== 'undefined' && !overlayStorageBridgeAttached) {
    overlayStorageBridgeAttached = true;
    window.addEventListener('storage', (e) => {
      if (e.key === ADMIN_OVERLAY_STORAGE_KEY) {
        overlayListeners.forEach((cb) => {
          try {
            cb();
          } catch {
            // Ignore listener error
          }
        });
      }
    });
  }
  const onLocalEvent = () => listener();
  if (typeof window !== 'undefined') {
    window.addEventListener(ADMIN_OVERLAY_EVENT, onLocalEvent);
  }
  return () => {
    overlayListeners.delete(listener);
    if (typeof window !== 'undefined') {
      window.removeEventListener(ADMIN_OVERLAY_EVENT, onLocalEvent);
    }
  };
}

function isFirestorePermissionOrAuthError(err: unknown): boolean {
  const code = String((err as { code?: string })?.code || '').toLowerCase();
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    code.includes('permission-denied') ||
    code.includes('unauthenticated') ||
    msg.includes('permission-denied') ||
    msg.includes('missing or insufficient permissions')
  );
}

function containsLegacySchoolCopy(value: unknown): boolean {
  if (typeof value !== 'string' || !value.trim()) return false;
  return /\b(fuo|ndu|bmu|fuotuoke|otuoke|bayelsa|semester|university|campuses|student id|campus pickup|campus gist|campus news)\b/i.test(
    value
  );
}

export function normalizeProduct(rawInput: unknown, docId = ''): Product {
  const raw = (rawInput && typeof rawInput === 'object' ? rawInput : {}) as Record<
    string,
    unknown
  >;
  const rawImageUrl =
    typeof raw.imageUrl === 'string' && raw.imageUrl.trim()
      ? raw.imageUrl.trim()
      : Array.isArray(raw.images)
      ? raw.images.find(
          (item): item is string => typeof item === 'string' && item.trim().length > 0
        )?.trim() || ''
      : '';
  const imageUrl = rawImageUrl;

  const rawStatus = String(raw.status || 'live');
  const status: ProductStatus =
    rawStatus === 'pending' ||
    rawStatus === 'approved' ||
    rawStatus === 'rejected' ||
    rawStatus === 'live'
      ? rawStatus
      : 'live';

  const rawAvailability = String(raw.availability || 'in_stock');
  const availability: ProductAvailability =
    rawAvailability === 'limited' || rawAvailability === 'out_of_stock'
      ? rawAvailability
      : 'in_stock';

  const rawCurrency = String(raw.currency || 'NGN');
  const currency: CurrencyCode =
    rawCurrency === 'USD' ||
    rawCurrency === 'GBP' ||
    rawCurrency === 'EUR' ||
    rawCurrency === 'CAD' ||
    rawCurrency === 'GHS'
      ? rawCurrency
      : 'NGN';

  const numericStock = Number(raw.stock);
  const stock = Number.isFinite(numericStock)
    ? Math.max(0, numericStock)
    : availability === 'out_of_stock'
    ? 0
    : 1;

  const numericPrice = Number(raw.price);
  const price = Number.isFinite(numericPrice) && numericPrice >= 0 ? numericPrice : 0;

  const rawOriginalPrice =
    raw.originalPrice !== undefined &&
    raw.originalPrice !== null &&
    raw.originalPrice !== ''
      ? Number(raw.originalPrice)
      : NaN;
  const originalPrice =
    Number.isFinite(rawOriginalPrice) && rawOriginalPrice > 0
      ? rawOriginalPrice
      : undefined;

  const numericPopularity = Number(raw.popularityScore);
  const popularityScore = Number.isFinite(numericPopularity) ? numericPopularity : 0;

  const sellerId = String(raw.sellerId || 'admin');
  const rawSellerName =
    typeof raw.sellerName === 'string' ? raw.sellerName.trim() : '';
  const sellerName =
    rawSellerName && !containsLegacySchoolCopy(rawSellerName)
      ? rawSellerName
      : sellerId === 'admin'
      ? 'ONE STOP SHOP Admin'
      : undefined;
  const rawStoreName =
    typeof raw.storeName === 'string' ? raw.storeName.trim() : '';
  const storeName =
    rawStoreName && !containsLegacySchoolCopy(rawStoreName)
      ? rawStoreName
      : sellerId === 'admin'
      ? 'ONE STOP SHOP'
      : sellerName || 'ONE STOP SHOP';

  const rawSpecs =
    raw.specifications && typeof raw.specifications === 'object' && !Array.isArray(raw.specifications)
      ? (raw.specifications as Record<string, unknown>)
      : undefined;
  const safeSpecifications: ProductSpecifications | undefined = rawSpecs
    ? {
        ...(typeof rawSpecs.usageAge === 'string' && rawSpecs.usageAge.trim()
          ? { usageAge: rawSpecs.usageAge.trim() }
          : {}),
        ...(typeof rawSpecs.disclosedDefects === 'string' && rawSpecs.disclosedDefects.trim()
          ? { disclosedDefects: rawSpecs.disclosedDefects.trim() }
          : {}),
        ...(typeof rawSpecs.includedAccessories === 'string' && rawSpecs.includedAccessories.trim()
          ? { includedAccessories: rawSpecs.includedAccessories.trim() }
          : {}),
        ...(typeof rawSpecs.warrantyInfo === 'string' && rawSpecs.warrantyInfo.trim()
          ? { warrantyInfo: rawSpecs.warrantyInfo.trim() }
          : {}),
        ...(typeof rawSpecs.deliveryInfo === 'string' && rawSpecs.deliveryInfo.trim()
          ? { deliveryInfo: rawSpecs.deliveryInfo.trim() }
          : {}),
      }
    : undefined;

  const rawCondition = typeof raw.condition === 'string' ? raw.condition.trim() : '';
  const validCondition: ProductCondition | undefined =
    rawCondition === 'Brand New' ||
    rawCondition === 'Fairly Used' ||
    rawCondition === 'Used' ||
    rawCondition === 'Refurbished'
      ? rawCondition
      : undefined;

  const safeName =
    typeof raw.name === 'string' && raw.name.trim()
      ? raw.name.trim()
      : typeof raw.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : 'Product';

  const rawRest = { ...(raw as Record<string, unknown>) };
  delete rawRest.images;

  return {
    ...(rawRest as unknown as Product),
    id: String(raw.id || docId || createSafeId('prod')),
    sellerId: String(raw.sellerId || 'admin'),
    sellerName,
    storeName,
    sellerWhatsapp: typeof raw.sellerWhatsapp === 'string' ? raw.sellerWhatsapp : '',
    name: safeName,
    description: typeof raw.description === 'string' ? raw.description : '',
    price,
    originalPrice,
    currency,
    categoryId: String(raw.categoryId || 'other'),
    categoryName: String(raw.categoryName || 'General'),
    condition: validCondition,
    specifications:
      safeSpecifications && Object.keys(safeSpecifications).length > 0
        ? safeSpecifications
        : undefined,
    universityId: undefined,
    universityCode: undefined,
    universityName: undefined,
    imageUrl,
    stock,
    availability,
    status,
    featured: Boolean(raw.featured),
    popularityScore,
  };
}

export function formatReadableServiceError(
  err: unknown,
  fallback = 'An unexpected error occurred. Please try again.'
): string {
  if (!(err instanceof Error)) {
    return fallback;
  }
  const raw = err.message || '';

  // Translate Firebase Auth error codes cleanly
  const authCode = (err as { code?: string }).code || '';
  if (
    authCode === 'auth/invalid-credential' ||
    authCode === 'auth/wrong-password' ||
    authCode === 'auth/user-not-found' ||
    raw.includes('auth/invalid-credential') ||
    raw.includes('auth/wrong-password') ||
    raw.includes('auth/user-not-found')
  ) {
    return 'Incorrect email or password. Please check your details and try again.';
  }
  if (authCode === 'auth/invalid-email' || raw.includes('auth/invalid-email')) {
    return 'Please enter a valid email address.';
  }
  if (
    authCode === 'auth/email-already-in-use' ||
    raw.includes('auth/email-already-in-use')
  ) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (authCode === 'auth/weak-password' || raw.includes('auth/weak-password')) {
    return 'Password is too weak. Please enter at least 6 characters.';
  }
  if (
    authCode === 'auth/too-many-requests' ||
    raw.includes('auth/too-many-requests')
  ) {
    return 'Too many failed attempts. Please wait a moment and try again.';
  }
  if (
    authCode === 'auth/operation-not-allowed' ||
    raw.includes('auth/operation-not-allowed')
  ) {
    return 'Email/Password sign-in is not enabled yet in Firebase Console Authentication settings.';
  }
  if (
    authCode === 'auth/network-request-failed' ||
    raw.includes('auth/network-request-failed')
  ) {
    return 'Network error while contacting authentication. Check your internet connection and try again.';
  }

  // Unwrap structured FirestoreErrorInfo JSON thrown by handleFirestoreError
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      const inner = parsed.error || '';
      if (
        inner.includes('Missing or insufficient permissions') ||
        inner.includes('permission-denied')
      ) {
        if (parsed.path?.startsWith('sellers/')) {
          return 'Permission denied while saving your seller record in Firestore.';
        }
        if (parsed.path?.startsWith('sellerPaymentClaims/')) {
          return 'Permission denied while submitting your payment confirmation.';
        }
        if (parsed.path?.startsWith('users/')) {
          return 'Permission denied while updating your account profile.';
        }
        return 'Permission denied by Firestore security rules.';
      }
      return inner || fallback;
    } catch {
      return fallback;
    }
  }

  if (
    raw.includes('Missing or insufficient permissions') ||
    raw.includes('permission-denied')
  ) {
    return 'Permission denied by Firestore security rules.';
  }

  return raw || fallback;
}

// ============================================================================
// Authentication & User Profiles
// ============================================================================

function normalizeUserProfile(raw: unknown, fallbackUid: string): UserProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const rawRole = String(data.role || 'buyer');
  const role: UserRole =
    rawRole === 'seller' || rawRole === 'admin' ? rawRole : 'buyer';
  return {
    ...(data as unknown as UserProfile),
    uid: typeof data.uid === 'string' && data.uid ? data.uid : fallbackUid,
    displayName:
      typeof data.displayName === 'string' && data.displayName.trim()
        ? data.displayName.trim()
        : 'ONE STOP SHOP Member',
    email: typeof data.email === 'string' ? data.email : '',
    photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
    role,
  };
}

export async function ensureUserProfileFromAuth(
  firebaseUser: FirebaseUser,
  _preferredRole: Exclude<UserRole, 'admin'> | 'admin' = 'buyer'
): Promise<UserProfile> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  let existingProfile: UserProfile | null = null;

  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingProfile = normalizeUserProfile(snap.data(), firebaseUser.uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${firebaseUser.uid}`);
  }

  if (existingProfile) {
    return existingProfile;
  }

  const assignedRole: UserRole = 'buyer';

  const newProfile: UserProfile = {
    uid: firebaseUser.uid,
    displayName: trimTo(firebaseUser.displayName || 'ONE STOP SHOP Member', 120),
    email: trimTo(firebaseUser.email || '', 254),
    photoURL: trimTo(firebaseUser.photoURL || '', 1000),
    role: assignedRole,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(userRef, newProfile);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `users/${firebaseUser.uid}`);
  }

  return newProfile;
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<FirebaseUser> {
  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      email.trim(),
      password
    );
    return credential.user;
  } catch (err) {
    throw new Error(
      formatReadableServiceError(
        err,
        'Unable to sign in. Please check your email and password.'
      )
    );
  }
}

export async function createAccountWithEmail(
  email: string,
  password: string,
  username: string = '',
  country: string = 'Nigeria',
  currency: CurrencyCode = 'NGN'
): Promise<FirebaseUser> {
  const cleanUsername = trimTo(username, 80);
  if (cleanUsername.length < 2) {
    throw new Error('Please enter a username (at least 2 characters).');
  }
  const cleanCountry = trimTo(country, 100) || 'Nigeria';
  const safeCurrency: CurrencyCode =
    currency === 'USD' ||
    currency === 'GBP' ||
    currency === 'EUR' ||
    currency === 'CAD' ||
    currency === 'GHS'
      ? currency
      : 'NGN';

  try {
    const credential = await createUserWithEmailAndPassword(
      auth,
      email.trim(),
      password
    );
    try {
      await updateProfile(credential.user, { displayName: cleanUsername });
    } catch {
      // Non-fatal if Auth displayName update fails; Firestore/local profile still stores username
    }
    try {
      await saveUserAccountProfile({
        uid: credential.user.uid,
        username: cleanUsername,
        email: credential.user.email || email.trim(),
        photoURL: credential.user.photoURL || '',
        country: cleanCountry,
        currency: safeCurrency,
        status: 'Active Buyer',
      });
    } catch {
      // Profile helper already stores safe local fallback
    }
    return credential.user;
  } catch (err) {
    throw new Error(
      formatReadableServiceError(
        err,
        'Unable to create account. Please try again.'
      )
    );
  }
}

export async function signOutEmailAccount(): Promise<void> {
  await signOut(auth);
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? normalizeUserProfile(snap.data(), uid) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateUserDisplayName(
  uid: string,
  displayName: string,
  photoURL?: string
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: trimTo(displayName, 120),
      ...(photoURL !== undefined ? { photoURL: trimTo(photoURL, 1000) } : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// Buyer Favorites
// ============================================================================

export function subscribeFavorites(
  uid: string,
  onData: (favoriteIds: string[]) => void
): Unsubscribe {
  const path = `users/${uid}/favorites`;
  return onSnapshot(
    collection(db, 'users', uid, 'favorites'),
    (snap) => {
      onData(snap.docs.map((d) => d.id));
    },
    (error) => {
      reportSnapshotError(error, OperationType.LIST, path);
      onData([]);
    }
  );
}

export async function toggleFavoriteProduct(
  uid: string,
  productId: string,
  isCurrentlyFavorite: boolean
): Promise<void> {
  const path = `users/${uid}/favorites/${productId}`;
  const favRef = doc(db, 'users', uid, 'favorites', productId);
  try {
    if (isCurrentlyFavorite) {
      await deleteDoc(favRef);
    } else {
      await setDoc(favRef, {
        productId,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isCurrentlyFavorite ? OperationType.DELETE : OperationType.CREATE,
      path
    );
  }
}

// ============================================================================
// Seller Store Profiles
// ============================================================================

export function subscribeSellerProfile(
  uid: string,
  onData: (seller: SellerProfile | null) => void
): Unsubscribe {
  const path = `sellers/${uid}`;
  return onSnapshot(
    doc(db, 'sellers', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as SellerProfile) : null);
    },
    (error) => {
      reportSnapshotError(error, OperationType.GET, path);
      onData(null);
    }
  );
}

export async function getPublicSellerProfile(sellerId: string): Promise<SellerProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'sellers', sellerId));
    if (snap.exists()) {
      return snap.data() as SellerProfile;
    }
    return null;
  } catch {
    return null;
  }
}

export function subscribePublicSellerProfile(
  sellerId: string,
  onData: (seller: SellerProfile | null) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'sellers', sellerId),
    (snap) => {
      if (snap.exists()) {
        onData(snap.data() as SellerProfile);
      } else {
        onData(null);
      }
    },
    () => {
      onData(null);
    }
  );
}

export function isSellerAccountApproved(
  seller: SellerProfile | null | undefined
): boolean {
  if (!seller) return false;
  return seller.status === 'approved';
}

export function isSellerApprovedAndVerified(
  seller: SellerProfile | null | undefined,
  trustedNowMs: number = getTrustedServerNowMs()
): boolean {
  return evaluateSellerSubscription(seller, trustedNowMs).isActive;
}

export interface SellerRegistrationInput {
  ownerFullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl?: string;
  profilePhotoUrl?: string;
  emailVerified?: boolean;
  universityId: string;
  universityCode: string;
  universityName: string;
  storeName: string;
  businessDescription?: string;
  whatsappNumber: string;
  location: string;
}

export async function saveSellerRegistrationApplication(
  uid: string,
  input: SellerRegistrationInput
): Promise<void> {
  const path = `sellers/${uid}`;
  const sellerRef = doc(db, 'sellers', uid);
  const normalizedWhatsapp = trimTo(normalizeWhatsAppNumber(input.whatsappNumber), 20);
  const normalizedPhone = trimTo(input.phoneNumber, 24);
  const cleanStoreName = trimTo(input.storeName, 100);

  try {
    // Ensure /users/{uid} exists because Firestore sellers.allow create checks exists(/users/$(uid))
    if (auth.currentUser && auth.currentUser.uid === uid) {
      await ensureUserProfileFromAuth(auth.currentUser, 'seller');
    }

    // Check public approved stores for duplicate store name belonging to another UID
    try {
      const approvedSnap = await getDocs(
        query(collection(db, 'sellers'), where('status', '==', 'approved'))
      );
      const targetName = cleanStoreName.toLowerCase();
      const conflict = approvedSnap.docs.find((d) => {
        const data = d.data() as SellerProfile;
        return (
          d.id !== uid &&
          (data.storeName || '').trim().toLowerCase() === targetName
        );
      });
      if (conflict) {
        throw new Error(
          `A store named "${cleanStoreName}" is already registered on ONE STOP SHOP. Please choose a unique store name.`
        );
      }
    } catch (dupErr) {
      if (
        dupErr instanceof Error &&
        dupErr.message.includes('already registered on ONE STOP SHOP')
      ) {
        throw dupErr;
      }
      // Non-fatal if offline or list query unavailable
    }

    const existingSnap = await getDoc(sellerRef);
    const resolvedPhotoUrl = trimTo(
      input.profilePhotoUrl ||
        (existingSnap.exists() ? String(existingSnap.data()?.logoUrl || '') : ''),
      1000
    );
    const resolvedStudentIdCardUrl = trimTo(
      input.studentIdCardUrl ||
        (existingSnap.exists()
          ? String(existingSnap.data()?.studentIdCardUrl || '')
          : ''),
      1000
    );

    const commonFields = {
      ownerFullName: trimTo(input.ownerFullName, 120),
      email: trimTo(input.email, 254),
      phoneNumber: normalizedPhone,
      universityId: trimTo(input.universityId, 64),
      universityCode: trimTo(input.universityCode, 20),
      universityName: trimTo(input.universityName, 140),
      storeName: cleanStoreName,
      businessDescription: trimTo(input.businessDescription || '', 800),
      whatsappNumber: normalizedWhatsapp,
      location: trimTo(input.location, 120),
      logoUrl: resolvedPhotoUrl,
      profilePhotoUrl: resolvedPhotoUrl,
      studentIdCardUrl: resolvedStudentIdCardUrl,
      emailVerified: Boolean(input.emailVerified),
      sellerApplicationStatus: 'awaiting_payment' as const,
      paymentStatus: 'unpaid' as const,
      subscriptionStatus: 'inactive' as const,
      renewalPaymentStatus: 'none' as const,
      registrationFeeAmount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      approvalNotificationDismissed: false,
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    };

    if (existingSnap.exists()) {
      const current = existingSnap.data() as SellerProfile;
      if (current.status === 'suspended') {
        throw new Error(
          'Your seller store is currently suspended and cannot resubmit registration.'
        );
      }
      if (
        current.status === 'approved' ||
        current.sellerApplicationStatus === 'pending_verification' ||
        current.paymentStatus === 'verified'
      ) {
        throw new Error(
          'Your seller application is already submitted or active and cannot be reset.'
        );
      }

      const updatePayload: Record<string, unknown> = { ...commonFields };
      if (current.status === 'rejected') {
        updatePayload.status = 'pending';
      }
      await updateDoc(sellerRef, updatePayload);
    } else {
      await setDoc(sellerRef, {
        uid,
        ...commonFields,
        status: 'pending' as SellerStatus,
        isSample: false,
        isDemoContact: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('cannot be reset') ||
        error.message.includes('already registered on ONE STOP SHOP') ||
        error.message.includes('currently suspended'))
    ) {
      throw error;
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch (wrapped) {
      throw new Error(
        formatReadableServiceError(
          wrapped,
          'Unable to save seller registration details. Please try again.'
        )
      );
    }
  }
}

export async function submitSellerPaymentClaim(
  uid: string,
  seller: SellerProfile,
  options?: { paymentReference?: string }
): Promise<string> {
  const claimRef = doc(db, 'sellerPaymentClaims', uid);
  const sellerRef = doc(db, 'sellers', uid);
  const preferredRef = trimTo(options?.paymentReference || '', 128);
  const paymentRecordId =
    preferredRef && /^[a-zA-Z0-9_\-]+$/.test(preferredRef)
      ? preferredRef
      : createSafeId('subpay');
  const ledgerRef = doc(db, 'subscriptionPayments', paymentRecordId);
  const path = `sellerPaymentClaims/${uid}`;

  try {
    const existingClaimSnap = await getDoc(claimRef);
    if (existingClaimSnap.exists()) {
      const existingClaim = existingClaimSnap.data() as SellerPaymentClaim;
      if (existingClaim.paymentStatus === 'pending') {
        throw new Error(
          'You have already submitted a payment confirmation that is pending verification.'
        );
      }
      if (existingClaim.paymentStatus === 'verified') {
        throw new Error('Your initial subscription payment has already been verified.');
      }
    }

    const cleanFullName = trimTo(seller.ownerFullName || seller.storeName, 120);
    const cleanEmail = trimTo(seller.email || auth.currentUser?.email || '', 254);
    const cleanPhone = trimTo(seller.phoneNumber || seller.whatsappNumber, 24);
    const cleanUniId = trimTo(seller.universityId || '', 64);
    const cleanUniCode = trimTo(seller.universityCode || '', 20);
    const cleanUniName = trimTo(seller.universityName || '', 140);
    const cleanStoreName = trimTo(seller.storeName, 100);
    const cleanWhatsapp = trimTo(normalizeWhatsAppNumber(seller.whatsappNumber), 20);
    const cleanProfilePhotoUrl = trimTo(
      seller.profilePhotoUrl || seller.logoUrl || '',
      1000
    );
    const cleanStudentIdCardUrl = trimTo(seller.studentIdCardUrl || '', 1000);
    const cleanDescription = trimTo(seller.businessDescription || '', 800);
    const paymentReference = preferredRef || paymentRecordId;
    const notifId = createSafeId('notif');
    const notifRef = doc(db, 'adminNotifications', notifId);

    const batch = writeBatch(db);
    const baseClaim: Record<string, unknown> = {
      sellerUid: uid,
      fullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      studentIdCardUrl: cleanStudentIdCardUrl,
      profilePhotoUrl: cleanProfilePhotoUrl,
      universityId: cleanUniId,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      storeName: cleanStoreName,
      businessDescription: cleanDescription,
      whatsappNumber: cleanWhatsapp,
      location: trimTo(seller.location, 120),
      amount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentType: 'initial',
      paymentRecordId,
      paymentReference,
      paymentStatus: 'pending',
      sellerApplicationStatus: 'pending_verification',
      rejectionReason: '',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (existingClaimSnap.exists()) {
      batch.update(claimRef, baseClaim);
    } else {
      batch.set(claimRef, {
        ...baseClaim,
        createdAt: serverTimestamp(),
      });
    }

    batch.set(ledgerRef, {
      id: paymentRecordId,
      sellerUid: uid,
      storeName: cleanStoreName,
      fullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      studentIdCardUrl: cleanStudentIdCardUrl,
      profilePhotoUrl: cleanProfilePhotoUrl,
      whatsappNumber: cleanWhatsapp,
      universityId: cleanUniId,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      paymentType: 'initial',
      paymentReference,
      amount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentStatus: 'pending',
      rejectionReason: '',
      submittedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(sellerRef, {
      status: 'pending',
      sellerApplicationStatus: 'pending_verification',
      paymentStatus: 'pending',
      paymentReference,
      subscriptionStatus: 'pending',
      renewalPaymentStatus: 'none',
      lastPaymentRecordId: paymentRecordId,
      registrationFeeAmount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      paymentClaimSubmittedAt: serverTimestamp(),
      rejectionReason: '',
      updatedAt: serverTimestamp(),
    });

    batch.set(notifRef, {
      id: notifId,
      type: 'seller_payment_claim',
      sellerUid: uid,
      sellerFullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      profilePhotoUrl: cleanProfilePhotoUrl,
      studentIdCardUrl: cleanStudentIdCardUrl,
      description: cleanDescription,
      storeName: cleanStoreName,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      whatsappNumber: cleanWhatsapp,
      amountClaimed: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentReference,
      paymentRecordId,
      paymentStatus: 'pending_verification',
      sellerApplicationStatus: 'pending_verification',
      isRead: false,
      submittedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return paymentRecordId;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already submitted') ||
        error.message.includes('already been verified'))
    ) {
      throw error;
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch (wrapped) {
      throw new Error(
        formatReadableServiceError(
          wrapped,
          'Could not submit payment confirmation. Please try again.'
        )
      );
    }
  }
}

export async function submitSellerRenewalClaim(
  uid: string,
  seller: SellerProfile
): Promise<void> {
  if (seller.status !== 'approved') {
    throw new Error(
      'Only approved seller stores can submit a monthly subscription renewal.'
    );
  }
  if (seller.renewalPaymentStatus === 'pending') {
    throw new Error(
      'Your monthly renewal payment confirmation is already pending administrator verification.'
    );
  }

  const claimRef = doc(db, 'sellerPaymentClaims', uid);
  const sellerRef = doc(db, 'sellers', uid);
  const paymentRecordId = createSafeId('subpay');
  const ledgerRef = doc(db, 'subscriptionPayments', paymentRecordId);
  const path = `sellerPaymentClaims/${uid}`;

  try {
    const existingClaimSnap = await getDoc(claimRef);
    if (existingClaimSnap.exists()) {
      const existingClaim = existingClaimSnap.data() as SellerPaymentClaim;
      if (existingClaim.paymentStatus === 'pending') {
        throw new Error(
          'A payment verification request is already pending for your store.'
        );
      }
    }

    const cleanFullName = trimTo(seller.ownerFullName || seller.storeName, 120);
    const cleanEmail = trimTo(seller.email || auth.currentUser?.email || '', 254);
    const cleanPhone = trimTo(seller.phoneNumber || seller.whatsappNumber, 24);
    const cleanUniId = trimTo(seller.universityId || '', 64);
    const cleanUniCode = trimTo(seller.universityCode || '', 20);
    const cleanUniName = trimTo(seller.universityName || '', 140);
    const cleanStoreName = trimTo(seller.storeName, 100);
    const cleanWhatsapp = trimTo(normalizeWhatsAppNumber(seller.whatsappNumber), 20);
    const cleanProfilePhotoUrl = trimTo(
      seller.profilePhotoUrl || seller.logoUrl || '',
      1000
    );
    const cleanStudentIdCardUrl = trimTo(seller.studentIdCardUrl || '', 1000);
    const cleanDescription = trimTo(seller.businessDescription || '', 800);
    const paymentReference = paymentRecordId;
    const notifId = createSafeId('notif');
    const notifRef = doc(db, 'adminNotifications', notifId);

    const batch = writeBatch(db);
    const claimPayload: Record<string, unknown> = {
      sellerUid: uid,
      fullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      studentIdCardUrl: cleanStudentIdCardUrl,
      profilePhotoUrl: cleanProfilePhotoUrl,
      universityId: cleanUniId,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      storeName: cleanStoreName,
      businessDescription: cleanDescription,
      whatsappNumber: cleanWhatsapp,
      location: trimTo(seller.location, 120),
      amount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentType: 'renewal',
      paymentRecordId,
      paymentReference,
      paymentStatus: 'pending',
      sellerApplicationStatus: 'pending_verification',
      rejectionReason: '',
      submittedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (seller.subscriptionExpiryDate) {
      claimPayload.previousExpiryDate = seller.subscriptionExpiryDate;
    }

    if (existingClaimSnap.exists()) {
      batch.update(claimRef, claimPayload);
    } else {
      batch.set(claimRef, {
        ...claimPayload,
        createdAt: serverTimestamp(),
      });
    }

    const ledgerPayload: Record<string, unknown> = {
      id: paymentRecordId,
      sellerUid: uid,
      storeName: cleanStoreName,
      fullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      studentIdCardUrl: cleanStudentIdCardUrl,
      profilePhotoUrl: cleanProfilePhotoUrl,
      whatsappNumber: cleanWhatsapp,
      universityId: cleanUniId,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      paymentType: 'renewal',
      paymentReference,
      amount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentStatus: 'pending',
      rejectionReason: '',
      submittedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (seller.subscriptionExpiryDate) {
      ledgerPayload.previousExpiryDate = seller.subscriptionExpiryDate;
    }
    batch.set(ledgerRef, ledgerPayload);

    batch.update(sellerRef, {
      renewalPaymentStatus: 'pending',
      renewalClaimSubmittedAt: serverTimestamp(),
      renewalRejectionReason: '',
      paymentReference,
      lastPaymentRecordId: paymentRecordId,
      updatedAt: serverTimestamp(),
    });

    batch.set(notifRef, {
      id: notifId,
      type: 'seller_renewal_claim',
      sellerUid: uid,
      sellerFullName: cleanFullName,
      email: cleanEmail,
      phoneNumber: cleanPhone,
      studentId: '',
      profilePhotoUrl: cleanProfilePhotoUrl,
      studentIdCardUrl: cleanStudentIdCardUrl,
      description: cleanDescription,
      storeName: cleanStoreName,
      universityCode: cleanUniCode,
      universityName: cleanUniName,
      whatsappNumber: cleanWhatsapp,
      amountClaimed: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      currency: 'NGN',
      paymentReference,
      paymentRecordId,
      paymentStatus: 'pending_verification',
      sellerApplicationStatus: 'pending_verification',
      isRead: false,
      submittedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already pending') ||
        error.message.includes('Only approved seller'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncExpiredSellerStatus(uid: string): Promise<void> {
  const path = `sellers/${uid}`;
  try {
    await updateDoc(doc(db, 'sellers', uid), {
      subscriptionStatus: 'expired',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal: Firestore security rules & server-time evaluation also enforce expiration strictly
  }
  void path;
}

export function subscribeSellerPaymentClaim(
  uid: string,
  onData: (claim: SellerPaymentClaim | null) => void
): Unsubscribe {
  const path = `sellerPaymentClaims/${uid}`;
  return onSnapshot(
    doc(db, 'sellerPaymentClaims', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as SellerPaymentClaim) : null);
    },
    (error) => {
      reportSnapshotError(error, OperationType.GET, path);
      onData(null);
    }
  );
}

export function subscribeSellerSubscriptionPayments(
  uid: string,
  onData: (records: SubscriptionPaymentRecord[]) => void
): Unsubscribe {
  const path = 'subscriptionPayments';
  const q = query(collection(db, 'subscriptionPayments'), where('sellerUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SubscriptionPaymentRecord);
      list.sort((a, b) => {
        const aTime = (a.submittedAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.submittedAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
  void path;
}

export async function dismissSellerApprovalNotification(uid: string): Promise<void> {
  const path = `sellers/${uid}`;
  try {
    await updateDoc(doc(db, 'sellers', uid), {
      approvalNotificationDismissed: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOrUpdateSellerProfile(
  uid: string,
  input: {
    storeName: string;
    businessDescription: string;
    whatsappNumber: string;
    location: string;
    logoUrl?: string;
    ownerFullName?: string;
    universityId?: string;
    universityCode?: string;
    universityName?: string;
    phoneNumber?: string;
  },
  isExisting: boolean
): Promise<number> {
  const path = `sellers/${uid}`;
  const normalizedPhone = trimTo(normalizeWhatsAppNumber(input.whatsappNumber), 20);
  const cleanStoreName = trimTo(input.storeName, 100);
  try {
    if (isExisting) {
      const sellerSnap = await getDoc(doc(db, 'sellers', uid));
      if (sellerSnap.exists()) {
        const currentSeller = sellerSnap.data() as SellerProfile;
        if (currentSeller.status === 'suspended') {
          throw new Error('Your store is suspended. Contact administration before making changes.');
        }
        if (currentSeller.status === 'approved') {
          const trustedNowMs = await syncTrustedServerTime();
          const sub = evaluateSellerSubscription(currentSeller, trustedNowMs);
          if (!sub.isActive) {
            throw new Error(
              'Your monthly subscription has expired. Renew your ₦2,000 subscription before updating store or contact settings.'
            );
          }
        }
      }

      const updates: Record<string, unknown> = {
        storeName: cleanStoreName,
        businessDescription: trimTo(input.businessDescription, 800),
        whatsappNumber: normalizedPhone,
        location: trimTo(input.location, 120),
        logoUrl: trimTo(input.logoUrl || '', 1000),
        updatedAt: serverTimestamp(),
      };
      if (input.ownerFullName !== undefined) {
        updates.ownerFullName = trimTo(input.ownerFullName, 120);
      }
      if (input.universityId !== undefined) {
        updates.universityId = trimTo(input.universityId, 64);
      }
      if (input.universityCode !== undefined) {
        updates.universityCode = trimTo(input.universityCode, 20);
      }
      if (input.universityName !== undefined) {
        updates.universityName = trimTo(input.universityName, 140);
      }
      if (input.phoneNumber !== undefined) {
        updates.phoneNumber = trimTo(input.phoneNumber, 24);
      }
      await updateDoc(doc(db, 'sellers', uid), updates);

      // Automatically propagate updated WhatsApp number & storeName to all of this seller's products
      const sellerProductsSnap = await getDocs(
        query(collection(db, 'products'), where('sellerId', '==', uid))
      );

      if (!sellerProductsSnap.empty) {
        const docs = sellerProductsSnap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = writeBatch(db);
          docs.slice(i, i + 400).forEach((prodDoc) => {
            batch.update(prodDoc.ref, {
              storeName: cleanStoreName,
              sellerWhatsapp: normalizedPhone,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
      }
      return sellerProductsSnap.size;
    } else {
      await setDoc(doc(db, 'sellers', uid), {
        uid,
        storeName: cleanStoreName,
        businessDescription: trimTo(input.businessDescription, 800),
        whatsappNumber: normalizedPhone,
        location: trimTo(input.location, 120),
        logoUrl: trimTo(input.logoUrl || '', 1000),
        status: 'pending',
        sellerApplicationStatus: 'awaiting_payment',
        paymentStatus: 'unpaid',
        subscriptionStatus: 'inactive',
        renewalPaymentStatus: 'none',
        registrationFeeAmount: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
        rejectionReason: '',
        isSample: false,
        isDemoContact: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return 0;
    }
  } catch (error) {
    handleFirestoreError(
      error,
      isExisting ? OperationType.UPDATE : OperationType.CREATE,
      path
    );
  }
}

// ============================================================================
// Products (Public Marketplace + Seller Management)
// ============================================================================

function applyOverlayToProducts(
  baseProducts: Product[],
  options?: { onlyLive?: boolean }
): Product[] {
  const overlay = readAdminOverlay();
  const deletedSet = new Set(overlay.deletedProductIds);
  const byId = new Map<string, Product>();

  for (const rawProduct of baseProducts) {
    if (!rawProduct?.id || deletedSet.has(rawProduct.id)) continue;
    const patch = overlay.productPatches[rawProduct.id];
    const merged = normalizeProduct(
      patch ? { ...rawProduct, ...patch, id: rawProduct.id } : rawProduct,
      rawProduct.id
    );
    if (options?.onlyLive && merged.status !== 'approved' && merged.status !== 'live') {
      continue;
    }
    byId.set(merged.id, merged);
  }

  for (const created of Object.values(overlay.createdProducts)) {
    if (!created?.id || deletedSet.has(created.id)) continue;
    const patch = overlay.productPatches[created.id];
    const merged = normalizeProduct(
      patch ? { ...created, ...patch, id: created.id } : created,
      created.id
    );
    if (options?.onlyLive && merged.status !== 'approved' && merged.status !== 'live') {
      continue;
    }
    byId.set(merged.id, merged);
  }

  const list = Array.from(byId.values());
  list.sort((a, b) => {
    const aTime = timestampToMillis(a.createdAt) ?? timestampToMillis(a.updatedAt) ?? 0;
    const bTime = timestampToMillis(b.createdAt) ?? timestampToMillis(b.updatedAt) ?? 0;
    return bTime - aTime;
  });
  return list;
}

export function subscribeApprovedProducts(
  onData: (products: Product[], hasPersistedDocs: boolean) => void
): Unsubscribe {
  let fallbackUnsub: Unsubscribe | null = null;
  let active = true;
  let latestRemoteDocs: Product[] = [];

  const emitCombined = () => {
    if (!active) return;
    try {
      const combined = applyOverlayToProducts(latestRemoteDocs, { onlyLive: true });
      onData(combined, latestRemoteDocs.length > 0 || combined.length > 0);
    } catch {
      onData([], false);
    }
  };

  const unsubOverlay = subscribeAdminOverlay(emitCombined);

  const primaryQuery = query(
    collection(db, 'products'),
    where('status', 'in', ['approved', 'live'])
  );
  const primaryUnsub = onSnapshot(
    primaryQuery,
    (snap) => {
      latestRemoteDocs = (snap?.docs || []).map((d) => normalizeProduct(d.data(), d.id));
      emitCombined();
    },
    () => {
      if (!active || fallbackUnsub) return;
      const fallbackQuery = query(
        collection(db, 'products'),
        where('status', '==', 'approved')
      );
      fallbackUnsub = onSnapshot(
        fallbackQuery,
        (snap) => {
          latestRemoteDocs = (snap?.docs || []).map((d) => normalizeProduct(d.data(), d.id));
          emitCombined();
        },
        () => {
          latestRemoteDocs = [];
          emitCombined();
        }
      );
    }
  );

  return () => {
    active = false;
    unsubOverlay();
    primaryUnsub();
    fallbackUnsub?.();
  };
}

export function subscribeSellerProducts(
  sellerId: string,
  onData: (products: Product[]) => void
): Unsubscribe {
  const q = query(collection(db, 'products'), where('sellerId', '==', sellerId));
  return onSnapshot(
    q,
    (snap) => {
      const list = (snap?.docs || []).map((d) => normalizeProduct(d.data(), d.id));
      list.sort((a, b) => {
        const aTime = (a.updatedAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.updatedAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export interface ProductSubmissionInput {
  name: string;
  description: string;
  price: number;
  currency: CurrencyCode;
  categoryId: string;
  categoryName: string;
  universityId?: string;
  universityCode?: string;
  universityName?: string;
  condition?: ProductCondition;
  specifications?: ProductSpecifications;
  imageUrl: string;
  stock: number;
  availability: ProductAvailability;
  storeName: string;
  sellerWhatsapp: string;
}

export async function createSellerProduct(
  sellerId: string,
  input: ProductSubmissionInput
): Promise<string> {
  const [sellerSnap, trustedNowMs] = await Promise.all([
    getDoc(doc(db, 'sellers', sellerId)),
    syncTrustedServerTime(),
  ]);
  const seller = sellerSnap.exists() ? (sellerSnap.data() as SellerProfile) : null;
  if (!isSellerApprovedAndVerified(seller, trustedNowMs)) {
    throw new Error(
      'An active monthly seller subscription (₦2,000/month) verified by an administrator is required before publishing products.'
    );
  }

  const productId = createSafeId('prod');
  const path = `products/${productId}`;
  const cleanImageUrl = trimTo(input.imageUrl, 1500);
  const cleanedSpecs = cleanSpecifications(input.specifications);

  const payload: Record<string, unknown> = {
    id: productId,
    sellerId,
    storeName: trimTo(input.storeName, 100),
    sellerWhatsapp: trimTo(normalizeWhatsAppNumber(input.sellerWhatsapp), 20),
    name: trimTo(input.name, 140),
    description: trimTo(input.description, 4000),
    price: Number(input.price),
    currency: input.currency,
    categoryId: trimTo(input.categoryId, 128),
    categoryName: trimTo(input.categoryName, 80),
    imageUrl: cleanImageUrl,
    stock: Math.max(0, Math.floor(Number(input.stock))),
    availability: input.availability,
    // Approved sellers publish unlimited products live without per-product admin review
    status: 'approved' as ProductStatus,
    rejectionReason: '',
    featured: false,
    popularityScore: 0,
    isSample: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (input.universityId?.trim()) {
    payload.universityId = trimTo(input.universityId, 64);
  }
  if (input.universityCode?.trim()) {
    payload.universityCode = trimTo(input.universityCode, 20);
  }
  if (input.universityName?.trim()) {
    payload.universityName = trimTo(input.universityName, 140);
  }
  if (input.condition) {
    payload.condition = input.condition;
  }
  if (cleanedSpecs) {
    payload.specifications = cleanedSpecs;
  }

  try {
    await setDoc(doc(db, 'products', productId), payload);
    return productId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSellerProduct(
  productId: string,
  input: ProductSubmissionInput,
  currentProductStatus: ProductStatus = 'approved'
): Promise<void> {
  const sellerUid = auth.currentUser?.uid;
  if (sellerUid) {
    const [sellerSnap, trustedNowMs] = await Promise.all([
      getDoc(doc(db, 'sellers', sellerUid)),
      syncTrustedServerTime(),
    ]);
    const seller = sellerSnap.exists() ? (sellerSnap.data() as SellerProfile) : null;
    if (!isSellerApprovedAndVerified(seller, trustedNowMs)) {
      throw new Error(
        'Your monthly seller subscription must be active before editing products. Renew your subscription in the Seller Dashboard.'
      );
    }
  }

  const path = `products/${productId}`;
  const cleanImageUrl = trimTo(input.imageUrl, 1500);
  const cleanedSpecs = cleanSpecifications(input.specifications);

  const nextStatus: ProductStatus =
    currentProductStatus === 'rejected' ? 'pending' : 'approved';

  const updates: Record<string, unknown> = {
    name: trimTo(input.name, 140),
    description: trimTo(input.description, 4000),
    price: Number(input.price),
    currency: input.currency,
    categoryId: trimTo(input.categoryId, 128),
    categoryName: trimTo(input.categoryName, 80),
    imageUrl: cleanImageUrl,
    stock: Math.max(0, Math.floor(Number(input.stock))),
    availability: input.availability,
    storeName: trimTo(input.storeName, 100),
    sellerWhatsapp: trimTo(normalizeWhatsAppNumber(input.sellerWhatsapp), 20),
    status: nextStatus,
    rejectionReason: '',
    updatedAt: serverTimestamp(),
  };

  if (input.universityId?.trim()) {
    updates.universityId = trimTo(input.universityId, 64);
  }
  if (input.universityCode?.trim()) {
    updates.universityCode = trimTo(input.universityCode, 20);
  }
  if (input.universityName?.trim()) {
    updates.universityName = trimTo(input.universityName, 140);
  }
  if (input.condition) {
    updates.condition = input.condition;
  }
  if (cleanedSpecs) {
    updates.specifications = cleanedSpecs;
  }

  try {
    await updateDoc(doc(db, 'products', productId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMarketplaceProduct(productId: string): Promise<void> {
  const sellerUid = auth.currentUser?.uid;
  if (sellerUid) {
    const [sellerSnap, trustedNowMs] = await Promise.all([
      getDoc(doc(db, 'sellers', sellerUid)),
      syncTrustedServerTime(),
    ]);
    const seller = sellerSnap.exists() ? (sellerSnap.data() as SellerProfile) : null;
    if (!isSellerApprovedAndVerified(seller, trustedNowMs)) {
      throw new Error(
        'Your monthly seller subscription has expired. Renew your subscription before deleting products.'
      );
    }
  }

  const path = `products/${productId}`;
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ============================================================================
// Categories & Homepage Platform Settings
// ============================================================================

function sanitizeCategoryList(list: Category[]): Category[] {
  return (Array.isArray(list) ? list : [])
    .filter((c): c is Category => Boolean(c && typeof c === 'object' && c.id && c.name))
    .map((c, idx) => ({
      id: String(c.id),
      name: String(c.name),
      slug: String(c.slug || slugify(String(c.name)) || c.id),
      iconName: String(c.iconName || 'Package'),
      imageUrl: typeof c.imageUrl === 'string' ? c.imageUrl : '',
      description: typeof c.description === 'string' ? c.description : '',
      sortOrder: Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : idx + 1,
      isActive: c.isActive !== false,
    }))
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function subscribeCategories(
  onData: (categories: Category[]) => void
): Unsubscribe {
  let active = true;
  let hasReceivedRemoteDocs = false;

  const q = collection(db, 'categories');
  const unsubSnap = onSnapshot(
    q,
    (snap) => {
      if (!active) return;
      if (!snap.empty) {
        hasReceivedRemoteDocs = true;
        const remoteList = sanitizeCategoryList(
          snap.docs.map((d) => ({
            ...(d.data() as Category),
            id: d.id,
          }))
        );
        onData(remoteList);
      } else if (hasReceivedRemoteDocs) {
        // All categories were explicitly deleted in Firestore
        onData([]);
      } else {
        onData(sanitizeCategoryList(DEFAULT_CATEGORIES));
      }
    },
    () => {
      if (!active) return;
      onData(hasReceivedRemoteDocs ? [] : sanitizeCategoryList(DEFAULT_CATEGORIES));
    }
  );

  return () => {
    active = false;
    unsubSnap();
  };
}

export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
  id: 'homepage',
  heroTitle: 'Welcome to ONE STOP SHOP',
  heroSubtitle:
    'Quality products, transparent pricing, and direct WhatsApp & phone support.',
  heroCtaLabel: 'Shop Now',
  heroImageUrl: MARKETPLACE_ASSETS.heroBanner,
  promoBannerText: '',
  promoBannerActive: false,
  banners: [],
  sellerRegistrationFee: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
  bankName: DEFAULT_OPAY_BANK_NAME,
  accountName: DEFAULT_OPAY_ACCOUNT_NAME,
  accountNumber: DEFAULT_OPAY_ACCOUNT_NUMBER,
  paymentInstructions: DEFAULT_OPAY_PAYMENT_INSTRUCTIONS,
  companyWhatsappNumber: '',
};

function sanitizeStoreBanners(raw: unknown): StoreBanner[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || createSafeId('banner')),
      title: String(item.title || 'Featured Store Banner'),
      subtitle: typeof item.subtitle === 'string' ? item.subtitle : '',
      ctaLabel:
        typeof item.ctaLabel === 'string' && item.ctaLabel.trim()
          ? item.ctaLabel.trim()
          : 'Shop Now',
      imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : '',
      isActive: item.isActive !== false,
      createdAt: Number.isFinite(Number(item.createdAt))
        ? Number(item.createdAt)
        : Date.now(),
    }))
    .filter((b) => !containsLegacySchoolCopy(b.title));
}

function normalizePlatformSettings(
  remoteRaw: Partial<PlatformSettings> | null | undefined
): PlatformSettings {
  const overlay = readAdminOverlay();
  const merged = {
    ...DEFAULT_PLATFORM_SETTINGS,
    ...(remoteRaw || {}),
    ...(overlay.platformSettingsPatch || {}),
  };

  const heroTitleRaw = typeof merged.heroTitle === 'string' ? merged.heroTitle.trim() : '';
  const heroSubtitleRaw =
    typeof merged.heroSubtitle === 'string' ? merged.heroSubtitle.trim() : '';
  const promoRaw =
    typeof merged.promoBannerText === 'string' ? merged.promoBannerText.trim() : '';

  const safePromoText = containsLegacySchoolCopy(promoRaw) ? '' : promoRaw;

  return {
    ...DEFAULT_PLATFORM_SETTINGS,
    ...merged,
    id: 'homepage',
    heroTitle:
      !heroTitleRaw || containsLegacySchoolCopy(heroTitleRaw)
        ? DEFAULT_PLATFORM_SETTINGS.heroTitle
        : heroTitleRaw,
    heroSubtitle:
      !heroSubtitleRaw || containsLegacySchoolCopy(heroSubtitleRaw)
        ? DEFAULT_PLATFORM_SETTINGS.heroSubtitle
        : heroSubtitleRaw,
    heroCtaLabel:
      typeof merged.heroCtaLabel === 'string' && merged.heroCtaLabel.trim()
        ? merged.heroCtaLabel.trim()
        : DEFAULT_PLATFORM_SETTINGS.heroCtaLabel,
    heroImageUrl:
      typeof merged.heroImageUrl === 'string' && merged.heroImageUrl.trim()
        ? merged.heroImageUrl.trim()
        : DEFAULT_PLATFORM_SETTINGS.heroImageUrl,
    promoBannerText: safePromoText,
    promoBannerActive: Boolean(merged.promoBannerActive && safePromoText),
    banners: sanitizeStoreBanners(merged.banners),
    bankName: (merged.bankName || '').trim() || DEFAULT_OPAY_BANK_NAME,
    accountName: (merged.accountName || '').trim() || DEFAULT_OPAY_ACCOUNT_NAME,
    accountNumber: (merged.accountNumber || '').trim() || DEFAULT_OPAY_ACCOUNT_NUMBER,
    paymentInstructions:
      (merged.paymentInstructions || '').trim() || DEFAULT_OPAY_PAYMENT_INSTRUCTIONS,
    sellerRegistrationFee:
      Number(merged.sellerRegistrationFee) || SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
  };
}

export function subscribePlatformSettings(
  onData: (settings: PlatformSettings) => void
): Unsubscribe {
  let active = true;
  let remoteRaw: Partial<PlatformSettings> | null = null;

  const emit = () => {
    if (!active) return;
    onData(normalizePlatformSettings(remoteRaw));
  };

  const unsubOverlay = subscribeAdminOverlay(emit);
  const unsubSnap = onSnapshot(
    doc(db, 'platformSettings', 'homepage'),
    (snap) => {
      remoteRaw = snap.exists() ? (snap.data() as PlatformSettings) : null;
      emit();
    },
    () => {
      remoteRaw = null;
      emit();
    }
  );

  return () => {
    active = false;
    unsubOverlay();
    unsubSnap();
  };
}

// ============================================================================
// Private Administration System
// ============================================================================

export async function writeAuditLog(
  action: string,
  targetType: AuditLog['targetType'],
  targetId: string,
  details: string
): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) return;

  const logId = createSafeId('log');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      id: logId,
      adminId: currentUser.uid,
      adminEmail: trimTo(currentUser.email || 'admin@onestopshop.local', 254),
      action: trimTo(action, 100),
      targetType,
      targetId: trimTo(targetId, 128),
      details: trimTo(details, 1000),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal when operating via password-unlocked admin session
  }
}

export function subscribeAllProductsAdmin(
  onData: (products: Product[]) => void
): Unsubscribe {
  let fallbackUnsub: Unsubscribe | null = null;
  let active = true;
  let remoteProducts: Product[] = [];

  const emit = () => {
    if (!active) return;
    try {
      onData(applyOverlayToProducts(remoteProducts));
    } catch {
      onData([]);
    }
  };

  const unsubOverlay = subscribeAdminOverlay(emit);

  let primaryUnsub: Unsubscribe = () => {};
  try {
    primaryUnsub = onSnapshot(
      collection(db, 'products'),
      (snap) => {
        try {
          remoteProducts = (snap?.docs || []).map((d) => normalizeProduct(d.data(), d.id));
        } catch {
          remoteProducts = [];
        }
        emit();
      },
      () => {
        if (active && !fallbackUnsub) {
          fallbackUnsub = subscribeApprovedProducts((approved) => {
            remoteProducts = approved;
            emit();
          });
        } else {
          remoteProducts = [];
          emit();
        }
      }
    );
  } catch {
    remoteProducts = [];
    emit();
  }

  return () => {
    active = false;
    unsubOverlay();
    primaryUnsub();
    fallbackUnsub?.();
  };
}

export function subscribeAllSellersAdmin(
  onData: (sellers: SellerProfile[]) => void
): Unsubscribe {
  let fallbackUnsub: Unsubscribe | null = null;
  const primaryUnsub = onSnapshot(
    collection(db, 'sellers'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SellerProfile);
      list.sort((a, b) => {
        const aTime = (a.createdAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.createdAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      if (!fallbackUnsub) {
        fallbackUnsub = onSnapshot(
          query(collection(db, 'sellers'), where('status', '==', 'approved')),
          (snap) => {
            onData(snap.docs.map((d) => d.data() as SellerProfile));
          },
          () => {
            onData([]);
          }
        );
      }
    }
  );
  return () => {
    primaryUnsub();
    fallbackUnsub?.();
  };
}

export function subscribeAllUsersAdmin(
  onData: (users: UserProfile[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'users'),
    (snap) => {
      const list: UserProfile[] = snap.docs.map((docSnap) => {
        const raw = (docSnap.data() || {}) as Record<string, unknown>;
        const base: UserProfile = normalizeUserProfile(raw, docSnap.id) ?? {
          uid: docSnap.id,
          displayName: 'ONE STOP SHOP Member',
          email: '',
          photoURL: '',
          role: 'buyer',
        };
        return {
          ...base,
          country:
            typeof raw.country === 'string' && raw.country.trim()
              ? raw.country.trim()
              : undefined,
          currency:
            raw.currency === 'NGN' ||
            raw.currency === 'USD' ||
            raw.currency === 'GBP' ||
            raw.currency === 'EUR' ||
            raw.currency === 'CAD' ||
            raw.currency === 'GHS'
              ? (raw.currency as CurrencyCode)
              : undefined,
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        };
      });
      list.sort((a, b) => {
        const aTime =
          timestampToMillis(a.updatedAt) ?? timestampToMillis(a.createdAt) ?? 0;
        const bTime =
          timestampToMillis(b.updatedAt) ?? timestampToMillis(b.createdAt) ?? 0;
        return bTime - aTime;
      });
      onData(list);
    },
    (error) => {
      const message = formatReadableServiceError(
        error,
        'Unable to load Customer Directory from Firestore.'
      );
      onError?.(new Error(message));
      onData([]);
    }
  );
}

export async function fetchCustomerOrdersAdmin(
  uid: string
): Promise<UserOrderRecord[]> {
  const cleanUid = trimTo(uid, 128);
  if (!cleanUid) return [];

  const path = `users/${cleanUid}/orders`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', cleanUid, 'orders'), orderBy('createdAtMs', 'desc'))
    );
    return snap.docs.map((docSnap) => {
      const data = (docSnap.data() || {}) as Record<string, unknown>;
      const createdMs =
        typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
          ? data.createdAtMs
          : timestampToMillis(data.createdAt) ?? Date.now();
      return {
        id: typeof data.id === 'string' && data.id ? data.id : docSnap.id,
        productId: typeof data.productId === 'string' ? data.productId : '',
        productName:
          typeof data.productName === 'string' && data.productName
            ? data.productName
            : 'Product',
        price: typeof data.price === 'string' && data.price ? data.price : '₦0',
        numericPrice:
          typeof data.numericPrice === 'number' ? data.numericPrice : undefined,
        currency:
          data.currency === 'NGN' ||
          data.currency === 'USD' ||
          data.currency === 'GBP' ||
          data.currency === 'EUR' ||
          data.currency === 'CAD' ||
          data.currency === 'GHS'
            ? data.currency
            : 'NGN',
        imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
        whatsappNumber:
          typeof data.whatsappNumber === 'string' ? data.whatsappNumber : '',
        createdAt: data.createdAt,
        createdAtMs: createdMs,
      };
    });
  } catch (error) {
    throw new Error(
      formatReadableServiceError(
        error,
        `Unable to load orders for ${path}.`
      )
    );
  }
}

export async function fetchAllCustomerOrderCountsAdmin(): Promise<
  Record<string, { orderCount: number; lastOrderMs: number }>
> {
  try {
    const snap = await getDocs(collectionGroup(db, 'orders'));
    const stats: Record<string, { orderCount: number; lastOrderMs: number }> = {};
    snap.docs.forEach((docSnap) => {
      const customerUid = docSnap.ref.parent.parent?.id;
      if (!customerUid) return;
      const data = (docSnap.data() || {}) as Record<string, unknown>;
      const createdMs =
        typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
          ? data.createdAtMs
          : timestampToMillis(data.createdAt) ?? 0;
      const prev = stats[customerUid] || { orderCount: 0, lastOrderMs: 0 };
      stats[customerUid] = {
        orderCount: prev.orderCount + 1,
        lastOrderMs: Math.max(prev.lastOrderMs, createdMs),
      };
    });
    return stats;
  } catch {
    return {};
  }
}

export async function adminUpdateCustomerRole(
  uid: string,
  role: UserRole
): Promise<void> {
  const cleanUid = trimTo(uid, 128);
  if (!cleanUid) {
    throw new Error('Customer UID is required.');
  }
  const path = `users/${cleanUid}`;
  try {
    await updateDoc(doc(db, 'users', cleanUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteCustomerProfile(uid: string): Promise<void> {
  const cleanUid = trimTo(uid, 128);
  if (!cleanUid) {
    throw new Error('Customer UID is required.');
  }
  const path = `users/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'users', cleanUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeAuditLogsAdmin(
  onData: (logs: AuditLog[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'auditLogs'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AuditLog);
      list.sort((a, b) => {
        const aTime = (a.createdAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.createdAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeAllSellerPaymentClaimsAdmin(
  onData: (claims: SellerPaymentClaim[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'sellerPaymentClaims'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SellerPaymentClaim);
      list.sort((a, b) => {
        const aTime = (a.submittedAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.submittedAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeAllSubscriptionPaymentsAdmin(
  onData: (payments: SubscriptionPaymentRecord[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'subscriptionPayments'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SubscriptionPaymentRecord);
      list.sort((a, b) => {
        const aTime = (a.submittedAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.submittedAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export function subscribeAdminNotificationsAdmin(
  onData: (notifications: AdminNotification[]) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'adminNotifications'),
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as AdminNotification),
        id: d.id,
      }));
      list.sort((a, b) => {
        const aTime = (a.submittedAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.submittedAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function markAdminNotificationRead(
  notificationId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'adminNotifications', notificationId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal UI read marker
  }
}

export function subscribeSellerNotifications(
  sellerUid: string,
  onData: (notifications: SellerNotification[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'sellerNotifications'),
    where('sellerUid', '==', sellerUid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({
        ...(d.data() as SellerNotification),
        id: d.id,
      }));
      list.sort((a, b) => {
        const aTime = (a.createdAt as { seconds?: number })?.seconds || 0;
        const bTime = (b.createdAt as { seconds?: number })?.seconds || 0;
        return bTime - aTime;
      });
      onData(list);
    },
    () => {
      onData([]);
    }
  );
}

export async function markSellerNotificationRead(
  notificationId: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'sellerNotifications', notificationId), {
      isRead: true,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-fatal UI dismiss marker
  }
}

async function resolvePendingAdminNotifications(
  sellerUid: string,
  adminUid: string,
  paymentStatus: 'verified' | 'rejected',
  sellerApplicationStatus: 'approved' | 'rejected',
  rejectionReason = ''
): Promise<void> {
  try {
    const q = query(
      collection(db, 'adminNotifications'),
      where('sellerUid', '==', sellerUid),
      where('paymentStatus', '==', 'pending_verification')
    );
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((docSnap) => {
      batch.update(docSnap.ref, {
        paymentStatus,
        sellerApplicationStatus,
        isRead: true,
        reviewedByAdminUid: adminUid,
        reviewedAt: serverTimestamp(),
        rejectionReason: trimTo(rejectionReason, 500),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  } catch {
    // Non-fatal notification resolution
  }
}

export async function adminApproveSellerRegistration(
  sellerUid: string,
  storeName: string
): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'password_admin';
  const adminEmail = trimTo(auth.currentUser?.email || 'admin@mystore.local', 254);

  const claimRef = doc(db, 'sellerPaymentClaims', sellerUid);
  const sellerRef = doc(db, 'sellers', sellerUid);
  const userRef = doc(db, 'users', sellerUid);
  const logId = createSafeId('log');
  const logRef = doc(db, 'auditLogs', logId);
  const sellerNotifId = createSafeId('snotif');
  const sellerNotifRef = doc(db, 'sellerNotifications', sellerNotifId);
  const path = `sellerPaymentClaims/${sellerUid}`;

  try {
    const calc = await fetchServerCalculatedSubscription({ isRenewal: false });
    const startTs = Timestamp.fromMillis(calc.startMs);
    const expiryTs = Timestamp.fromMillis(calc.expiryMs);
    let resolvedRef = '';

    await runTransaction(db, async (tx) => {
      const [claimSnap, sellerSnap, userSnap] = await Promise.all([
        tx.get(claimRef),
        tx.get(sellerRef),
        tx.get(userRef),
      ]);

      const claimData = claimSnap.exists()
        ? (claimSnap.data() as SellerPaymentClaim)
        : null;
      const sellerData = sellerSnap.exists()
        ? (sellerSnap.data() as SellerProfile)
        : null;

      if (claimData && claimData.paymentStatus === 'verified') {
        throw new Error(
          'This seller subscription payment has already been verified and approved.'
        );
      }

      if (
        sellerData &&
        evaluateSellerSubscription(sellerData, calc.serverNowMs).isActive
      ) {
        throw new Error('This seller already has an active monthly subscription.');
      }

      const paymentRecordId =
        claimData?.paymentRecordId || sellerData?.lastPaymentRecordId || '';
      resolvedRef =
        claimData?.paymentReference || sellerData?.paymentReference || paymentRecordId;
      const ledgerRef = paymentRecordId
        ? doc(db, 'subscriptionPayments', paymentRecordId)
        : null;
      const ledgerSnap = ledgerRef ? await tx.get(ledgerRef) : null;

      if (claimSnap.exists()) {
        tx.update(claimRef, {
          paymentStatus: 'verified',
          sellerApplicationStatus: 'approved',
          approvedStartDate: startTs,
          approvedExpiryDate: expiryTs,
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (ledgerRef && ledgerSnap?.exists()) {
        tx.update(ledgerRef, {
          paymentStatus: 'verified',
          approvedStartDate: startTs,
          approvedExpiryDate: expiryTs,
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (sellerSnap.exists()) {
        tx.update(sellerRef, {
          status: 'approved',
          sellerApplicationStatus: 'approved',
          paymentStatus: 'verified',
          subscriptionStatus: 'active',
          subscriptionStartDate: serverTimestamp(),
          subscriptionExpiryDate: expiryTs,
          renewalPaymentStatus: 'none',
          renewalRejectionReason: '',
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          approvalNotificationDismissed: false,
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
      }

      if (userSnap.exists()) {
        const userData = userSnap.data() as UserProfile;
        if (userData.role !== 'admin' && userData.role !== 'seller') {
          tx.update(userRef, {
            role: 'seller',
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.set(sellerNotifRef, {
        id: sellerNotifId,
        sellerUid,
        type: 'payment_verified',
        title: 'Seller Subscription Activated',
        message: `Your ₦${SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN.toLocaleString('en-NG')} payment for "${storeName}" has been verified. Your store is active until ${formatSubscriptionDate(calc.expiryMs)}.`,
        paymentReference: trimTo(resolvedRef, 128),
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logId,
        adminId: adminUid,
        adminEmail,
        action: 'seller_subscription_activated',
        targetType: 'payment',
        targetId: sellerUid,
        details: `Verified ₦${SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN.toLocaleString('en-NG')} monthly subscription payment for "${storeName}". Active from ${formatSubscriptionDate(calc.startMs)} until ${formatSubscriptionDate(calc.expiryMs)}.`,
        createdAt: serverTimestamp(),
      });
    });

    await resolvePendingAdminNotifications(
      sellerUid,
      adminUid,
      'verified',
      'approved'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already been verified') ||
        error.message.includes('already has an active'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminApproveSellerRenewal(
  sellerUid: string,
  storeName: string
): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'password_admin';
  const adminEmail = trimTo(auth.currentUser?.email || 'admin@mystore.local', 254);

  const claimRef = doc(db, 'sellerPaymentClaims', sellerUid);
  const sellerRef = doc(db, 'sellers', sellerUid);
  const userRef = doc(db, 'users', sellerUid);
  const logId = createSafeId('log');
  const logRef = doc(db, 'auditLogs', logId);
  const sellerNotifId = createSafeId('snotif');
  const sellerNotifRef = doc(db, 'sellerNotifications', sellerNotifId);
  const path = `sellerPaymentClaims/${sellerUid}`;

  try {
    const initialSellerSnap = await getDoc(sellerRef);
    const initialSeller = initialSellerSnap.exists()
      ? (initialSellerSnap.data() as SellerProfile)
      : null;

    const currentExpiryMs = timestampToMillis(initialSeller?.subscriptionExpiryDate);
    const currentStartMs = timestampToMillis(initialSeller?.subscriptionStartDate);
    const calc = await fetchServerCalculatedSubscription({
      isRenewal: true,
      currentExpiryMs,
      currentStartMs,
    });

    await runTransaction(db, async (tx) => {
      const [claimSnap, sellerSnap, userSnap] = await Promise.all([
        tx.get(claimRef),
        tx.get(sellerRef),
        tx.get(userRef),
      ]);

      if (!sellerSnap.exists()) {
        throw new Error('Seller account not found.');
      }

      const sellerData = sellerSnap.data() as SellerProfile;
      const claimData = claimSnap.exists()
        ? (claimSnap.data() as SellerPaymentClaim)
        : null;

      if (!claimData || claimData.paymentStatus !== 'pending') {
        throw new Error(
          'This renewal payment has already been processed and cannot be approved twice.'
        );
      }

      if (sellerData.renewalPaymentStatus !== 'pending') {
        throw new Error(
          'No pending renewal confirmation found for this seller.'
        );
      }

      const paymentRecordId =
        claimData.paymentRecordId || sellerData.lastPaymentRecordId || '';
      const resolvedRef =
        claimData.paymentReference || sellerData.paymentReference || paymentRecordId;
      const ledgerRef = paymentRecordId
        ? doc(db, 'subscriptionPayments', paymentRecordId)
        : null;
      const ledgerSnap = ledgerRef ? await tx.get(ledgerRef) : null;

      if (
        ledgerSnap?.exists() &&
        (ledgerSnap.data() as SubscriptionPaymentRecord).paymentStatus !== 'pending'
      ) {
        throw new Error(
          'Duplicate extension blocked: this payment record has already been verified.'
        );
      }

      const txExpiryMs = timestampToMillis(sellerData.subscriptionExpiryDate);
      const isEarly = txExpiryMs !== null && txExpiryMs > calc.serverNowMs;
      const startTs = isEarly && sellerData.subscriptionStartDate
        ? sellerData.subscriptionStartDate
        : Timestamp.fromMillis(calc.startMs);
      const expiryTs = Timestamp.fromMillis(calc.expiryMs);

      tx.update(claimRef, {
        paymentStatus: 'verified',
        sellerApplicationStatus: 'approved',
        approvedStartDate: Timestamp.fromMillis(calc.startMs),
        approvedExpiryDate: expiryTs,
        verifiedByAdminUid: adminUid,
        verifiedAt: serverTimestamp(),
        rejectionReason: '',
        updatedAt: serverTimestamp(),
      });

      if (ledgerRef && ledgerSnap?.exists()) {
        tx.update(ledgerRef, {
          paymentStatus: 'verified',
          approvedStartDate: Timestamp.fromMillis(calc.startMs),
          approvedExpiryDate: expiryTs,
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
      }

      const sellerUpdate: Record<string, unknown> = {
        status: 'approved',
        sellerApplicationStatus: 'approved',
        paymentStatus: 'verified',
        subscriptionStatus: 'active',
        subscriptionExpiryDate: expiryTs,
        lastRenewalDate: serverTimestamp(),
        renewalPaymentStatus: 'verified',
        renewalRejectionReason: '',
        verifiedByAdminUid: adminUid,
        verifiedAt: serverTimestamp(),
        rejectionReason: '',
        updatedAt: serverTimestamp(),
      };
      if (!isEarly || !sellerData.subscriptionStartDate) {
        sellerUpdate.subscriptionStartDate = serverTimestamp();
      } else {
        sellerUpdate.subscriptionStartDate = startTs;
      }

      tx.update(sellerRef, sellerUpdate);

      if (userSnap.exists()) {
        const userData = userSnap.data() as UserProfile;
        if (userData.role !== 'admin' && userData.role !== 'seller') {
          tx.update(userRef, {
            role: 'seller',
            updatedAt: serverTimestamp(),
          });
        }
      }

      tx.set(sellerNotifRef, {
        id: sellerNotifId,
        sellerUid,
        type: 'renewal_verified',
        title: 'Monthly Subscription Renewed',
        message: `Your ₦${SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN.toLocaleString('en-NG')} renewal for "${storeName}" is verified. Active until ${formatSubscriptionDate(calc.expiryMs)}.`,
        paymentReference: trimTo(resolvedRef, 128),
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logId,
        adminId: adminUid,
        adminEmail,
        action: 'seller_renewal_payment_approved',
        targetType: 'payment',
        targetId: sellerUid,
        details: `Verified ₦${SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN.toLocaleString('en-NG')} ${
          isEarly ? 'early renewal' : 'renewal'
        } for "${storeName}". Extended from ${formatSubscriptionDate(
          calc.baseFromMs
        )} to ${formatSubscriptionDate(calc.expiryMs)}.`,
        createdAt: serverTimestamp(),
      });
    });

    await resolvePendingAdminNotifications(
      sellerUid,
      adminUid,
      'verified',
      'approved'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already been processed') ||
        error.message.includes('No pending renewal') ||
        error.message.includes('Duplicate extension blocked') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRejectSellerRenewal(
  sellerUid: string,
  storeName: string,
  rejectionReason: string
): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'password_admin';
  const adminEmail = trimTo(auth.currentUser?.email || 'admin@mystore.local', 254);

  const reason = trimTo(
    rejectionReason ||
      'Monthly renewal transfer could not be confirmed in the company bank account.',
    500
  );
  const claimRef = doc(db, 'sellerPaymentClaims', sellerUid);
  const sellerRef = doc(db, 'sellers', sellerUid);
  const logId = createSafeId('log');
  const logRef = doc(db, 'auditLogs', logId);
  const sellerNotifId = createSafeId('snotif');
  const sellerNotifRef = doc(db, 'sellerNotifications', sellerNotifId);
  const path = `sellerPaymentClaims/${sellerUid}`;

  try {
    await runTransaction(db, async (tx) => {
      const [claimSnap, sellerSnap] = await Promise.all([
        tx.get(claimRef),
        tx.get(sellerRef),
      ]);

      const claimData = claimSnap.exists()
        ? (claimSnap.data() as SellerPaymentClaim)
        : null;

      if (!claimData || claimData.paymentStatus !== 'pending') {
        throw new Error(
          'Only pending renewal claims can be rejected.'
        );
      }

      const paymentRecordId =
        claimData.paymentRecordId ||
        (sellerSnap.exists()
          ? (sellerSnap.data() as SellerProfile).lastPaymentRecordId
          : '') ||
        '';
      const resolvedRef =
        claimData.paymentReference ||
        (sellerSnap.exists()
          ? (sellerSnap.data() as SellerProfile).paymentReference
          : '') ||
        paymentRecordId;
      const ledgerRef = paymentRecordId
        ? doc(db, 'subscriptionPayments', paymentRecordId)
        : null;
      const ledgerSnap = ledgerRef ? await tx.get(ledgerRef) : null;

      tx.update(claimRef, {
        paymentStatus: 'rejected',
        sellerApplicationStatus: 'rejected',
        verifiedByAdminUid: adminUid,
        verifiedAt: serverTimestamp(),
        rejectionReason: reason,
        updatedAt: serverTimestamp(),
      });

      if (ledgerRef && ledgerSnap?.exists()) {
        tx.update(ledgerRef, {
          paymentStatus: 'rejected',
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          rejectionReason: reason,
          updatedAt: serverTimestamp(),
        });
      }

      if (sellerSnap.exists()) {
        tx.update(sellerRef, {
          renewalPaymentStatus: 'rejected',
          renewalRejectionReason: reason,
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(sellerNotifRef, {
        id: sellerNotifId,
        sellerUid,
        type: 'renewal_rejected',
        title: 'Renewal Payment Not Confirmed',
        message: `Your monthly renewal claim for "${storeName}" was rejected: ${reason}`,
        paymentReference: trimTo(resolvedRef, 128),
        isRead: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(logRef, {
        id: logId,
        adminId: adminUid,
        adminEmail,
        action: 'seller_renewal_payment_rejected',
        targetType: 'payment',
        targetId: sellerUid,
        details: `Rejected monthly renewal payment claim for "${storeName}" (${reason}).`,
        createdAt: serverTimestamp(),
      });
    });

    await resolvePendingAdminNotifications(
      sellerUid,
      adminUid,
      'rejected',
      'rejected',
      reason
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('Only pending renewal')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminRejectSellerRegistration(
  sellerUid: string,
  storeName: string,
  rejectionReason: string
): Promise<void> {
  const adminUid = auth.currentUser?.uid || 'password_admin';
  const adminEmail = trimTo(auth.currentUser?.email || 'admin@mystore.local', 254);

  const reason = trimTo(
    rejectionReason || 'Payment transfer could not be confirmed in the company bank account.',
    500
  );
  const claimRef = doc(db, 'sellerPaymentClaims', sellerUid);
  const sellerRef = doc(db, 'sellers', sellerUid);
  const logId = createSafeId('log');
  const logRef = doc(db, 'auditLogs', logId);
  const sellerNotifId = createSafeId('snotif');
  const sellerNotifRef = doc(db, 'sellerNotifications', sellerNotifId);
  const path = `sellerPaymentClaims/${sellerUid}`;

  try {
    const claimSnap = await getDoc(claimRef);
    const claimData = claimSnap.exists()
      ? (claimSnap.data() as SellerPaymentClaim)
      : null;

    if (claimData && claimData.paymentStatus === 'verified') {
      throw new Error(
        'Verified payment claims cannot be rejected retroactively. Use Suspend Store instead if policy action is needed.'
      );
    }

    if (claimData?.paymentType === 'renewal') {
      await adminRejectSellerRenewal(sellerUid, storeName, reason);
      return;
    }

    const sellerSnap = await getDoc(sellerRef);
    const paymentRecordId =
      claimData?.paymentRecordId ||
      (sellerSnap.exists()
        ? (sellerSnap.data() as SellerProfile).lastPaymentRecordId
        : '') ||
      '';
    const resolvedRef =
      claimData?.paymentReference ||
      (sellerSnap.exists()
        ? (sellerSnap.data() as SellerProfile).paymentReference
        : '') ||
      paymentRecordId;

    const batch = writeBatch(db);
    if (claimSnap.exists()) {
      batch.update(claimRef, {
        paymentStatus: 'rejected',
        sellerApplicationStatus: 'rejected',
        verifiedByAdminUid: adminUid,
        verifiedAt: serverTimestamp(),
        rejectionReason: reason,
        updatedAt: serverTimestamp(),
      });
    }

    if (paymentRecordId) {
      const ledgerRef = doc(db, 'subscriptionPayments', paymentRecordId);
      const ledgerSnap = await getDoc(ledgerRef);
      if (ledgerSnap.exists()) {
        batch.update(ledgerRef, {
          paymentStatus: 'rejected',
          verifiedByAdminUid: adminUid,
          verifiedAt: serverTimestamp(),
          rejectionReason: reason,
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.update(sellerRef, {
      status: 'rejected',
      sellerApplicationStatus: 'rejected',
      paymentStatus: 'rejected',
      subscriptionStatus: 'inactive',
      verifiedByAdminUid: adminUid,
      verifiedAt: serverTimestamp(),
      rejectionReason: reason,
      updatedAt: serverTimestamp(),
    });

    batch.set(sellerNotifRef, {
      id: sellerNotifId,
      sellerUid,
      type: 'payment_rejected',
      title: 'Seller Application / Payment Rejected',
      message: `Your seller payment claim for "${storeName}" was rejected: ${reason}`,
      paymentReference: trimTo(resolvedRef, 128),
      isRead: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(logRef, {
      id: logId,
      adminId: adminUid,
      adminEmail,
      action: 'seller_registration_payment_rejected',
      targetType: 'payment',
      targetId: sellerUid,
      details: `Rejected seller application/payment claim for "${storeName}" (${reason}).`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    await resolvePendingAdminNotifications(
      sellerUid,
      adminUid,
      'rejected',
      'rejected',
      reason
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('Verified payment claims')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminSyncOverdueSellers(
  sellers: SellerProfile[],
  trustedNowMs: number
): Promise<number> {
  const overdue = sellers.filter(
    (s) => evaluateSellerSubscription(s, trustedNowMs).overdueInFirestore
  );
  if (overdue.length === 0) return 0;

  const batch = writeBatch(db);
  for (const seller of overdue.slice(0, 200)) {
    batch.update(doc(db, 'sellers', seller.uid), {
      subscriptionStatus: 'expired',
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await writeAuditLog(
    'subscription_expiration_sync',
    'system',
    'subscriptions',
    `Marked ${overdue.length} overdue seller ${
      overdue.length === 1 ? 'subscription' : 'subscriptions'
    } as expired based on server time.`
  );
  return overdue.length;
}

export async function adminModerateSeller(
  sellerId: string,
  storeName: string,
  status: SellerStatus,
  rejectionReason = ''
): Promise<void> {
  const path = `sellers/${sellerId}`;
  try {
    if (status === 'approved') {
      const [claimSnap, sellerSnap] = await Promise.all([
        getDoc(doc(db, 'sellerPaymentClaims', sellerId)),
        getDoc(doc(db, 'sellers', sellerId)),
      ]);
      const sellerData = sellerSnap.exists()
        ? (sellerSnap.data() as SellerProfile)
        : null;
      const claimData = claimSnap.exists()
        ? (claimSnap.data() as SellerPaymentClaim)
        : null;

      // Reactivating a previously suspended seller whose subscription hasn't expired
      if (sellerData?.status === 'suspended' && sellerData.subscriptionExpiryDate) {
        const trustedNowMs = await syncTrustedServerTime();
        const expiryMs = timestampToMillis(sellerData.subscriptionExpiryDate);
        const restoredSubStatus =
          expiryMs !== null && trustedNowMs < expiryMs ? 'active' : 'expired';
        await updateDoc(doc(db, 'sellers', sellerId), {
          status: 'approved',
          subscriptionStatus: restoredSubStatus,
          rejectionReason: '',
          updatedAt: serverTimestamp(),
        });
        await writeAuditLog(
          'seller_reactivated',
          'seller',
          sellerId,
          `Reactivated seller "${storeName}" with subscription status "${restoredSubStatus}".`
        );
        return;
      }

      if (claimData?.paymentType === 'renewal' && claimData.paymentStatus === 'pending') {
        await adminApproveSellerRenewal(sellerId, storeName);
        return;
      }

      await adminApproveSellerRegistration(sellerId, storeName);
      return;
    }

    const updates: Record<string, unknown> = {
      status,
      rejectionReason: trimTo(rejectionReason, 500),
      updatedAt: serverTimestamp(),
    };
    if (status === 'suspended') {
      updates.subscriptionStatus = 'suspended';
    } else if (status === 'rejected') {
      updates.sellerApplicationStatus = 'rejected';
      updates.paymentStatus = 'rejected';
      updates.subscriptionStatus = 'inactive';
    }

    await updateDoc(doc(db, 'sellers', sellerId), updates);
    await writeAuditLog(
      `seller_${status}`,
      'seller',
      sellerId,
      `Set seller "${storeName}" status to ${status}${rejectionReason ? ` (${rejectionReason})` : ''}.`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateSellerWhatsApp(
  sellerId: string,
  storeName: string,
  newWhatsappNumber: string
): Promise<void> {
  const path = `sellers/${sellerId}`;
  const normalized = trimTo(normalizeWhatsAppNumber(newWhatsappNumber), 20);
  try {
    await updateDoc(doc(db, 'sellers', sellerId), {
      whatsappNumber: normalized,
      isDemoContact: false,
      updatedAt: serverTimestamp(),
    });

    // Propagate updated verified WhatsApp number to all products belonging to this seller
    const q = query(collection(db, 'products'), where('sellerId', '==', sellerId));
    const snap = await getDocs(q);
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => {
        batch.update(docSnap.ref, {
          sellerWhatsapp: normalized,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    await writeAuditLog(
      'seller_whatsapp_verified',
      'seller',
      sellerId,
      `Replaced WhatsApp contact for "${storeName}" with +${normalized} across ${snap.size} products.`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminModerateProduct(
  productId: string,
  productName: string,
  updates: Partial<{
    status: ProductStatus;
    rejectionReason: string;
    featured: boolean;
    popularityScore: number;
    name: string;
    description: string;
    price: number;
    originalPrice: number | null;
    condition: ProductCondition;
    imageUrl: string;
    stock: number;
    availability: ProductAvailability;
    categoryId: string;
    categoryName: string;
  }>,
  auditAction: string,
  auditDetails: string,
  baseProduct?: Product
): Promise<void> {
  const cleanUpdates: Record<string, unknown> = {};
  const overlayPatch: Partial<Product> = {};
  if (updates.status !== undefined) {
    cleanUpdates.status = updates.status;
    overlayPatch.status = updates.status;
  }
  if (updates.rejectionReason !== undefined) {
    const val = trimTo(updates.rejectionReason, 500);
    cleanUpdates.rejectionReason = val;
    overlayPatch.rejectionReason = val;
  }
  if (updates.featured !== undefined) {
    cleanUpdates.featured = updates.featured;
    overlayPatch.featured = updates.featured;
  }
  if (updates.popularityScore !== undefined) {
    const val = Number(updates.popularityScore);
    cleanUpdates.popularityScore = val;
    overlayPatch.popularityScore = val;
  }
  if (updates.name !== undefined) {
    const val = trimTo(updates.name, 140);
    cleanUpdates.name = val;
    overlayPatch.name = val;
  }
  if (updates.description !== undefined) {
    const val = trimTo(updates.description, 4000);
    cleanUpdates.description = val;
    overlayPatch.description = val;
  }
  if (updates.price !== undefined) {
    const val = Number(updates.price);
    cleanUpdates.price = val;
    overlayPatch.price = val;
  }
  if (updates.originalPrice === null) {
    cleanUpdates.originalPrice = deleteField();
    overlayPatch.originalPrice = undefined;
  } else if (
    updates.originalPrice !== undefined &&
    Number.isFinite(Number(updates.originalPrice)) &&
    Number(updates.originalPrice) > 0
  ) {
    const val = Number(updates.originalPrice);
    cleanUpdates.originalPrice = val;
    overlayPatch.originalPrice = val;
  }
  if (updates.condition !== undefined) {
    cleanUpdates.condition = updates.condition;
    overlayPatch.condition = updates.condition;
  }
  if (updates.imageUrl !== undefined) {
    const val = String(updates.imageUrl || '').trim().slice(0, 500000);
    cleanUpdates.imageUrl = val;
    overlayPatch.imageUrl = val;
  }
  if (updates.stock !== undefined) {
    const val = Math.max(0, Math.floor(Number(updates.stock)));
    cleanUpdates.stock = val;
    overlayPatch.stock = val;
  }
  if (updates.availability !== undefined) {
    cleanUpdates.availability = updates.availability;
    overlayPatch.availability = updates.availability;
  }
  if (updates.categoryId !== undefined) {
    const val = trimTo(updates.categoryId, 128);
    cleanUpdates.categoryId = val;
    overlayPatch.categoryId = val;
  }
  if (updates.categoryName !== undefined) {
    const val = trimTo(updates.categoryName, 80);
    cleanUpdates.categoryName = val;
    overlayPatch.categoryName = val;
  }

  const fallbackSource = baseProduct;
  const nowSec = Math.floor(Date.now() / 1000);

  updateAdminOverlay((current) => {
    current.productPatches[productId] = {
      ...(current.productPatches[productId] || {}),
      ...overlayPatch,
      updatedAt: { seconds: nowSec },
    };
    const existingEntry = current.createdProducts[productId] || fallbackSource;
    if (existingEntry) {
      current.createdProducts[productId] = normalizeProduct(
        { ...existingEntry, ...current.productPatches[productId] },
        productId
      );
    }
    return current;
  });

  const productRef = doc(db, 'products', productId);
  try {
    const existingSnap = await getDoc(productRef);
    if (existingSnap.exists()) {
      await updateDoc(productRef, {
        ...cleanUpdates,
        updatedAt: serverTimestamp(),
      });
    } else if (fallbackSource) {
      const merged = normalizeProduct(
        { ...fallbackSource, ...overlayPatch },
        productId
      );
      const fallbackNumber = getActiveStoreWhatsAppFallback();
      const normalizedWhatsapp = trimTo(
        normalizeWhatsAppNumber(merged.sellerWhatsapp || fallbackNumber) || fallbackNumber,
        20
      );
      const safeDescription =
        merged.description && merged.description.trim().length >= 10
          ? trimTo(merged.description, 4000)
          : trimTo(
              `${merged.description || merged.name} — Available on ONE STOP SHOP.`,
              4000
            );
      const safeImageUrl = String(merged.imageUrl || '').trim().slice(0, 500000);

      const docPayload: Record<string, unknown> = {
        id: productId,
        sellerId: trimTo(merged.sellerId || 'admin', 128) || 'admin',
        sellerName: trimTo(merged.sellerName || 'ONE STOP SHOP Admin', 120),
        storeName: trimTo(merged.storeName || 'ONE STOP SHOP', 100) || 'ONE STOP SHOP',
        sellerWhatsapp: normalizedWhatsapp,
        name: trimTo(merged.name || productName, 140),
        description: safeDescription,
        price: Number(merged.price) > 0 ? Number(merged.price) : 1000,
        currency: merged.currency || 'NGN',
        categoryId: trimTo(merged.categoryId || 'other', 128) || 'other',
        categoryName: trimTo(merged.categoryName || 'General', 80) || 'General',
        condition: merged.condition || 'Brand New',
        imageUrl: safeImageUrl || MARKETPLACE_ASSETS.heroBanner,
        stock: Math.max(0, Math.floor(Number(merged.stock ?? 1))),
        availability: merged.availability || 'in_stock',
        status: merged.status || 'live',
        rejectionReason: '',
        featured: Boolean(merged.featured),
        popularityScore: Number(merged.popularityScore || 0),
        isSample: Boolean(merged.isSample),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (
        typeof merged.originalPrice === 'number' &&
        Number.isFinite(merged.originalPrice) &&
        merged.originalPrice > 0
      ) {
        docPayload.originalPrice = merged.originalPrice;
      }

      await setDoc(productRef, docPayload);
    }
    updateAdminOverlay((current) => {
      delete current.productPatches[productId];
      delete current.createdProducts[productId];
      return current;
    });
    await writeAuditLog(auditAction, 'product', productId, `${auditDetails} (${productName})`);
  } catch (error) {
    if (!isFirestorePermissionOrAuthError(error)) {
      throw new Error(formatReadableServiceError(error, 'Unable to update product in Firestore.'));
    }
  }
}

export interface AdminDirectProductInput {
  name: string;
  price: number;
  originalPrice?: number;
  categoryId: string;
  categoryName: string;
  description: string;
  condition: ProductCondition;
  imageUrl: string;
  sellerWhatsapp?: string;
}

export async function adminCreateDirectProduct(
  input: AdminDirectProductInput
): Promise<string> {
  const cleanName = trimTo(input.name, 140);
  const cleanDescription = trimTo(input.description, 4000);
  const cleanCategoryId = trimTo(input.categoryId, 128) || 'other';
  const cleanCategoryName = trimTo(input.categoryName, 80) || 'General';
  const cleanImageUrl = trimTo(input.imageUrl, 500000);
  const numericPrice = Number(input.price);
  const numericOriginalPrice =
    input.originalPrice !== undefined && Number.isFinite(Number(input.originalPrice))
      ? Number(input.originalPrice)
      : undefined;

  if (cleanName.length < 2) {
    throw new Error('Product title must be at least 2 characters.');
  }
  if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
    throw new Error('Enter a valid positive price in NGN.');
  }
  if (
    numericOriginalPrice !== undefined &&
    (!Number.isFinite(numericOriginalPrice) || numericOriginalPrice <= 0)
  ) {
    throw new Error('Original Price must be greater than zero when provided.');
  }
  if (!cleanImageUrl) {
    throw new Error('Please upload a product image or provide an image URL.');
  }
  if (cleanDescription.length < 10) {
    throw new Error('Product description must be at least 10 characters.');
  }

  const productId = createSafeId('prod');
  const fallbackNumber = getActiveStoreWhatsAppFallback();
  const normalizedWhatsapp = trimTo(
    normalizeWhatsAppNumber(input.sellerWhatsapp || fallbackNumber) || fallbackNumber,
    20
  );
  const nowSec = Math.floor(Date.now() / 1000);

  const localProduct = normalizeProduct(
    {
      id: productId,
      sellerId: 'admin',
      sellerName: 'ONE STOP SHOP Admin',
      storeName: 'ONE STOP SHOP',
      sellerWhatsapp: normalizedWhatsapp,
      name: cleanName,
      description: cleanDescription,
      price: numericPrice,
      ...(numericOriginalPrice !== undefined ? { originalPrice: numericOriginalPrice } : {}),
      currency: 'NGN' as CurrencyCode,
      categoryId: cleanCategoryId,
      categoryName: cleanCategoryName,
      condition: input.condition || 'Brand New',
      imageUrl: cleanImageUrl,
      stock: 1,
      availability: 'in_stock' as ProductAvailability,
      status: 'live' as ProductStatus,
      rejectionReason: '',
      featured: false,
      popularityScore: 0,
      isSample: false,
      createdAt: { seconds: nowSec },
      updatedAt: { seconds: nowSec },
    },
    productId
  );

  updateAdminOverlay((current) => {
    current.deletedProductIds = current.deletedProductIds.filter((id) => id !== productId);
    current.createdProducts[productId] = localProduct;
    return current;
  });

  const firestorePayload: Record<string, unknown> = {
    id: productId,
    sellerId: 'admin',
    sellerName: 'ONE STOP SHOP Admin',
    storeName: 'ONE STOP SHOP',
    sellerWhatsapp: normalizedWhatsapp,
    name: cleanName,
    description: cleanDescription,
    price: numericPrice,
    currency: 'NGN' as CurrencyCode,
    categoryId: cleanCategoryId,
    categoryName: cleanCategoryName,
    condition: input.condition || 'Brand New',
    imageUrl: cleanImageUrl,
    stock: 1,
    availability: 'in_stock' as ProductAvailability,
    status: 'live' as ProductStatus,
    rejectionReason: '',
    featured: false,
    popularityScore: 0,
    isSample: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (numericOriginalPrice !== undefined) {
    firestorePayload.originalPrice = numericOriginalPrice;
  }

  try {
    await setDoc(doc(db, 'products', productId), firestorePayload);
    updateAdminOverlay((current) => {
      delete current.createdProducts[productId];
      delete current.productPatches[productId];
      return current;
    });
    await writeAuditLog(
      'admin_direct_product_created',
      'product',
      productId,
      `Published direct live product "${cleanName}" (${cleanCategoryName}).`
    );
  } catch (error) {
    if (!isFirestorePermissionOrAuthError(error)) {
      updateAdminOverlay((current) => {
        delete current.createdProducts[productId];
        return current;
      });
      throw new Error(formatReadableServiceError(error, 'Unable to save product to Firestore.'));
    }
  }

  return productId;
}

export async function adminDeleteProduct(productId: string, productName: string): Promise<void> {
  updateAdminOverlay((current) => {
    if (!current.deletedProductIds.includes(productId)) {
      current.deletedProductIds.push(productId);
    }
    delete current.createdProducts[productId];
    delete current.productPatches[productId];
    return current;
  });

  try {
    await deleteDoc(doc(db, 'products', productId));
    await writeAuditLog(
      'product_removed',
      'product',
      productId,
      `Removed product "${productName}".`
    );
  } catch (error) {
    if (!isFirestorePermissionOrAuthError(error)) {
      throw new Error(formatReadableServiceError(error, 'Unable to remove product from Firestore.'));
    }
  }
}

async function seedDefaultCategoriesToFirestore(excludeId?: string): Promise<void> {
  const batch = writeBatch(db);
  let count = 0;
  for (const cat of DEFAULT_CATEGORIES) {
    if (excludeId && cat.id === excludeId) continue;
    batch.set(doc(db, 'categories', cat.id), {
      ...cat,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count += 1;
  }
  if (count > 0) {
    await batch.commit();
  }
}

export async function adminSeedDefaultCategories(): Promise<void> {
  try {
    const existingSnap = await getDocs(collection(db, 'categories'));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const batch = writeBatch(db);
    let added = 0;
    for (const cat of DEFAULT_CATEGORIES) {
      if (existingIds.has(cat.id)) continue;
      batch.set(doc(db, 'categories', cat.id), {
        ...cat,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added += 1;
    }
    if (added > 0) {
      await batch.commit();
      await writeAuditLog(
        'categories_seeded',
        'category',
        'defaults',
        `Restored ${added} default store categories.`
      );
    }
  } catch (error) {
    throw new Error(
      formatReadableServiceError(error, 'Unable to restore default categories in Firestore.')
    );
  }
}

export async function adminUpsertCategory(
  input: {
    id?: string;
    name: string;
    iconName: string;
    imageUrl?: string;
    description?: string;
    sortOrder: number;
    isActive: boolean;
  },
  isExisting: boolean
): Promise<void> {
  const cleanName = trimTo(input.name, 80);
  if (cleanName.length < 2) {
    throw new Error('Category name must be at least 2 characters.');
  }

  const rawSlug = slugify(cleanName);
  const slug =
    rawSlug.length >= 2
      ? trimTo(rawSlug, 80)
      : `cat-${Date.now().toString(36)}`;
  const id = trimTo(input.id || slug || createSafeId('cat'), 128);
  const nextCategory: Category = {
    id,
    name: cleanName,
    slug,
    iconName: trimTo(input.iconName, 40) || 'Package',
    imageUrl: trimTo(input.imageUrl || '', 1000),
    description: trimTo(input.description || '', 300),
    sortOrder: Math.max(0, Math.min(1000, Number(input.sortOrder) || 0)),
    isActive: input.isActive !== false,
  };

  // Clear any legacy localStorage override so Firestore onSnapshot remains authoritative
  updateAdminOverlay((current) => {
    current.categoriesOverride = undefined;
    return current;
  });

  try {
    const colSnap = await getDocs(collection(db, 'categories'));
    if (colSnap.empty) {
      await seedDefaultCategoriesToFirestore(id);
    }

    const catRef = doc(db, 'categories', id);
    const existingSnap = await getDoc(catRef);

    if (existingSnap.exists()) {
      await updateDoc(catRef, {
        name: nextCategory.name,
        slug: nextCategory.slug,
        iconName: nextCategory.iconName,
        imageUrl: nextCategory.imageUrl,
        description: nextCategory.description,
        sortOrder: nextCategory.sortOrder,
        isActive: nextCategory.isActive,
        updatedAt: serverTimestamp(),
      });

      // Keep categoryName in sync on existing products inside this category
      try {
        const prodSnap = await getDocs(
          query(collection(db, 'products'), where('categoryId', '==', id))
        );
        if (!prodSnap.empty) {
          const prodBatch = writeBatch(db);
          let hasUpdates = false;
          prodSnap.docs.forEach((pDoc) => {
            const pData = pDoc.data() as Partial<Product>;
            if (pData.categoryName !== cleanName) {
              prodBatch.update(pDoc.ref, {
                categoryName: cleanName,
                updatedAt: serverTimestamp(),
              });
              hasUpdates = true;
            }
          });
          if (hasUpdates) {
            await prodBatch.commit();
          }
        }
      } catch {
        // Non-fatal if product categoryName sync hits a rule edge case
      }
    } else {
      await setDoc(catRef, {
        ...nextCategory,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await writeAuditLog(
      isExisting || existingSnap.exists() ? 'category_updated' : 'category_created',
      'category',
      id,
      `${isExisting || existingSnap.exists() ? 'Updated' : 'Created'} category "${cleanName}".`
    );
  } catch (error) {
    throw new Error(
      formatReadableServiceError(error, 'Unable to save category to Firestore.')
    );
  }
}

export async function adminDeleteCategory(categoryId: string, categoryName: string): Promise<void> {
  // Clear any legacy localStorage override so Firestore onSnapshot remains authoritative
  updateAdminOverlay((current) => {
    current.categoriesOverride = undefined;
    return current;
  });

  try {
    const colSnap = await getDocs(collection(db, 'categories'));
    if (colSnap.empty) {
      // Collection had never been materialized yet; materialize the remaining defaults
      // so this deleted category stays removed for every connected client in real time.
      await seedDefaultCategoriesToFirestore(categoryId);
    }

    await deleteDoc(doc(db, 'categories', categoryId));
    await writeAuditLog(
      'category_deleted',
      'category',
      categoryId,
      `Deleted category "${categoryName}" (products preserved under All Items / Uncategorized).`
    );
  } catch (error) {
    throw new Error(
      formatReadableServiceError(error, 'Unable to delete category from Firestore.')
    );
  }
}

export async function adminUpdatePlatformSettings(
  input: Partial<Omit<PlatformSettings, 'id' | 'updatedAt'>>
): Promise<void> {
  const refDoc = doc(db, 'platformSettings', 'homepage');

  let updatedOverlaySettings: PlatformSettings | null = null;
  updateAdminOverlay((current) => {
    const mergedPatch: Partial<PlatformSettings> = {
      ...(current.platformSettingsPatch || {}),
    };
    if (input.heroTitle !== undefined) mergedPatch.heroTitle = trimTo(input.heroTitle, 120);
    if (input.heroSubtitle !== undefined) mergedPatch.heroSubtitle = trimTo(input.heroSubtitle, 300);
    if (input.heroCtaLabel !== undefined) mergedPatch.heroCtaLabel = trimTo(input.heroCtaLabel, 40);
    if (input.heroImageUrl !== undefined) mergedPatch.heroImageUrl = trimTo(input.heroImageUrl, 500000);
    if (input.promoBannerText !== undefined) mergedPatch.promoBannerText = trimTo(input.promoBannerText, 180);
    if (input.promoBannerActive !== undefined) mergedPatch.promoBannerActive = Boolean(input.promoBannerActive);
    if (input.banners !== undefined) mergedPatch.banners = sanitizeStoreBanners(input.banners);
    if (input.sellerRegistrationFee !== undefined) mergedPatch.sellerRegistrationFee = Number(input.sellerRegistrationFee);
    if (input.bankName !== undefined) mergedPatch.bankName = trimTo(input.bankName, 120);
    if (input.accountName !== undefined) mergedPatch.accountName = trimTo(input.accountName, 120);
    if (input.accountNumber !== undefined) mergedPatch.accountNumber = trimTo(input.accountNumber, 40);
    if (input.paymentInstructions !== undefined) mergedPatch.paymentInstructions = trimTo(input.paymentInstructions, 1000);
    if (input.companyWhatsappNumber !== undefined) {
      mergedPatch.companyWhatsappNumber = trimTo(
        normalizeWhatsAppNumber(input.companyWhatsappNumber),
        20
      );
    }

    current.platformSettingsPatch = mergedPatch;
    updatedOverlaySettings = normalizePlatformSettings(mergedPatch);
    return current;
  });

  if (updatedOverlaySettings) {
    try {
      const existing = await getDoc(refDoc);
      const existingData = existing.exists() ? existing.data() : {};
      const resolved = normalizePlatformSettings({
        ...(existingData as Partial<PlatformSettings>),
        ...(updatedOverlaySettings as PlatformSettings),
      });
      const payload = {
        id: 'homepage',
        heroTitle: resolved.heroTitle || DEFAULT_PLATFORM_SETTINGS.heroTitle,
        heroSubtitle: resolved.heroSubtitle || DEFAULT_PLATFORM_SETTINGS.heroSubtitle,
        heroCtaLabel: resolved.heroCtaLabel || DEFAULT_PLATFORM_SETTINGS.heroCtaLabel,
        heroImageUrl: resolved.heroImageUrl || '',
        promoBannerText: resolved.promoBannerText || '',
        promoBannerActive: Boolean(resolved.promoBannerActive),
        banners: sanitizeStoreBanners(resolved.banners),
        sellerRegistrationFee:
          Number.isFinite(Number(resolved.sellerRegistrationFee))
            ? Number(resolved.sellerRegistrationFee)
            : SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
        bankName: resolved.bankName || '',
        accountName: resolved.accountName || '',
        accountNumber: resolved.accountNumber || '',
        paymentInstructions: resolved.paymentInstructions || '',
        companyWhatsappNumber: resolved.companyWhatsappNumber || '',
        updatedAt: serverTimestamp(),
      };
      if (existing.exists()) {
        await updateDoc(refDoc, payload);
      } else {
        await setDoc(refDoc, payload);
      }
      await writeAuditLog('banner_updated', 'banner', 'homepage', 'Updated store banner and platform settings.');
    } catch (error) {
      throw new Error(formatReadableServiceError(error, 'Unable to update store settings in Firestore.'));
    }
  }
}

export async function adminAddCustomBanner(
  currentSettings: PlatformSettings,
  input: {
    title: string;
    subtitle?: string;
    imageUrl?: string;
    ctaLabel?: string;
    link?: string;
  }
): Promise<StoreBanner> {
  const cleanTitle = trimTo(input.title || '', 120);
  if (cleanTitle.length < 2) {
    throw new Error('Enter a banner title (at least 2 characters).');
  }
  const cleanSubtitle = trimTo(input.subtitle || '', 260) || '';
  const cleanImageUrl = (input.imageUrl || '').trim() || '';
  const cleanCtaLabel = trimTo(input.ctaLabel || '', 40) || 'Shop Now';

  const nextBanner: StoreBanner = {
    id: createSafeId('banner'),
    title: cleanTitle,
    subtitle: cleanSubtitle,
    ctaLabel: cleanCtaLabel,
    imageUrl: cleanImageUrl,
    isActive: true,
    createdAt: Date.now(),
  };

  const existingBanners = sanitizeStoreBanners(currentSettings.banners);

  await adminUpdatePlatformSettings({
    banners: [nextBanner, ...existingBanners],
  });

  return nextBanner;
}

export async function adminUpdateCustomBanner(
  currentSettings: PlatformSettings,
  bannerId: string,
  updates: {
    title: string;
    subtitle?: string;
    imageUrl?: string;
    ctaLabel?: string;
    isActive?: boolean;
  }
): Promise<void> {
  const cleanTitle = trimTo(updates.title || '', 120);
  if (cleanTitle.length < 2) {
    throw new Error('Enter a banner title (at least 2 characters).');
  }
  const existingBanners = sanitizeStoreBanners(currentSettings.banners);
  const nextBanners = existingBanners.map((b) =>
    b.id === bannerId
      ? {
          id: b.id,
          title: cleanTitle,
          subtitle: trimTo(updates.subtitle || '', 260) || '',
          ctaLabel: trimTo(updates.ctaLabel || b.ctaLabel || '', 40) || 'Shop Now',
          imageUrl:
            updates.imageUrl !== undefined
              ? updates.imageUrl.trim()
              : (b.imageUrl || ''),
          isActive: updates.isActive !== undefined ? Boolean(updates.isActive) : b.isActive !== false,
          createdAt: Number.isFinite(Number(b.createdAt)) ? Number(b.createdAt) : Date.now(),
        }
      : b
  );

  await adminUpdatePlatformSettings({
    banners: nextBanners,
  });
}

export async function adminDeleteCustomBanner(
  currentSettings: PlatformSettings,
  bannerId: string
): Promise<void> {
  const existingBanners = Array.isArray(currentSettings.banners)
    ? currentSettings.banners
    : [];
  const nextBanners = existingBanners.filter((b) => b.id !== bannerId);

  await adminUpdatePlatformSettings({
    banners: nextBanners,
  });
}

export const DEFAULT_ADMIN_PASSWORD = ADMIN_LOGIN_PASSWORD;

export async function fetchAdminPassword(): Promise<string> {
  return ADMIN_LOGIN_PASSWORD;
}

export async function adminUpdateAdminPassword(
  newPassword: string
): Promise<{ syncedToFirestore: boolean }> {
  const cleanPassword = String(newPassword || '').trim();
  if (cleanPassword.length < 4 || cleanPassword.length > 128) {
    throw new Error('Admin password must be between 4 and 128 characters.');
  }

  throw new Error(
    'Admin password is managed via src/config/admin.ts and VITE_ADMIN_LOGIN_PASSWORD.'
  );
}

export const DEFAULT_STORE_WHATSAPP_NUMBER = '2348000000000';

function getActiveStoreWhatsAppFallback(): string {
  const overlay = readAdminOverlay();
  if (overlay.storeWhatsappNumber && /^[0-9]{7,15}$/.test(overlay.storeWhatsappNumber)) {
    return overlay.storeWhatsappNumber;
  }
  const patchNumber = normalizeWhatsAppNumber(
    overlay.platformSettingsPatch?.companyWhatsappNumber || ''
  );
  if (patchNumber && /^[0-9]{7,15}$/.test(patchNumber)) {
    return patchNumber;
  }
  return DEFAULT_STORE_WHATSAPP_NUMBER;
}

function resolveStoreWhatsAppValue(
  remoteData: Record<string, unknown> | null,
  overlay: AdminLocalOverlay
): string {
  const remoteRaw =
    typeof remoteData?.whatsappNumber === 'string'
      ? normalizeWhatsAppNumber(remoteData.whatsappNumber)
      : '';
  const remoteUpdatedAt = timestampToMillis(remoteData?.updatedAt) ?? 0;

  const localNum =
    typeof overlay.storeWhatsappNumber === 'string' &&
    /^[0-9]{7,15}$/.test(overlay.storeWhatsappNumber)
      ? overlay.storeWhatsappNumber
      : '';

  if (
    localNum &&
    overlay.storeWhatsappSynced === false &&
    (overlay.storeWhatsappUpdatedAt ?? 0) >= remoteUpdatedAt
  ) {
    return localNum;
  }

  if (remoteRaw && /^[0-9]{7,15}$/.test(remoteRaw)) {
    return remoteRaw;
  }

  return localNum || DEFAULT_STORE_WHATSAPP_NUMBER;
}

export async function fetchStoreWhatsAppNumber(): Promise<string> {
  const overlay = readAdminOverlay();
  try {
    const configRef = doc(db, 'platformSettings', 'storeConfig');
    const snap = await getDoc(configRef);
    const remoteData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    return resolveStoreWhatsAppValue(remoteData, overlay);
  } catch {
    return resolveStoreWhatsAppValue(null, overlay);
  }
}

export function subscribeStoreWhatsAppNumber(
  onData: (whatsappNumber: string) => void
): Unsubscribe {
  let active = true;
  let remoteData: Record<string, unknown> | null = null;

  const emit = () => {
    if (!active) return;
    onData(resolveStoreWhatsAppValue(remoteData, readAdminOverlay()));
  };

  const unsubOverlay = subscribeAdminOverlay(emit);
  const unsubSnap = onSnapshot(
    doc(db, 'platformSettings', 'storeConfig'),
    (snap) => {
      remoteData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
      emit();
    },
    () => {
      remoteData = null;
      emit();
    }
  );

  return () => {
    active = false;
    unsubOverlay();
    unsubSnap();
  };
}

export async function adminUpdateStoreWhatsAppNumber(
  rawWhatsappNumber: string
): Promise<{ whatsappNumber: string; syncedToFirestore: boolean }> {
  const trimmed = String(rawWhatsappNumber || '').trim();
  const validation = validateAndNormalizeWhatsApp(trimmed);
  if (!validation.valid || !/^[0-9]{7,15}$/.test(validation.normalized)) {
    throw new Error(
      validation.error ||
        "Enter a valid WhatsApp number in international format without '+' (e.g., 2348012345678)."
    );
  }

  const normalized = validation.normalized;
  const nowMs = Date.now();

  updateAdminOverlay((current) => ({
    ...current,
    storeWhatsappNumber: normalized,
    storeWhatsappUpdatedAt: nowMs,
    storeWhatsappSynced: false,
    platformSettingsPatch: {
      ...(current.platformSettingsPatch || {}),
      companyWhatsappNumber: normalized,
    },
  }));

  try {
    const storeConfigRef = doc(db, 'platformSettings', 'storeConfig');
    await setDoc(
      storeConfigRef,
      {
        id: 'storeConfig',
        whatsappNumber: normalized,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    updateAdminOverlay((current) => ({
      ...current,
      storeWhatsappNumber: normalized,
      storeWhatsappUpdatedAt: Date.now(),
      storeWhatsappSynced: true,
    }));

    await writeAuditLog(
      'store_whatsapp_updated',
      'settings',
      'storeConfig',
      `Updated global store WhatsApp number to ${normalized} in platformSettings/storeConfig.`
    );
    return { whatsappNumber: normalized, syncedToFirestore: true };
  } catch {
    return { whatsappNumber: normalized, syncedToFirestore: false };
  }
}

export async function adminUpdateBankSettings(input: {
  bankName: string;
  accountName: string;
  accountNumber: string;
  paymentInstructions: string;
  companyWhatsappNumber?: string;
}): Promise<void> {
  const path = 'platformSettings/homepage';
  const refDoc = doc(db, 'platformSettings', 'homepage');

  let normalizedCompanyWhatsapp = '';
  const rawWhatsapp = (input.companyWhatsappNumber || '').trim();
  if (rawWhatsapp) {
    const validation = validateAndNormalizeWhatsApp(rawWhatsapp);
    if (!validation.valid) {
      throw new Error(
        validation.error ||
          'Enter a valid Nigerian (e.g. 08012345678) or international WhatsApp number for the company contact.'
      );
    }
    normalizedCompanyWhatsapp = trimTo(validation.normalized, 20);
  }

  try {
    const existing = await getDoc(refDoc);
    const existingData = existing.exists() ? existing.data() : {};
    const payload = {
      id: 'homepage',
      heroTitle: String(existingData?.heroTitle || DEFAULT_PLATFORM_SETTINGS.heroTitle),
      heroSubtitle: String(existingData?.heroSubtitle || DEFAULT_PLATFORM_SETTINGS.heroSubtitle),
      heroCtaLabel: String(existingData?.heroCtaLabel || DEFAULT_PLATFORM_SETTINGS.heroCtaLabel),
      heroImageUrl: String(existingData?.heroImageUrl || DEFAULT_PLATFORM_SETTINGS.heroImageUrl || ''),
      promoBannerText: String(existingData?.promoBannerText || DEFAULT_PLATFORM_SETTINGS.promoBannerText || ''),
      promoBannerActive:
        existingData?.promoBannerActive !== undefined
          ? Boolean(existingData.promoBannerActive)
          : DEFAULT_PLATFORM_SETTINGS.promoBannerActive,
      showcaseSeeded: Boolean(existingData?.showcaseSeeded),
      showcaseWhatsappSynced: String(existingData?.showcaseWhatsappSynced || ''),
      sellerRegistrationFee: SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
      bankName: trimTo(input.bankName, 120),
      accountName: trimTo(input.accountName, 120),
      accountNumber: trimTo(input.accountNumber, 40),
      paymentInstructions: trimTo(input.paymentInstructions, 1000),
      companyWhatsappNumber:
        input.companyWhatsappNumber !== undefined
          ? normalizedCompanyWhatsapp
          : String(existingData?.companyWhatsappNumber || ''),
      updatedAt: serverTimestamp(),
    };
    if (existing.exists()) {
      await updateDoc(refDoc, payload);
    } else {
      await setDoc(refDoc, payload);
    }
    await writeAuditLog(
      'bank_and_company_contact_updated',
      'settings',
      'homepage',
      `Updated company bank payout details (${trimTo(input.bankName, 120)}) and official company WhatsApp (${
        normalizedCompanyWhatsapp ? `+${normalizedCompanyWhatsapp}` : 'not configured'
      }) for ₦${SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN.toLocaleString('en-NG')}/month seller subscriptions.`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ============================================================================
// Dynamic 3-Screen Splash Configuration (platformSettings/splashScreens)
// ============================================================================

export const DEFAULT_SPLASH_SCREENS: SplashScreenItem[] = [
  {
    id: 'screen1',
    text: 'Welcome to ONE STOP SHOP',
    imageUrl: MARKETPLACE_ASSETS.splashWelcomeStore,
  },
  {
    id: 'screen2',
    text: 'Direct Chat & Order on WhatsApp',
    imageUrl: MARKETPLACE_ASSETS.splashWhatsappOrder,
  },
  {
    id: 'screen3',
    text: 'Fast, Easy & Secure Shopping',
    imageUrl: MARKETPLACE_ASSETS.splashSecureShopping,
  },
];

export function normalizeSplashScreens(raw: unknown): SplashScreenItem[] {
  const incoming = Array.isArray(raw) ? raw : [];
  return DEFAULT_SPLASH_SCREENS.map((fallback, index) => {
    const matchById = incoming.find(
      (item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object' && (item as Record<string, unknown>).id === fallback.id)
    );
    const candidate =
      matchById ||
      (incoming[index] && typeof incoming[index] === 'object'
        ? (incoming[index] as Record<string, unknown>)
        : null);

    const text =
      typeof candidate?.text === 'string' && candidate.text.trim().length > 0
        ? trimTo(candidate.text, 180)
        : fallback.text;
    const imageUrl =
      typeof candidate?.imageUrl === 'string' && candidate.imageUrl.trim().length > 0
        ? candidate.imageUrl.trim().slice(0, 300000)
        : fallback.imageUrl;

    return {
      id: fallback.id,
      text,
      imageUrl,
    };
  });
}

function resolveSplashScreensValue(
  remoteData: Record<string, unknown> | null,
  overlay: AdminLocalOverlay
): SplashScreenItem[] {
  const remoteUpdatedAt = timestampToMillis(remoteData?.updatedAt) ?? 0;
  const hasLocal = Array.isArray(overlay.splashScreens) && overlay.splashScreens.length === 3;

  if (
    hasLocal &&
    overlay.splashScreensSynced === false &&
    (overlay.splashScreensUpdatedAt ?? 0) >= remoteUpdatedAt
  ) {
    return normalizeSplashScreens(overlay.splashScreens);
  }

  if (Array.isArray(remoteData?.screens) && remoteData.screens.length > 0) {
    return normalizeSplashScreens(remoteData.screens);
  }

  if (hasLocal) {
    return normalizeSplashScreens(overlay.splashScreens);
  }

  return normalizeSplashScreens(DEFAULT_SPLASH_SCREENS);
}

export async function fetchSplashScreens(): Promise<SplashScreenItem[]> {
  const overlay = readAdminOverlay();
  try {
    const splashRef = doc(db, 'platformSettings', 'splashScreens');
    const snap = await getDoc(splashRef);
    const remoteData = snap?.exists?.()
      ? (snap.data() as Record<string, unknown>)
      : null;
    return resolveSplashScreensValue(remoteData, overlay);
  } catch {
    return resolveSplashScreensValue(null, overlay);
  }
}

export function subscribeSplashScreens(
  onData: (screens: SplashScreenItem[]) => void
): Unsubscribe {
  let active = true;
  let remoteData: Record<string, unknown> | null = null;

  const emit = () => {
    if (!active) return;
    try {
      onData(resolveSplashScreensValue(remoteData, readAdminOverlay()));
    } catch {
      onData(normalizeSplashScreens(DEFAULT_SPLASH_SCREENS));
    }
  };

  const unsubOverlay = subscribeAdminOverlay(emit);
  let unsubSnap: Unsubscribe = () => {};

  try {
    unsubSnap = onSnapshot(
      doc(db, 'platformSettings', 'splashScreens'),
      (snap) => {
        remoteData = snap?.exists?.()
          ? (snap.data() as Record<string, unknown>)
          : null;
        emit();
      },
      () => {
        remoteData = null;
        emit();
      }
    );
  } catch {
    emit();
  }

  return () => {
    active = false;
    try {
      unsubOverlay();
      unsubSnap();
    } catch {
      // Ignore unsubscribe cleanup issues
    }
  };
}

export async function adminUpdateSplashScreens(
  draftScreens: SplashScreenItem[]
): Promise<{ screens: SplashScreenItem[]; syncedToFirestore: boolean }> {
  const normalized = normalizeSplashScreens(draftScreens);
  const nowMs = Date.now();

  updateAdminOverlay((current) => ({
    ...current,
    splashScreens: normalized,
    splashScreensUpdatedAt: nowMs,
    splashScreensSynced: false,
  }));

  try {
    const splashRef = doc(db, 'platformSettings', 'splashScreens');
    await setDoc(
      splashRef,
      {
        id: 'splashScreens',
        screens: normalized,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    updateAdminOverlay((current) => ({
      ...current,
      splashScreens: normalized,
      splashScreensUpdatedAt: Date.now(),
      splashScreensSynced: true,
    }));

    try {
      await writeAuditLog(
        'splash_screens_updated',
        'settings',
        'splashScreens',
        'Updated 3-screen dynamic splash images and headlines in platformSettings/splashScreens.'
      );
    } catch {
      // Non-fatal if audit log requires elevated claim
    }

    return { screens: normalized, syncedToFirestore: true };
  } catch {
    return { screens: normalized, syncedToFirestore: false };
  }
}

// ============================================================================
// Buyer Profile (users/{userId}/profile/details) & Order History (users/{userId}/orders)
// ============================================================================

const USER_PROFILE_CACHE_PREFIX = 'my_store_buyer_profile_v1_';
const USER_ORDERS_CACHE_PREFIX = 'my_store_buyer_orders_v1_';
const USER_PROFILE_UPDATED_EVENT = 'my-store-user-profile-updated';
const USER_ORDERS_UPDATED_EVENT = 'my-store-user-orders-updated';

function readCachedBuyerProfile(uid: string): UserBuyerProfile | null {
  if (!uid) return null;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(`${USER_PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<UserBuyerProfile>;
    if (!parsed || typeof parsed !== 'object') return null;
    const rawCurrency = parsed.currency;
    const currency: CurrencyCode | undefined =
      rawCurrency === 'NGN' ||
      rawCurrency === 'USD' ||
      rawCurrency === 'GBP' ||
      rawCurrency === 'EUR' ||
      rawCurrency === 'CAD' ||
      rawCurrency === 'GHS'
        ? rawCurrency
        : undefined;
    return {
      uid: typeof parsed.uid === 'string' && parsed.uid ? parsed.uid : uid,
      username: typeof parsed.username === 'string' ? parsed.username : '',
      email: typeof parsed.email === 'string' ? parsed.email : '',
      photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : '',
      country: typeof parsed.country === 'string' ? parsed.country : undefined,
      currency,
      status: parsed.status === 'Verified' ? 'Verified' : 'Active Buyer',
      createdAt: parsed.createdAt,
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return null;
  }
}

function writeCachedBuyerProfile(profile: UserBuyerProfile): void {
  if (!profile?.uid) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        `${USER_PROFILE_CACHE_PREFIX}${profile.uid}`,
        JSON.stringify(profile)
      );
      window.dispatchEvent(
        new CustomEvent(USER_PROFILE_UPDATED_EVENT, { detail: profile.uid })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readCachedUserOrders(uid: string): UserOrderRecord[] {
  if (!uid) return [];
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(`${USER_ORDERS_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is UserOrderRecord => Boolean(item && typeof item === 'object' && item.id))
      .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
  } catch {
    return [];
  }
}

function writeCachedUserOrders(uid: string, orders: UserOrderRecord[]): void {
  if (!uid) return;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        `${USER_ORDERS_CACHE_PREFIX}${uid}`,
        JSON.stringify(orders.slice(0, 100))
      );
      window.dispatchEvent(
        new CustomEvent(USER_ORDERS_UPDATED_EVENT, { detail: uid })
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

export async function saveUserAccountProfile(input: {
  uid: string;
  username: string;
  email: string;
  photoURL?: string;
  country?: string;
  currency?: CurrencyCode;
  status?: 'Active Buyer' | 'Verified';
}): Promise<UserBuyerProfile> {
  const cleanUid = trimTo(input?.uid, 128);
  const cleanEmail = trimTo(input?.email, 254);
  const fallbackName = cleanEmail.split('@')[0] || 'Buyer';
  const cleanUsername = trimTo(input?.username, 80) || fallbackName;
  const cleanPhoto = typeof input?.photoURL === 'string' ? input.photoURL.trim().slice(0, 300000) : '';
  const cleanCountry =
    typeof input?.country === 'string' && input.country.trim()
      ? trimTo(input.country, 100)
      : undefined;
  const cleanCurrency: CurrencyCode | undefined =
    input?.currency === 'NGN' ||
    input?.currency === 'USD' ||
    input?.currency === 'GBP' ||
    input?.currency === 'EUR' ||
    input?.currency === 'CAD' ||
    input?.currency === 'GHS'
      ? input.currency
      : undefined;
  const status: 'Active Buyer' | 'Verified' =
    input?.status === 'Verified' ? 'Verified' : 'Active Buyer';

  const existingCached = cleanUid ? readCachedBuyerProfile(cleanUid) : null;
  const resolvedCountry = cleanCountry ?? existingCached?.country;
  const resolvedCurrency = cleanCurrency ?? existingCached?.currency;

  const cachedResult: UserBuyerProfile = {
    uid: cleanUid,
    username: cleanUsername,
    email: cleanEmail,
    photoURL: cleanPhoto,
    ...(resolvedCountry ? { country: resolvedCountry } : {}),
    ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
    status,
    updatedAt: Date.now(),
  };

  writeCachedBuyerProfile(cachedResult);

  if (!cleanUid) {
    return cachedResult;
  }

  // Save to users/{userId}/profile/details
  try {
    const subProfileRef = doc(db, 'users', cleanUid, 'profile', 'details');
    const existingSubSnap = await getDoc(subProfileRef).catch(() => null);
    if (existingSubSnap?.exists?.()) {
      await updateDoc(subProfileRef, {
        username: cleanUsername,
        photoURL: cleanPhoto,
        ...(resolvedCountry ? { country: resolvedCountry } : {}),
        ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
        status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(subProfileRef, {
        uid: cleanUid,
        username: cleanUsername,
        email: cleanEmail,
        photoURL: cleanPhoto,
        ...(resolvedCountry ? { country: resolvedCountry } : {}),
        ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
        status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Fallback already persisted in per-user localStorage cache
  }

  // Also mirror to users/{userId} for consistency
  try {
    const userDocRef = doc(db, 'users', cleanUid);
    const userDocSnap = await getDoc(userDocRef).catch(() => null);
    if (userDocSnap?.exists?.()) {
      await updateDoc(userDocRef, {
        displayName: cleanUsername,
        photoURL: cleanPhoto.slice(0, 1000),
        ...(resolvedCountry ? { country: resolvedCountry } : {}),
        ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(userDocRef, {
        uid: cleanUid,
        displayName: cleanUsername,
        email: cleanEmail,
        photoURL: cleanPhoto.slice(0, 1000),
        ...(resolvedCountry ? { country: resolvedCountry } : {}),
        ...(resolvedCurrency ? { currency: resolvedCurrency } : {}),
        role: 'buyer',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal fallback
  }

  return cachedResult;
}

export async function updateUserAccountAvatar(
  uid: string,
  photoURL: string,
  currentProfile?: UserBuyerProfile | null
): Promise<UserBuyerProfile> {
  const email = currentProfile?.email || auth.currentUser?.email || '';
  const username =
    currentProfile?.username ||
    auth.currentUser?.displayName ||
    email.split('@')[0] ||
    'Buyer';
  return saveUserAccountProfile({
    uid,
    username,
    email,
    photoURL,
    country: currentProfile?.country,
    currency: currentProfile?.currency,
    status: currentProfile?.status || 'Active Buyer',
  });
}

export async function updateUserCurrencyPreference(
  uid: string,
  currency: CurrencyCode,
  currentProfile?: UserBuyerProfile | null
): Promise<UserBuyerProfile> {
  const email = currentProfile?.email || auth.currentUser?.email || '';
  const username =
    currentProfile?.username ||
    auth.currentUser?.displayName ||
    email.split('@')[0] ||
    'Buyer';
  return saveUserAccountProfile({
    uid,
    username,
    email,
    photoURL: currentProfile?.photoURL || auth.currentUser?.photoURL || '',
    country: currentProfile?.country,
    currency,
    status: currentProfile?.status || 'Active Buyer',
  });
}

export function subscribeUserAccountProfile(
  uid: string,
  fallbackEmail: string,
  fallbackDisplayName: string,
  onData: (profile: UserBuyerProfile) => void
): Unsubscribe {
  if (!uid) {
    return () => {};
  }

  let active = true;
  let remoteSubProfile: Record<string, unknown> | null = null;
  let remoteRootProfile: Record<string, unknown> | null = null;

  const emit = () => {
    if (!active) return;
    try {
      const cached = readCachedBuyerProfile(uid);
      const email =
        (typeof remoteSubProfile?.email === 'string' && remoteSubProfile.email) ||
        (typeof remoteRootProfile?.email === 'string' && remoteRootProfile.email) ||
        cached?.email ||
        fallbackEmail ||
        '';
      const defaultUsername = email.split('@')[0] || 'Buyer';
      const username =
        (typeof remoteSubProfile?.username === 'string' && remoteSubProfile.username.trim()) ||
        (typeof remoteRootProfile?.displayName === 'string' && remoteRootProfile.displayName.trim()) ||
        cached?.username?.trim() ||
        fallbackDisplayName?.trim() ||
        defaultUsername;
      const photoURL =
        (typeof remoteSubProfile?.photoURL === 'string' && remoteSubProfile.photoURL) ||
        (typeof remoteRootProfile?.photoURL === 'string' && remoteRootProfile.photoURL) ||
        cached?.photoURL ||
        '';
      const country =
        (typeof remoteSubProfile?.country === 'string' && remoteSubProfile.country.trim()) ||
        (typeof remoteRootProfile?.country === 'string' && remoteRootProfile.country.trim()) ||
        cached?.country ||
        undefined;
      const rawCurrency =
        remoteSubProfile?.currency || remoteRootProfile?.currency || cached?.currency;
      const currency: CurrencyCode | undefined =
        rawCurrency === 'NGN' ||
        rawCurrency === 'USD' ||
        rawCurrency === 'GBP' ||
        rawCurrency === 'EUR' ||
        rawCurrency === 'CAD' ||
        rawCurrency === 'GHS'
          ? rawCurrency
          : undefined;
      const status: 'Active Buyer' | 'Verified' =
        remoteSubProfile?.status === 'Verified' || cached?.status === 'Verified'
          ? 'Verified'
          : 'Active Buyer';

      onData({
        uid,
        username,
        email,
        photoURL,
        ...(country ? { country } : {}),
        ...(currency ? { currency } : {}),
        status,
        createdAt: remoteSubProfile?.createdAt ?? cached?.createdAt,
        updatedAt: remoteSubProfile?.updatedAt ?? cached?.updatedAt,
      });
    } catch {
      const safeEmail = fallbackEmail || '';
      onData({
        uid,
        username: fallbackDisplayName || safeEmail.split('@')[0] || 'Buyer',
        email: safeEmail,
        photoURL: '',
        status: 'Active Buyer',
      });
    }
  };

  emit();

  let unsubSub: Unsubscribe = () => {};
  let unsubRoot: Unsubscribe = () => {};

  try {
    unsubSub = onSnapshot(
      doc(db, 'users', uid, 'profile', 'details'),
      (snap) => {
        remoteSubProfile = snap?.exists?.()
          ? (snap.data() as Record<string, unknown>)
          : null;
        emit();
      },
      () => {
        remoteSubProfile = null;
        emit();
      }
    );
  } catch {
    emit();
  }

  try {
    unsubRoot = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        remoteRootProfile = snap?.exists?.()
          ? (snap.data() as Record<string, unknown>)
          : null;
        emit();
      },
      () => {
        remoteRootProfile = null;
        emit();
      }
    );
  } catch {
    // Non-fatal
  }

  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<string>;
    if (!custom?.detail || custom.detail === uid) {
      emit();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(USER_PROFILE_UPDATED_EVENT, handleLocalEvent);
  }

  return () => {
    active = false;
    try {
      unsubSub();
      unsubRoot();
      if (typeof window !== 'undefined') {
        window.removeEventListener(USER_PROFILE_UPDATED_EVENT, handleLocalEvent);
      }
    } catch {
      // Ignore cleanup issues
    }
  };
}

export async function recordUserWhatsAppOrder(input: {
  uid?: string | null;
  productId: string;
  productName: string;
  price: string;
  numericPrice?: number;
  currency?: CurrencyCode;
  imageUrl?: string;
  whatsappNumber?: string;
}): Promise<UserOrderRecord | null> {
  const cleanUid = trimTo(input?.uid || auth.currentUser?.uid || '', 128);
  if (!cleanUid) {
    return null;
  }

  const orderId = createSafeId('ord');
  const nowMs = Date.now();
  const cleanProductName = trimTo(input?.productName || 'Product', 180) || 'Product';
  const cleanPrice = trimTo(input?.price || '₦0', 60) || '₦0';
  const cleanProductId = trimTo(input?.productId || orderId, 128) || orderId;
  const cleanImageUrl =
    typeof input?.imageUrl === 'string' ? input.imageUrl.trim().slice(0, 300000) : '';
  const cleanWhatsapp = trimTo(input?.whatsappNumber || '', 24);

  const record: UserOrderRecord = {
    id: orderId,
    productId: cleanProductId,
    productName: cleanProductName,
    price: cleanPrice,
    numericPrice:
      typeof input?.numericPrice === 'number' && Number.isFinite(input.numericPrice)
        ? input.numericPrice
        : undefined,
    currency: input?.currency || 'NGN',
    imageUrl: cleanImageUrl,
    whatsappNumber: cleanWhatsapp,
    createdAt: nowMs,
    createdAtMs: nowMs,
  };

  // Persist immediately in local per-user cache so Account Order History updates without delay
  try {
    const existing = readCachedUserOrders(cleanUid);
    writeCachedUserOrders(cleanUid, [record, ...existing]);
  } catch {
    // Ignore local cache write errors
  }

  try {
    const orderRef = doc(db, 'users', cleanUid, 'orders', orderId);
    await setDoc(orderRef, {
      id: orderId,
      productId: cleanProductId,
      productName: cleanProductName,
      price: cleanPrice,
      ...(record.numericPrice !== undefined ? { numericPrice: record.numericPrice } : {}),
      ...(record.currency ? { currency: record.currency } : {}),
      ...(cleanImageUrl ? { imageUrl: cleanImageUrl } : {}),
      ...(cleanWhatsapp ? { whatsappNumber: cleanWhatsapp } : {}),
      createdAt: serverTimestamp(),
      createdAtMs: nowMs,
    });
  } catch {
    // Cached fallback already stored safely
  }

  return record;
}

export function subscribeUserOrders(
  uid: string,
  onData: (orders: UserOrderRecord[]) => void
): Unsubscribe {
  if (!uid) {
    onData([]);
    return () => {};
  }

  let active = true;
  let remoteOrders: UserOrderRecord[] = [];

  const emit = () => {
    if (!active) return;
    try {
      const cached = readCachedUserOrders(uid);
      const mergedMap = new Map<string, UserOrderRecord>();
      cached.forEach((item) => {
        if (item?.id) mergedMap.set(item.id, item);
      });
      remoteOrders.forEach((item) => {
        if (item?.id) mergedMap.set(item.id, item);
      });
      const list = Array.from(mergedMap.values()).sort(
        (a, b) => (b?.createdAtMs || 0) - (a?.createdAtMs || 0)
      );
      onData(list);
    } catch {
      onData([]);
    }
  };

  emit();

  let unsubSnap: Unsubscribe = () => {};
  try {
    const ordersQuery = query(
      collection(db, 'users', uid, 'orders'),
      orderBy('createdAtMs', 'desc')
    );
    unsubSnap = onSnapshot(
      ordersQuery,
      (snap) => {
        remoteOrders = (snap?.docs || []).map((docSnap) => {
          const data = (docSnap?.data?.() || {}) as Record<string, unknown>;
          const createdMs =
            typeof data.createdAtMs === 'number' && Number.isFinite(data.createdAtMs)
              ? data.createdAtMs
              : timestampToMillis(data.createdAt) ?? Date.now();
          return {
            id: typeof data.id === 'string' && data.id ? data.id : docSnap.id,
            productId: typeof data.productId === 'string' ? data.productId : '',
            productName:
              typeof data.productName === 'string' && data.productName
                ? data.productName
                : 'Product',
            price: typeof data.price === 'string' && data.price ? data.price : '₦0',
            numericPrice:
              typeof data.numericPrice === 'number' ? data.numericPrice : undefined,
            currency:
              data.currency === 'NGN' ||
              data.currency === 'USD' ||
              data.currency === 'GBP' ||
              data.currency === 'EUR' ||
              data.currency === 'CAD' ||
              data.currency === 'GHS'
                ? data.currency
                : 'NGN',
            imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : '',
            whatsappNumber:
              typeof data.whatsappNumber === 'string' ? data.whatsappNumber : '',
            createdAt: data.createdAt,
            createdAtMs: createdMs,
          };
        });
        emit();
      },
      () => {
        remoteOrders = [];
        emit();
      }
    );
  } catch {
    emit();
  }

  const handleLocalEvent = (e: Event) => {
    const custom = e as CustomEvent<string>;
    if (!custom?.detail || custom.detail === uid) {
      emit();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(USER_ORDERS_UPDATED_EVENT, handleLocalEvent);
  }

  return () => {
    active = false;
    try {
      unsubSnap();
      if (typeof window !== 'undefined') {
        window.removeEventListener(USER_ORDERS_UPDATED_EVENT, handleLocalEvent);
      }
    } catch {
      // Ignore cleanup issues
    }
  };
}
