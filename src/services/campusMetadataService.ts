import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
} from '../lib/firebase';
import type {
  BuyerProtectionConfig,
  CampusGistPost,
  GistSubmission,
  LegalPoliciesConfig,
  ListingReport,
  NewsCategory,
  Product,
  ProductCondition,
  ProductSpecifications,
  PurchaseConfirmation,
  SellerProfile,
  SellerReview,
  University,
} from '../types/marketplace';
import { createSafeId } from '../utils/formatters';

const STORAGE_KEY = 'campus_market_extensions_v1';
const CHANGE_EVENT = 'campus_market_extensions_changed';

export const DEFAULT_UNIVERSITIES: University[] = [];

export const DEFAULT_BUYER_PROTECTION: BuyerProtectionConfig = {
  title: 'Buyer Protection & Shopping Safety',
  summary:
    'Shop safely and communicate directly with ONE STOP SHOP before making payment or arranging delivery.',
  guidelines: [
    'Inspect the item thoroughly upon delivery or pickup before completing payment.',
    'Confirm order details, specifications, and delivery arrangements directly via WhatsApp or phone.',
    'Agree clearly on delivery, pickup, or return terms beforehand.',
    'Report any inaccurate or suspicious product details directly to store support.',
    'Returns, refunds, or exchanges follow the store terms agreed prior to payment.',
  ],
  disclaimer:
    'Note: Payments and order handovers are arranged directly with the store owner outside this app.',
};

export interface ProductCampusExtension {
  universityId: string;
  condition: ProductCondition;
  specifications?: ProductSpecifications;
}

export interface SellerCampusExtension {
  universityId?: string;
  ownerFullName?: string;
  campusLocation?: string;
}

export const DEFAULT_NEWS_CATEGORIES: NewsCategory[] = [
  { id: 'store-news', name: 'Store News', slug: 'store-news', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'announcements', name: 'Announcements', slug: 'announcements', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'shopping-tips', name: 'Shopping Tips', slug: 'shopping-tips', createdAt: '2026-01-01T00:00:00.000Z' },
  { id: 'events-deals', name: 'Events & Deals', slug: 'events-deals', createdAt: '2026-01-01T00:00:00.000Z' },
];

export const DEFAULT_DEMO_GIST_POSTS: CampusGistPost[] = [];

export const DEFAULT_DEMO_GIST_SUBMISSIONS: GistSubmission[] = [];

export const DEFAULT_LEGAL_POLICIES: LegalPoliciesConfig = {
  privacyPolicy:
    'ONE STOP SHOP respects customer privacy. Contact details are used strictly for order communication, delivery coordination, and account support.',
  termsOfService:
    'All customers agree to inspect items on delivery or pickup, confirm specifications prior to payment, and follow published store guidelines.',
  registrationFeeOverride: 2000,
};

export interface CampusExtensionsStore {
  universities: University[];
  buyerProtection: BuyerProtectionConfig;
  productMeta: Record<string, ProductCampusExtension>;
  sellerMeta: Record<string, SellerCampusExtension>;
  purchaseConfirmations: PurchaseConfirmation[];
  reviews: SellerReview[];
  reports: ListingReport[];
  newsCategories: NewsCategory[];
  gistPosts: CampusGistPost[];
  deletedGistPostIds: string[];
  gistSubmissions: GistSubmission[];
  deletedSubmissionIds: string[];
  legalPolicies: LegalPoliciesConfig;
}

function getDefaultStore(): CampusExtensionsStore {
  return {
    universities: DEFAULT_UNIVERSITIES,
    buyerProtection: DEFAULT_BUYER_PROTECTION,
    productMeta: {},
    sellerMeta: {},
    purchaseConfirmations: [],
    reviews: [],
    reports: [],
    newsCategories: DEFAULT_NEWS_CATEGORIES,
    gistPosts: DEFAULT_DEMO_GIST_POSTS,
    deletedGistPostIds: [],
    gistSubmissions: DEFAULT_DEMO_GIST_SUBMISSIONS,
    deletedSubmissionIds: [],
    legalPolicies: DEFAULT_LEGAL_POLICIES,
  };
}

function toIsoString(value: unknown, fallback = ''): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (value && typeof value === 'object') {
    const maybe = value as { toDate?: () => Date; seconds?: number };
    if (typeof maybe.toDate === 'function') {
      return maybe.toDate().toISOString();
    }
    if (typeof maybe.seconds === 'number') {
      return new Date(maybe.seconds * 1000).toISOString();
    }
  }
  return fallback || new Date().toISOString();
}

function containsLegacySchoolCopy(text?: string): boolean {
  if (!text) return false;
  return /\b(fuo|ndu|bmu|fuotuoke|otuoke|bayelsa|student id|university|semester|campus gist|campus news|campus pickup)\b/i.test(
    text
  );
}

function mergeDemoPosts(
  storedPosts: CampusGistPost[] | undefined,
  deletedIds: string[]
): CampusGistPost[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, CampusGistPost>();
  for (const item of storedPosts || []) {
    if (
      item &&
      item.id &&
      !item.id.startsWith('demo_') &&
      !deletedSet.has(item.id) &&
      !containsLegacySchoolCopy(item.content) &&
      !containsLegacySchoolCopy(item.authorDesk)
    ) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => {
    if (a.pinnedToTop !== b.pinnedToTop) return a.pinnedToTop ? -1 : 1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
}

function mergeDemoSubmissions(
  storedSubs: GistSubmission[] | undefined,
  deletedIds: string[]
): GistSubmission[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, GistSubmission>();
  for (const item of storedSubs || []) {
    if (
      item &&
      item.id &&
      !item.id.startsWith('demo_') &&
      !deletedSet.has(item.id) &&
      !containsLegacySchoolCopy(item.content) &&
      !containsLegacySchoolCopy(item.title)
    ) {
      const { campusCode: _removed, ...rest } = item;
      void _removed;
      byId.set(item.id, rest);
    }
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : -1
  );
}

function readStore(): CampusExtensionsStore {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return getDefaultStore();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultStore();
    const parsed = JSON.parse(raw) as Partial<CampusExtensionsStore>;
    const rawNewsCategories =
      Array.isArray(parsed.newsCategories) && parsed.newsCategories.length > 0
        ? parsed.newsCategories.filter(
            (c) => c && c.id && c.name && !containsLegacySchoolCopy(c.name)
          )
        : [];
    const rawProtection = parsed.buyerProtection;
    const cleanProtection =
      rawProtection &&
      rawProtection.title &&
      !containsLegacySchoolCopy(rawProtection.title) &&
      !containsLegacySchoolCopy(rawProtection.summary)
        ? rawProtection
        : DEFAULT_BUYER_PROTECTION;
    const rawPolicies = parsed.legalPolicies;
    const cleanPolicies =
      rawPolicies &&
      (rawPolicies.privacyPolicy || rawPolicies.termsOfService) &&
      !containsLegacySchoolCopy(rawPolicies.privacyPolicy) &&
      !containsLegacySchoolCopy(rawPolicies.termsOfService)
        ? { ...DEFAULT_LEGAL_POLICIES, ...rawPolicies }
        : DEFAULT_LEGAL_POLICIES;

    const deletedGistPostIds = Array.isArray(parsed.deletedGistPostIds)
      ? parsed.deletedGistPostIds.filter((id): id is string => typeof id === 'string')
      : [];
    const deletedSubmissionIds = Array.isArray(parsed.deletedSubmissionIds)
      ? parsed.deletedSubmissionIds.filter((id): id is string => typeof id === 'string')
      : [];

    return {
      universities: [],
      buyerProtection: cleanProtection,
      productMeta: parsed.productMeta || {},
      sellerMeta: parsed.sellerMeta || {},
      purchaseConfirmations: Array.isArray(parsed.purchaseConfirmations)
        ? parsed.purchaseConfirmations
        : [],
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      newsCategories:
        rawNewsCategories.length > 0 ? rawNewsCategories : DEFAULT_NEWS_CATEGORIES,
      gistPosts: mergeDemoPosts(
        Array.isArray(parsed.gistPosts) ? parsed.gistPosts : [],
        deletedGistPostIds
      ),
      deletedGistPostIds,
      gistSubmissions: mergeDemoSubmissions(
        Array.isArray(parsed.gistSubmissions) ? parsed.gistSubmissions : [],
        deletedSubmissionIds
      ),
      deletedSubmissionIds,
      legalPolicies: cleanPolicies,
    };
  } catch {
    return getDefaultStore();
  }
}

let inMemoryStore: CampusExtensionsStore = readStore();

function writeStore(next: CampusExtensionsStore): void {
  inMemoryStore = next;
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  } catch {
    window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
  }
}

function updateCachedSlice(
  updater: (prev: CampusExtensionsStore) => CampusExtensionsStore
): void {
  const base = inMemoryStore || readStore();
  writeStore(updater(base));
}

export interface SubscribeCampusOptions {
  isAdmin?: boolean;
  buyerUid?: string | null;
}

export function subscribeCampusExtensions(
  onChange: (store: CampusExtensionsStore) => void,
  _options?: SubscribeCampusOptions
): () => void {
  void _options;
  onChange(readStore());

  const emitLatest = () => onChange(inMemoryStore || readStore());
  const storageHandler = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      inMemoryStore = readStore();
      emitLatest();
    }
  };

  if (typeof window !== 'undefined') {
    window.addEventListener(CHANGE_EVENT, emitLatest);
    window.addEventListener('storage', storageHandler);
  }

  const unsubs: Unsubscribe[] = [];

  // Only subscribe to Firestore documents explicitly permitted by firestore.rules
  // (platformSettings/{settingId} allows public get) so zero permission-denied errors occur.
  try {
    unsubs.push(
      onSnapshot(
        doc(db, 'platformSettings', 'buyerProtection'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as Partial<BuyerProtectionConfig>;
            const rawTitle = (raw.title || '').trim();
            const rawSummary = (raw.summary || '').trim();
            if (containsLegacySchoolCopy(rawTitle) || containsLegacySchoolCopy(rawSummary)) {
              return;
            }
            updateCachedSlice((prev) => ({
              ...prev,
              buyerProtection: {
                title: rawTitle || DEFAULT_BUYER_PROTECTION.title,
                summary: rawSummary || DEFAULT_BUYER_PROTECTION.summary,
                guidelines:
                  Array.isArray(raw.guidelines) && raw.guidelines.length > 0
                    ? raw.guidelines.filter((g) => !containsLegacySchoolCopy(g))
                    : DEFAULT_BUYER_PROTECTION.guidelines,
                disclaimer:
                  (raw.disclaimer || '').trim() || DEFAULT_BUYER_PROTECTION.disclaimer,
              },
            }));
          }
        },
        () => {
          // Keep defaults gracefully
        }
      ),
      onSnapshot(
        doc(db, 'platformSettings', 'legalPolicies'),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data() as Partial<LegalPoliciesConfig>;
            updateCachedSlice((prev) => ({
              ...prev,
              legalPolicies: {
                privacyPolicy:
                  typeof raw.privacyPolicy === 'string' &&
                  !containsLegacySchoolCopy(raw.privacyPolicy)
                    ? raw.privacyPolicy
                    : prev.legalPolicies.privacyPolicy,
                termsOfService:
                  typeof raw.termsOfService === 'string' &&
                  !containsLegacySchoolCopy(raw.termsOfService)
                    ? raw.termsOfService
                    : prev.legalPolicies.termsOfService,
                registrationFeeOverride:
                  typeof raw.registrationFeeOverride === 'number'
                    ? raw.registrationFeeOverride
                    : prev.legalPolicies.registrationFeeOverride,
                updatedAt: toIsoString(raw.updatedAt),
              },
            }));
          }
        },
        () => {
          // Keep defaults gracefully
        }
      )
    );
  } catch {
    // Graceful offline fallback
  }

  return () => {
    unsubs.forEach((fn) => fn());
    if (typeof window !== 'undefined') {
      window.removeEventListener(CHANGE_EVENT, emitLatest);
      window.removeEventListener('storage', storageHandler);
    }
  };
}

export function getCampusExtensionsSnapshot(): CampusExtensionsStore {
  return inMemoryStore || readStore();
}

export function getVerifiedActiveUniversities(
  _store: CampusExtensionsStore = getCampusExtensionsSnapshot()
): University[] {
  void _store;
  return [];
}

export async function upsertUniversity(
  _input: Omit<University, 'id' | 'sortOrder'> & { id?: string }
): Promise<void> {
  void _input;
}

export async function deleteUniversity(_universityId: string): Promise<void> {
  void _universityId;
}

// ============================================================================
// Buyer Protection Configuration (Admin-Configurable)
// ============================================================================

export async function updateBuyerProtectionConfig(
  config: BuyerProtectionConfig
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const normalized: BuyerProtectionConfig = {
    title: config.title.trim().slice(0, 120) || DEFAULT_BUYER_PROTECTION.title,
    summary: config.summary.trim().slice(0, 500) || DEFAULT_BUYER_PROTECTION.summary,
    guidelines: config.guidelines
      .map((g) => g.trim().slice(0, 300))
      .filter(Boolean)
      .slice(0, 20),
    disclaimer:
      config.disclaimer.trim().slice(0, 500) || DEFAULT_BUYER_PROTECTION.disclaimer,
  };
  writeStore({
    ...store,
    buyerProtection: normalized,
  });

  if (auth.currentUser) {
    try {
      await setDoc(
        doc(db, 'platformSettings', 'buyerProtection'),
        {
          id: 'buyerProtection',
          ...normalized,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch {
      // Local store updated cleanly
    }
  }
}

// ============================================================================
// Product & Seller Metadata Enrichment
// ============================================================================

export function saveProductCampusExtension(
  productId: string,
  ext: ProductCampusExtension
): void {
  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    productMeta: {
      ...store.productMeta,
      [productId]: ext,
    },
  });
}

export function saveSellerCampusExtension(
  sellerId: string,
  ext: SellerCampusExtension
): void {
  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    sellerMeta: {
      ...store.sellerMeta,
      [sellerId]: {
        ...(store.sellerMeta[sellerId] || {}),
        ...ext,
      },
    },
  });
}

function inferShowcaseCondition(product: Product): ProductCondition {
  if (product.id.endsWith('3') || product.id.endsWith('6') || product.id.endsWith('9')) {
    return 'Fairly Used';
  }
  return 'Brand New';
}

export function hydrateProductWithCampusMetadata(
  product: Product,
  store: CampusExtensionsStore = getCampusExtensionsSnapshot()
): Product {
  const prodExt = store.productMeta[product.id];

  const condition: ProductCondition | undefined =
    product.condition ||
    prodExt?.condition ||
    (product.isSample ? inferShowcaseCondition(product) : undefined);

  return {
    ...product,
    universityId: undefined,
    universityCode: undefined,
    universityName: undefined,
    condition,
    specifications: product.specifications || prodExt?.specifications,
  };
}

export function hydrateSellerWithCampusMetadata(
  seller: SellerProfile | null,
  store: CampusExtensionsStore = getCampusExtensionsSnapshot()
): SellerProfile | null {
  if (!seller) return null;
  const sellerExt = store.sellerMeta[seller.uid];

  return {
    ...seller,
    ownerFullName: seller.ownerFullName || sellerExt?.ownerFullName,
    universityId: undefined,
    universityCode: undefined,
    universityName: undefined,
    location: seller.location || sellerExt?.campusLocation || '',
  };
}

// ============================================================================
// Customer Reviews & Purchase Confirmations (Local Persisted Store)
// ============================================================================

export function getSellerRatingSummary(
  sellerId: string,
  store: CampusExtensionsStore = getCampusExtensionsSnapshot()
): { averageRating: number; reviewCount: number; reviews: SellerReview[] } {
  const sellerReviews = store.reviews
    .filter((r) => r.sellerId === sellerId && r.status === 'visible')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  if (sellerReviews.length === 0) {
    return { averageRating: 0, reviewCount: 0, reviews: [] };
  }

  const sum = sellerReviews.reduce((acc, r) => acc + r.rating, 0);
  return {
    averageRating: Number((sum / sellerReviews.length).toFixed(1)),
    reviewCount: sellerReviews.length,
    reviews: sellerReviews,
  };
}

export async function requestPurchaseConfirmation(input: {
  productId: string;
  productName: string;
  sellerId: string;
  storeName: string;
  buyerId: string;
  buyerName: string;
  buyerNote: string;
}): Promise<PurchaseConfirmation> {
  if (input.buyerId === input.sellerId) {
    throw new Error(
      'You cannot submit purchase confirmations or reviews for your own listings.'
    );
  }

  const store = getCampusExtensionsSnapshot();
  const existingOpen = store.purchaseConfirmations.find(
    (pc) =>
      pc.buyerId === input.buyerId &&
      pc.productId === input.productId &&
      (pc.status === 'pending' || (pc.status === 'approved' && !pc.reviewId))
  );
  if (existingOpen) {
    throw new Error(
      existingOpen.status === 'pending'
        ? 'You already have a pending purchase confirmation for this product awaiting approval.'
        : 'Your purchase is already confirmed. You can submit your review below.'
    );
  }

  const now = new Date().toISOString();
  const id = createSafeId('pc');
  const record: PurchaseConfirmation = {
    id,
    productId: input.productId.trim().slice(0, 128),
    productName: input.productName.trim().slice(0, 140),
    sellerId: input.sellerId.trim().slice(0, 128),
    storeName: input.storeName.trim().slice(0, 100),
    buyerId: input.buyerId.trim().slice(0, 128),
    buyerName: input.buyerName.trim().slice(0, 120),
    buyerNote: input.buyerNote.trim().slice(0, 400),
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  writeStore({
    ...store,
    purchaseConfirmations: [record, ...store.purchaseConfirmations],
  });
  return record;
}

export async function moderatePurchaseConfirmation(
  confirmationId: string,
  status: 'approved' | 'rejected'
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const now = new Date().toISOString();
  writeStore({
    ...store,
    purchaseConfirmations: store.purchaseConfirmations.map((pc) =>
      pc.id === confirmationId ? { ...pc, status, updatedAt: now } : pc
    ),
  });
}

export async function submitSellerReview(input: {
  purchaseConfirmationId: string;
  buyerId: string;
  buyerName: string;
  rating: number;
  comment: string;
}): Promise<SellerReview> {
  const store = getCampusExtensionsSnapshot();
  const pc = store.purchaseConfirmations.find(
    (item) => item.id === input.purchaseConfirmationId
  );
  if (!pc) {
    throw new Error('Purchase confirmation record not found.');
  }
  if (pc.buyerId !== input.buyerId) {
    throw new Error('You can only review purchases belonging to your account.');
  }
  if (pc.sellerId === input.buyerId) {
    throw new Error('You are not permitted to review your own listings.');
  }
  if (pc.status !== 'approved') {
    throw new Error(
      'Reviews are enabled only after an administrator approves your purchase confirmation.'
    );
  }
  if (pc.reviewId) {
    throw new Error('Only one review is permitted per completed purchase.');
  }

  const cleanRating = Math.min(5, Math.max(1, Math.round(input.rating)));
  const cleanComment = input.comment.trim().slice(0, 600);
  if (cleanComment.length < 5) {
    throw new Error(
      'Please write at least 5 characters describing your experience.'
    );
  }

  const reviewId = createSafeId('rev');
  const review: SellerReview = {
    id: reviewId,
    sellerId: pc.sellerId,
    productId: pc.productId,
    productName: pc.productName,
    buyerId: input.buyerId,
    buyerName: input.buyerName.trim().slice(0, 120),
    purchaseConfirmationId: pc.id,
    rating: cleanRating,
    comment: cleanComment,
    status: 'visible',
    createdAt: new Date().toISOString(),
  };

  writeStore({
    ...store,
    reviews: [review, ...store.reviews],
    purchaseConfirmations: store.purchaseConfirmations.map((item) =>
      item.id === pc.id ? { ...item, reviewId } : item
    ),
  });

  return review;
}

export async function moderateReviewStatus(
  reviewId: string,
  status: 'visible' | 'hidden' | 'delete'
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  if (status === 'delete') {
    writeStore({
      ...store,
      reviews: store.reviews.filter((r) => r.id !== reviewId),
    });
    return;
  }
  writeStore({
    ...store,
    reviews: store.reviews.map((r) =>
      r.id === reviewId ? { ...r, status } : r
    ),
  });
}

// ============================================================================
// Listing Reports (Buyer Safety Reporting to Admin)
// ============================================================================

export async function submitListingReport(input: {
  productId: string;
  productName: string;
  sellerId: string;
  reporterId?: string;
  reporterName: string;
  reason: string;
}): Promise<ListingReport> {
  const reportId = createSafeId('rep');
  const reporterId = input.reporterId || auth.currentUser?.uid || '';
  const report: ListingReport = {
    id: reportId,
    productId: input.productId.trim().slice(0, 128),
    productName: input.productName.trim().slice(0, 140),
    sellerId: input.sellerId.trim().slice(0, 128),
    ...(reporterId ? { reporterId } : {}),
    reporterName: (input.reporterName.trim() || 'Store Customer').slice(0, 120),
    reason: input.reason.trim().slice(0, 500),
    status: 'open',
    createdAt: new Date().toISOString(),
  };

  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    reports: [report, ...store.reports],
  });
  return report;
}

export async function resolveListingReport(reportId: string): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    reports: store.reports.map((r) =>
      r.id === reportId ? { ...r, status: 'resolved' } : r
    ),
  });
}

// ============================================================================
// Store News Manager, News Categories, Submissions & Legal Policies (Full CRUD)
// ============================================================================

function toSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export async function upsertNewsCategory(input: {
  id?: string;
  name: string;
}): Promise<NewsCategory> {
  const cleanName = input.name.trim().slice(0, 60);
  if (!cleanName) {
    throw new Error('News category name is required.');
  }
  const slug = toSlug(cleanName) || createSafeId('ncat');
  const id = input.id || slug;
  const now = new Date().toISOString();
  const store = getCampusExtensionsSnapshot();
  const existing = store.newsCategories.find((c) => c.id === id);

  const nextCategory: NewsCategory = {
    id,
    name: cleanName,
    slug,
    createdAt: existing?.createdAt || now,
  };

  const nextList = existing
    ? store.newsCategories.map((c) => (c.id === id ? nextCategory : c))
    : [...store.newsCategories, nextCategory];

  writeStore({ ...store, newsCategories: nextList });
  return nextCategory;
}

export async function deleteNewsCategory(categoryId: string): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    newsCategories: store.newsCategories.filter((c) => c.id !== categoryId),
  });
}

export async function publishCampusGistPost(input: {
  authorDesk: string;
  content: string;
  categoryId: string;
  categoryName: string;
  bannerImageUrl?: string;
  pinnedToTop: boolean;
}): Promise<CampusGistPost> {
  const content = input.content.trim().slice(0, 5000);
  if (!content) {
    throw new Error('Article content is required before publishing.');
  }
  const authorDesk = input.authorDesk.trim().slice(0, 100) || 'Store Editorial Desk';
  const now = new Date().toISOString();
  const id = createSafeId('gist');
  const post: CampusGistPost = {
    id,
    authorDesk,
    content,
    categoryId: input.categoryId || 'store-news',
    categoryName: input.categoryName || 'Store News',
    ...(input.bannerImageUrl?.trim()
      ? { bannerImageUrl: input.bannerImageUrl.trim() }
      : {}),
    pinnedToTop: Boolean(input.pinnedToTop),
    createdAt: now,
    updatedAt: now,
  };

  const store = getCampusExtensionsSnapshot();
  const nextPosts = [post, ...store.gistPosts].sort((a, b) => {
    if (a.pinnedToTop !== b.pinnedToTop) return a.pinnedToTop ? -1 : 1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  writeStore({
    ...store,
    deletedGistPostIds: store.deletedGistPostIds.filter((dId) => dId !== id),
    gistPosts: nextPosts,
  });

  return post;
}

export async function updateCampusGistPost(
  postId: string,
  updates: {
    authorDesk: string;
    content: string;
    categoryId: string;
    categoryName: string;
    bannerImageUrl?: string;
    pinnedToTop: boolean;
  }
): Promise<void> {
  const content = updates.content.trim().slice(0, 5000);
  if (!content) {
    throw new Error('Article content is required.');
  }
  const authorDesk = updates.authorDesk.trim().slice(0, 100) || 'Store Editorial Desk';
  const now = new Date().toISOString();
  const store = getCampusExtensionsSnapshot();

  const nextPosts = store.gistPosts
    .map((p) => {
      if (p.id !== postId) return p;
      const cleanBanner = updates.bannerImageUrl?.trim();
      return {
        ...p,
        authorDesk,
        content,
        categoryId: updates.categoryId || p.categoryId,
        categoryName: updates.categoryName || p.categoryName,
        bannerImageUrl: cleanBanner || undefined,
        pinnedToTop: Boolean(updates.pinnedToTop),
        updatedAt: now,
      };
    })
    .sort((a, b) => {
      if (a.pinnedToTop !== b.pinnedToTop) return a.pinnedToTop ? -1 : 1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });

  writeStore({ ...store, gistPosts: nextPosts });
}

export async function togglePinCampusGistPost(
  postId: string,
  pinnedToTop: boolean
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const now = new Date().toISOString();
  const nextPosts = store.gistPosts
    .map((p) => (p.id === postId ? { ...p, pinnedToTop, updatedAt: now } : p))
    .sort((a, b) => {
      if (a.pinnedToTop !== b.pinnedToTop) return a.pinnedToTop ? -1 : 1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
  writeStore({ ...store, gistPosts: nextPosts });
}

export async function deleteCampusGistPost(postId: string): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const nextDeleted = store.deletedGistPostIds.includes(postId)
    ? store.deletedGistPostIds
    : [...store.deletedGistPostIds, postId];
  writeStore({
    ...store,
    deletedGistPostIds: nextDeleted,
    gistPosts: store.gistPosts.filter((p) => p.id !== postId),
  });
}

export async function createGistSubmission(input: {
  authorName: string;
  categoryName: string;
  title?: string;
  content: string;
  imageUrl?: string;
  status?: GistSubmission['status'];
}): Promise<GistSubmission> {
  const cleanContent = input.content.trim().slice(0, 4000);
  if (!cleanContent) {
    throw new Error('Submission message content is required.');
  }
  const id = createSafeId('gsub');
  const now = new Date().toISOString();
  const submission: GistSubmission = {
    id,
    authorName: input.authorName.trim().slice(0, 100) || 'Customer',
    categoryName: input.categoryName.trim().slice(0, 60) || 'Announcements',
    ...(input.title?.trim() ? { title: input.title.trim().slice(0, 140) } : {}),
    content: cleanContent,
    ...(input.imageUrl?.trim() ? { imageUrl: input.imageUrl.trim() } : {}),
    status: input.status || 'pending',
    createdAt: now,
    ...(input.status && input.status !== 'pending' ? { reviewedAt: now } : {}),
  };

  const store = getCampusExtensionsSnapshot();
  writeStore({
    ...store,
    deletedSubmissionIds: store.deletedSubmissionIds.filter((dId) => dId !== id),
    gistSubmissions: [submission, ...store.gistSubmissions],
  });

  return submission;
}

export async function updateGistSubmission(
  submissionId: string,
  updates: {
    authorName: string;
    categoryName: string;
    title?: string;
    content: string;
    imageUrl?: string;
    status?: GistSubmission['status'];
  }
): Promise<void> {
  const cleanContent = updates.content.trim().slice(0, 4000);
  if (!cleanContent) {
    throw new Error('Submission message content is required.');
  }
  const store = getCampusExtensionsSnapshot();
  const now = new Date().toISOString();
  writeStore({
    ...store,
    gistSubmissions: store.gistSubmissions.map((s) => {
      if (s.id !== submissionId) return s;
      const nextStatus = updates.status || s.status;
      return {
        ...s,
        authorName: updates.authorName.trim().slice(0, 100) || 'Customer',
        categoryName: updates.categoryName.trim().slice(0, 60) || s.categoryName,
        title: updates.title?.trim() ? updates.title.trim().slice(0, 140) : undefined,
        content: cleanContent,
        imageUrl: updates.imageUrl?.trim() || undefined,
        status: nextStatus,
        reviewedAt: nextStatus !== 'pending' ? s.reviewedAt || now : undefined,
      };
    }),
  });
}

export async function moderateGistSubmission(
  submissionId: string,
  action: 'approved' | 'rejected' | 'delete'
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const target = store.gistSubmissions.find((s) => s.id === submissionId);

  if (action === 'delete') {
    const nextDeleted = store.deletedSubmissionIds.includes(submissionId)
      ? store.deletedSubmissionIds
      : [...store.deletedSubmissionIds, submissionId];
    writeStore({
      ...store,
      deletedSubmissionIds: nextDeleted,
      gistSubmissions: store.gistSubmissions.filter((s) => s.id !== submissionId),
    });
    return;
  }

  const now = new Date().toISOString();
  writeStore({
    ...store,
    gistSubmissions: store.gistSubmissions.map((s) =>
      s.id === submissionId ? { ...s, status: action, reviewedAt: now } : s
    ),
  });

  if (action === 'approved' && target) {
    const matchedCat = store.newsCategories.find(
      (c) => c.name.toLowerCase() === target.categoryName.toLowerCase()
    );
    await publishCampusGistPost({
      authorDesk: target.authorName,
      content: target.title ? `${target.title}\n\n${target.content}` : target.content,
      categoryId: matchedCat?.id || 'announcements',
      categoryName: matchedCat?.name || target.categoryName || 'Announcements',
      bannerImageUrl: target.imageUrl,
      pinnedToTop: false,
    });
  }
}

export async function updateLegalPoliciesConfig(
  config: LegalPoliciesConfig
): Promise<void> {
  const store = getCampusExtensionsSnapshot();
  const now = new Date().toISOString();
  const normalized: LegalPoliciesConfig = {
    privacyPolicy: config.privacyPolicy.trim(),
    termsOfService: config.termsOfService.trim(),
    registrationFeeOverride:
      typeof config.registrationFeeOverride === 'number' &&
      Number.isFinite(config.registrationFeeOverride) &&
      config.registrationFeeOverride >= 0
        ? config.registrationFeeOverride
        : store.legalPolicies.registrationFeeOverride ?? 2000,
    updatedAt: now,
  };

  writeStore({
    ...store,
    legalPolicies: normalized,
  });

  try {
    await setDoc(
      doc(db, 'platformSettings', 'legalPolicies'),
      {
        id: 'legalPolicies',
        ...normalized,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Local cache updated cleanly
  }
}
