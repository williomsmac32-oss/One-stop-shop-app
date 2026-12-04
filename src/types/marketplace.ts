import { MARKETPLACE_ASSETS } from '../assets/marketplaceAssets';

export type UserRole = 'buyer' | 'seller' | 'admin';

export type SellerStatus = 'pending' | 'approved' | 'rejected' | 'suspended';

export type SellerApplicationStatus =
  | 'awaiting_email_verification'
  | 'awaiting_payment'
  | 'pending_verification'
  | 'approved'
  | 'rejected';

export type SellerPaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export type SellerSubscriptionStatus =
  | 'inactive'
  | 'pending'
  | 'active'
  | 'expired'
  | 'suspended';

export type RenewalPaymentStatus =
  | 'none'
  | 'pending'
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export type SubscriptionPaymentType = 'initial' | 'renewal';

export const SELLER_REGISTRATION_FEE_NGN = 2000;
export const SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN = 2000;

export const DEFAULT_OPAY_BANK_NAME = 'OPay';
export const DEFAULT_OPAY_ACCOUNT_NAME = 'OMONIGHO OKWEDE';
export const DEFAULT_OPAY_ACCOUNT_NUMBER = '07071180485';
export const DEFAULT_OPAY_PAYMENT_INSTRUCTIONS =
  'Transfer exactly ₦2,000 to the OPay account above, then tap "I\'ve Paid" to submit your payment reference for administrator verification.';

export type ProductStatus = 'pending' | 'approved' | 'rejected' | 'live';

export type ProductAvailability = 'in_stock' | 'limited' | 'out_of_stock';

export type ProductCondition = 'Brand New' | 'Fairly Used' | 'Used' | 'Refurbished';

export type CurrencyCode = 'NGN' | 'USD' | 'GBP' | 'EUR' | 'CAD' | 'GHS';

export interface University {
  id: string;
  code: string;
  name: string;
  city: string;
  isVerified: boolean;
  isActive: boolean;
  sortOrder: number;
}

export interface ProductSpecifications {
  usageAge?: string;
  disclosedDefects?: string;
  includedAccessories?: string;
  warrantyInfo?: string;
  deliveryInfo?: string;
}

export interface BuyerProtectionConfig {
  title: string;
  summary: string;
  guidelines: string[];
  disclaimer: string;
}

export interface SellerReview {
  id: string;
  sellerId: string;
  productId: string;
  productName: string;
  buyerId: string;
  buyerName: string;
  purchaseConfirmationId: string;
  rating: number; // 1 to 5
  comment: string;
  status: 'visible' | 'hidden';
  createdAt: string;
}

export interface PurchaseConfirmation {
  id: string;
  productId: string;
  productName: string;
  sellerId: string;
  storeName: string;
  buyerId: string;
  buyerName: string;
  buyerNote: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ListingReport {
  id: string;
  productId: string;
  productName: string;
  sellerId: string;
  reporterId?: string;
  reporterName: string;
  reason: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface NewsCategory {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface CampusGistPost {
  id: string;
  authorDesk: string;
  content: string;
  categoryId: string;
  categoryName: string;
  bannerImageUrl?: string;
  pinnedToTop: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GistSubmission {
  id: string;
  authorName: string;
  campusCode?: string;
  categoryName: string;
  title?: string;
  content: string;
  imageUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  reviewedAt?: string;
}

export interface LegalPoliciesConfig {
  privacyPolicy: string;
  termsOfService: string;
  registrationFeeOverride?: number;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  username?: string;
  email: string;
  photoURL?: string;
  country?: string;
  currency?: CurrencyCode;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserBuyerProfile {
  uid: string;
  username: string;
  email: string;
  photoURL?: string;
  country?: string;
  currency?: CurrencyCode;
  status: 'Active Buyer' | 'Verified';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserOrderRecord {
  id: string;
  productId: string;
  productName: string;
  price: string;
  numericPrice?: number;
  currency?: CurrencyCode;
  imageUrl?: string;
  whatsappNumber?: string;
  createdAt?: unknown;
  createdAtMs: number;
}

export interface SellerProfile {
  uid: string;
  storeName: string;
  ownerFullName?: string;
  email?: string;
  phoneNumber?: string;
  universityId?: string;
  universityCode?: string;
  universityName?: string;
  businessDescription?: string;
  whatsappNumber: string;
  location: string;
  logoUrl?: string;
  profilePhotoUrl?: string;
  studentIdCardUrl?: string;
  emailVerified?: boolean;
  status: SellerStatus;
  sellerApplicationStatus?: SellerApplicationStatus;
  paymentStatus?: SellerPaymentStatus;
  paymentReference?: string;
  subscriptionStatus?: SellerSubscriptionStatus;
  subscriptionStartDate?: unknown;
  subscriptionExpiryDate?: unknown;
  lastRenewalDate?: unknown;
  renewalPaymentStatus?: RenewalPaymentStatus;
  renewalClaimSubmittedAt?: unknown;
  renewalRejectionReason?: string;
  lastPaymentRecordId?: string;
  registrationFeeAmount?: number;
  paymentClaimSubmittedAt?: unknown;
  verifiedByAdminUid?: string;
  verifiedAt?: unknown;
  approvalNotificationDismissed?: boolean;
  rejectionReason?: string;
  isSample?: boolean;
  isDemoContact?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SellerApplicationRecord {
  sellerUid: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl: string;
  profilePhotoUrl: string;
  description?: string;
  storeName: string;
  universityId: string;
  universityCode: string;
  universityName: string;
  whatsappNumber: string;
  location: string;
  emailVerified: boolean;
  emailVerifiedAt?: unknown;
  emailVerificationProof?: string;
  sellerApplicationStatus: SellerApplicationStatus;
  paymentStatus: SellerPaymentStatus;
  paymentReference?: string;
  rejectionReason?: string;
  submittedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SellerPaymentClaim {
  sellerUid: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl?: string;
  profilePhotoUrl?: string;
  universityId: string;
  universityCode: string;
  universityName: string;
  storeName: string;
  businessDescription: string;
  whatsappNumber: string;
  location: string;
  amount: number;
  currency: 'NGN';
  paymentType?: SubscriptionPaymentType;
  paymentRecordId?: string;
  paymentReference?: string;
  paymentStatus: SellerPaymentStatus;
  sellerApplicationStatus: SellerApplicationStatus;
  previousExpiryDate?: unknown;
  approvedStartDate?: unknown;
  approvedExpiryDate?: unknown;
  submittedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
  verifiedByAdminUid?: string;
  verifiedAt?: unknown;
  rejectionReason?: string;
}

export interface SubscriptionPaymentRecord {
  id: string;
  sellerUid: string;
  storeName: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl?: string;
  profilePhotoUrl?: string;
  whatsappNumber: string;
  universityId?: string;
  universityCode?: string;
  universityName?: string;
  paymentType: SubscriptionPaymentType;
  paymentReference?: string;
  amount: number;
  currency: 'NGN';
  paymentStatus: 'pending' | 'pending_verification' | 'verified' | 'rejected';
  submittedAt?: unknown;
  previousExpiryDate?: unknown;
  approvedStartDate?: unknown;
  approvedExpiryDate?: unknown;
  verifiedByAdminUid?: string;
  verifiedAt?: unknown;
  rejectionReason?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AdminNotificationStatus =
  | 'pending_verification'
  | 'verified'
  | 'rejected';

export interface AdminNotification {
  id: string;
  type: 'seller_payment_claim' | 'seller_renewal_claim';
  sellerUid: string;
  sellerFullName: string;
  email: string;
  phoneNumber: string;
  studentId: string;
  profilePhotoUrl: string;
  studentIdCardUrl?: string;
  description?: string;
  storeName: string;
  universityCode?: string;
  universityName?: string;
  whatsappNumber?: string;
  amountClaimed: number;
  currency: 'NGN';
  paymentReference: string;
  paymentRecordId: string;
  paymentStatus: AdminNotificationStatus;
  sellerApplicationStatus: SellerApplicationStatus;
  isRead: boolean;
  reviewedPending?: boolean;
  reviewedByAdminUid?: string;
  reviewedAt?: unknown;
  rejectionReason?: string;
  submittedAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SellerNotification {
  id: string;
  sellerUid: string;
  type: 'payment_verified' | 'payment_rejected' | 'renewal_verified' | 'renewal_rejected';
  title: string;
  message: string;
  paymentReference?: string;
  isRead: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Product {
  id: string;
  sellerId: string;
  sellerName?: string;
  storeName: string;
  sellerWhatsapp: string;
  name: string;
  description: string;
  price: number;
  originalPrice?: number;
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
  status: ProductStatus;
  rejectionReason?: string;
  featured: boolean;
  popularityScore: number;
  isSample?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  iconName: string;
  imageUrl?: string;
  description?: string;
  sortOrder: number;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StoreBanner {
  id: string;
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  imageUrl?: string;
  isActive: boolean;
  createdAt?: string | number;
}

export interface PlatformSettings {
  id: string;
  heroTitle: string;
  heroSubtitle: string;
  heroCtaLabel: string;
  heroImageUrl?: string;
  promoBannerText?: string;
  promoBannerActive: boolean;
  banners?: StoreBanner[];
  sellerRegistrationFee?: number;
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  paymentInstructions?: string;
  companyWhatsappNumber?: string;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  adminId: string;
  adminEmail: string;
  action: string;
  targetType: 'seller' | 'product' | 'category' | 'banner' | 'user' | 'system' | 'payment' | 'settings';
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface SplashScreenItem {
  id: 'screen1' | 'screen2' | 'screen3';
  text: string;
  imageUrl: string;
}

export interface SplashScreensConfig {
  id: 'splashScreens';
  screens: SplashScreenItem[];
  updatedAt?: unknown;
}

export type AppScreen =
  | 'buyer-home'
  | 'buyer-categories'
  | 'buyer-favorites'
  | 'buyer-account'
  | 'product-detail'
  | 'admin-console';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const PRIMARY_ADMIN_EMAIL = 'maclaurinandrew@gmail.com';

export const DEFAULT_CATEGORIES: Omit<Category, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'phones',
    name: 'Phones',
    slug: 'phones',
    iconName: 'Smartphone',
    imageUrl: MARKETPLACE_ASSETS.samplePhone,
    description: 'Flagship smartphones, dual-SIM devices & accessories',
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'laptops',
    name: 'Laptops',
    slug: 'laptops',
    iconName: 'Laptop',
    imageUrl: MARKETPLACE_ASSETS.sampleLaptop,
    description: 'Business workstations, ultrabooks & notebooks',
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'electronics',
    name: 'Electronics',
    slug: 'electronics',
    iconName: 'Headphones',
    imageUrl: MARKETPLACE_ASSETS.sampleElectronics,
    description: 'Smart TVs, wireless audio, soundbars & headphones',
    sortOrder: 3,
    isActive: true,
  },
  {
    id: 'fashion',
    name: 'Fashion',
    slug: 'fashion',
    iconName: 'Shirt',
    imageUrl: MARKETPLACE_ASSETS.sampleFashion,
    description: 'Contemporary menswear, womenswear & traditional attire',
    sortOrder: 4,
    isActive: true,
  },
  {
    id: 'shoes',
    name: 'Shoes',
    slug: 'shoes',
    iconName: 'Footprints',
    imageUrl: MARKETPLACE_ASSETS.sampleSneakers,
    description: 'Sneakers, leather dress shoes, heels & running footwear',
    sortOrder: 5,
    isActive: true,
  },
  {
    id: 'furniture',
    name: 'Furniture',
    slug: 'furniture',
    iconName: 'Armchair',
    imageUrl: MARKETPLACE_ASSETS.sampleChair,
    description: 'Sofas, ergonomic office chairs, dining sets & bed frames',
    sortOrder: 6,
    isActive: true,
  },
  {
    id: 'home-living',
    name: 'Home and Living',
    slug: 'home-living',
    iconName: 'Home',
    imageUrl: MARKETPLACE_ASSETS.sampleHomeLiving,
    description: 'Wall mirrors, lighting, kitchen storage & home decor',
    sortOrder: 7,
    isActive: true,
  },
  {
    id: 'beauty',
    name: 'Beauty',
    slug: 'beauty',
    iconName: 'Sparkles',
    imageUrl: MARKETPLACE_ASSETS.sampleBeauty,
    description: 'Fragrances, skincare sets, grooming & styling tools',
    sortOrder: 8,
    isActive: true,
  },
  {
    id: 'sports',
    name: 'Sports',
    slug: 'sports',
    iconName: 'Dumbbell',
    imageUrl: MARKETPLACE_ASSETS.sampleSports,
    description: 'Football gear, gym dumbbells, jerseys & fitness wearables',
    sortOrder: 9,
    isActive: true,
  },
  {
    id: 'accessories',
    name: 'Accessories',
    slug: 'accessories',
    iconName: 'Watch',
    imageUrl: MARKETPLACE_ASSETS.sampleAccessories,
    description: 'Wristwatches, leather wallets, handbags & sunglasses',
    sortOrder: 10,
    isActive: true,
  },
  {
    id: 'appliances',
    name: 'Home Appliances',
    slug: 'home-appliances',
    iconName: 'Refrigerator',
    imageUrl: MARKETPLACE_ASSETS.sampleAppliances,
    description: 'Refrigerators, washing machines, ACs & kitchen appliances',
    sortOrder: 11,
    isActive: true,
  },
  {
    id: 'gaming',
    name: 'Gaming',
    slug: 'gaming',
    iconName: 'Gamepad2',
    imageUrl: MARKETPLACE_ASSETS.sampleGaming,
    description: 'Consoles, controllers, gaming monitors & headsets',
    sortOrder: 12,
    isActive: true,
  },
];
