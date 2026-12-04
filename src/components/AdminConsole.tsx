import React, { useEffect, useMemo, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiClient';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Package,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  getCampusExtensionsSnapshot,
  subscribeCampusExtensions,
  updateLegalPoliciesConfig,
} from '../services/campusMetadataService';
import {
  DEFAULT_SPLASH_SCREENS,
  DEFAULT_STORE_WHATSAPP_NUMBER,
  adminAddCustomBanner,
  adminCreateDirectProduct,
  adminDeleteCategory,
  adminDeleteCustomBanner,
  adminDeleteProduct,
  adminModerateProduct,
  adminSeedDefaultCategories,
  adminUpdateAdminPassword,
  adminUpdateCustomBanner,
  adminUpdatePlatformSettings,
  adminUpdateSplashScreens,
  adminUpdateStoreWhatsAppNumber,
  adminUpsertCategory,
  subscribeAllProductsAdmin,
  subscribeSplashScreens,
  subscribeStoreWhatsAppNumber,
} from '../services/marketplaceService';
import { syncTrustedServerTime } from '../services/serverTimeService';
import { uploadProductImage } from '../services/storage';
import {
  type Category,
  type PlatformSettings,
  type Product,
  type ProductAvailability,
  type ProductCondition,
  type SplashScreenItem,
  type StoreBanner,
} from '../types/marketplace';
import {
  formatPrice,
  isValidSafeMediaUrl,
  sanitizeSafeImageUrl,
  validateAndNormalizeWhatsApp,
} from '../utils/formatters';
import { CampusMarketLogo, ProductImage } from './CampusMarketLogo';
import { CustomerDirectory } from './CustomerDirectory';
import { useToast } from './Toast';

export type AdminTab =
  | 'all-live-products'
  | 'add-new-product'
  | 'categories'
  | 'banners'
  | 'customers'
  | 'settings';

const VALID_ADMIN_TABS: ReadonlySet<AdminTab> = new Set<AdminTab>([
  'all-live-products',
  'add-new-product',
  'categories',
  'banners',
  'customers',
  'settings',
]);

export function parseAdminTab(value: string | null | undefined): AdminTab | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase() as AdminTab;
  return VALID_ADMIN_TABS.has(normalized) ? normalized : null;
}

interface AdminConsoleProps {
  categories: Category[];
  platformSettings: PlatformSettings;
  storeWhatsappNumber?: string;
  trustedNowMs?: number;
  initialTab?: AdminTab;
  onTabChange?: (tab: AdminTab) => void;
  onLockAdmin: () => void;
  onExitAdmin: () => void;
}

const CONDITION_OPTIONS: ProductCondition[] = [
  'Brand New',
  'Fairly Used',
  'Used',
  'Refurbished',
];

async function compressImageFileToDataUrl(
  file: File,
  maxWidth = 720,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error('Invalid image file.'));
        return;
      }
      const img = new window.Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  categories,
  platformSettings,
  storeWhatsappNumber = DEFAULT_STORE_WHATSAPP_NUMBER,
  initialTab = 'all-live-products',
  onTabChange,
  onLockAdmin,
  onExitAdmin,
}) => {
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<AdminTab>(
    () => parseAdminTab(initialTab) || 'all-live-products'
  );
  const [products, setProducts] = useState<Product[]>([]);
  const [campusStore, setCampusStore] = useState(() =>
    getCampusExtensionsSnapshot()
  );
  const [refreshing, setRefreshing] = useState(false);

  // Tab 1: All Live Products state
  const [liveProductSearch, setLiveProductSearch] = useState('');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editProdTitle, setEditProdTitle] = useState('');
  const [editProdPrice, setEditProdPrice] = useState('');
  const [editProdOriginalPrice, setEditProdOriginalPrice] = useState('');
  const [editProdCategoryId, setEditProdCategoryId] = useState('phones');
  const [editProdCondition, setEditProdCondition] = useState<ProductCondition>('Brand New');
  const [editProdStatus, setEditProdStatus] = useState<'live' | 'sold'>('live');
  const [editProdStock, setEditProdStock] = useState('1');
  const [editProdDescription, setEditProdDescription] = useState('');
  const [editProdImageUrl, setEditProdImageUrl] = useState('');
  const [uploadingEditProductImage, setUploadingEditProductImage] = useState(false);
  const [generatingEditDescription, setGeneratingEditDescription] = useState(false);
  const editProductImageFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: Add New Product state
  const availableCategories = useMemo(
    () => (Array.isArray(categories) ? categories : []).filter((c) => Boolean(c && c.id)),
    [categories]
  );
  const [newTitle, setNewTitle] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newOriginalPrice, setNewOriginalPrice] = useState('');
  const [newCategoryId, setNewCategoryId] = useState<string>(
    availableCategories[0]?.id || 'other'
  );
  const [newCondition, setNewCondition] = useState<ProductCondition>('Brand New');
  const [newDescription, setNewDescription] = useState('');
  const [newImageUrl, setNewImageUrl] = useState('');
  const [uploadingProductImage, setUploadingProductImage] = useState(false);
  const [generatingNewDescription, setGeneratingNewDescription] = useState(false);
  const productImageFileInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 3: Categories state
  const [newCatName, setNewCatName] = useState('');
  const [newCatImageUrl, setNewCatImageUrl] = useState('');
  const [uploadingCatImage, setUploadingCatImage] = useState(false);
  const catImageFileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [editingCategoryImageUrl, setEditingCategoryImageUrl] = useState('');
  const [uploadingEditCatImage, setUploadingEditCatImage] = useState(false);
  const editCatImageFileInputRef = useRef<HTMLInputElement | null>(null);

  const [newBannerTitle, setNewBannerTitle] = useState('');
  const [newBannerSubtitle, setNewBannerSubtitle] = useState('');
  const [newBannerImageUrl, setNewBannerImageUrl] = useState('');
  const [uploadingBannerImage, setUploadingBannerImage] = useState(false);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);
  const [editingBannerId, setEditingBannerId] = useState<string | null>(null);
  const [editBannerTitle, setEditBannerTitle] = useState('');
  const [editBannerSubtitle, setEditBannerSubtitle] = useState('');
  const [editBannerImageUrl, setEditBannerImageUrl] = useState('');

  const [promoText, setPromoText] = useState(platformSettings.promoBannerText || '');
  const [promoActive, setPromoActive] = useState(platformSettings.promoBannerActive);

  const [privacyPolicyText, setPrivacyPolicyText] = useState(
    campusStore.legalPolicies.privacyPolicy
  );
  const [termsOfServiceText, setTermsOfServiceText] = useState(
    campusStore.legalPolicies.termsOfService
  );

  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [updatingPassword, setUpdatingPassword] = useState(false);
  const [passwordFeedback, setPasswordFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [storeWhatsappInput, setStoreWhatsappInput] = useState(
    storeWhatsappNumber || DEFAULT_STORE_WHATSAPP_NUMBER
  );
  const [activeStoreWhatsapp, setActiveStoreWhatsapp] = useState(
    storeWhatsappNumber || DEFAULT_STORE_WHATSAPP_NUMBER
  );
  const [savingStoreWhatsapp, setSavingStoreWhatsapp] = useState(false);
  const [storeWhatsappFeedback, setStoreWhatsappFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [splashScreensDraft, setSplashScreensDraft] = useState<SplashScreenItem[]>(
    DEFAULT_SPLASH_SCREENS
  );
  const [savingSplashScreens, setSavingSplashScreens] = useState(false);
  const [uploadingSplashIndex, setUploadingSplashIndex] = useState<number | null>(null);
  const [splashFeedback, setSplashFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const splashFileInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setPromoText(platformSettings.promoBannerText || '');
    setPromoActive(platformSettings.promoBannerActive);
  }, [platformSettings]);

  useEffect(() => {
    if (
      availableCategories.length > 0 &&
      !availableCategories.some((c) => c.id === newCategoryId)
    ) {
      setNewCategoryId(availableCategories[0].id);
    } else if (availableCategories.length === 0 && newCategoryId !== 'other') {
      setNewCategoryId('other');
    }
  }, [availableCategories, newCategoryId]);

  useEffect(() => {
    return subscribeCampusExtensions(
      (store) => {
        setCampusStore(store);
        setPrivacyPolicyText(store.legalPolicies.privacyPolicy);
        setTermsOfServiceText(store.legalPolicies.termsOfService);
      },
      { isAdmin: true }
    );
  }, []);

  useEffect(() => {
    const normalized = parseAdminTab(initialTab);
    if (normalized) {
      setActiveTab(normalized);
    }
  }, [initialTab]);

  const handleSelectTab = (nextTab: AdminTab) => {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', nextTab);
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore history restrictions
    }
  };

  useEffect(() => {
    const syncTabFromUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const queryTab = parseAdminTab(params.get('tab'));
        const hashTab = parseAdminTab(window.location.hash.replace(/^#/, ''));
        const next = queryTab || hashTab;
        if (next) {
          setActiveTab(next);
          onTabChange?.(next);
        }
      } catch {
        // Ignore URL parse issues
      }
    };
    window.addEventListener('popstate', syncTabFromUrl);
    window.addEventListener('hashchange', syncTabFromUrl);
    return () => {
      window.removeEventListener('popstate', syncTabFromUrl);
      window.removeEventListener('hashchange', syncTabFromUrl);
    };
  }, [onTabChange]);

  useEffect(() => {
    const unsubProducts = subscribeAllProductsAdmin(setProducts);
    const unsubStoreWhatsapp = subscribeStoreWhatsAppNumber((num) => {
      setActiveStoreWhatsapp(num);
      setStoreWhatsappInput(num);
    });
    const unsubSplash = subscribeSplashScreens((nextScreens) => {
      setSplashScreensDraft(nextScreens);
    });
    return () => {
      unsubProducts();
      unsubStoreWhatsapp();
      unsubSplash();
    };
  }, []);

  const handleHeaderRefresh = async () => {
    setRefreshing(true);
    setFeedback(null);
    try {
      await syncTrustedServerTime();
      setCampusStore(getCampusExtensionsSnapshot());
      const msg = 'Admin dashboard data refreshed.';
      setFeedback({ type: 'success', text: msg });
      showToast(msg, 'info');
    } finally {
      window.setTimeout(() => setRefreshing(false), 350);
    }
  };

  // Filtered products for "All Live Products" tab — searches ONLY by Product Title or Category
  const allLiveCatalogProducts = useMemo(() => {
    const list = Array.isArray(products) ? products : [];
    const q = liveProductSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        (p?.name || '').toLowerCase().includes(q) ||
        (p?.categoryName || '').toLowerCase().includes(q)
    );
  }, [products, liveProductSearch]);

  const liveAvailableCount = useMemo(
    () =>
      (Array.isArray(products) ? products : []).filter(
        (p) =>
          (p?.status === 'approved' || p?.status === 'live') &&
          p?.availability !== 'out_of_stock'
      ).length,
    [products]
  );

  const productCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of Array.isArray(products) ? products : []) {
      const key = (p?.categoryId || 'other').trim().toLowerCase();
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, [products]);

  const uncategorizedProductCount = useMemo(() => {
    const activeIds = new Set(availableCategories.map((c) => c.id.toLowerCase()));
    return (Array.isArray(products) ? products : []).filter(
      (p) => !activeIds.has((p?.categoryId || '').trim().toLowerCase())
    ).length;
  }, [products, availableCategories]);

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: 'success', text: successMessage });
      showToast(successMessage, 'success');
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Administrative action failed.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleProductImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingProductImage(true);
    setFeedback(null);
    try {
      const uploadedUrl = await uploadProductImage(file);
      setNewImageUrl(uploadedUrl);
      const msg = 'Product image uploaded.';
      setFeedback({ type: 'success', text: msg });
      showToast(msg, 'success');
    } catch (err) {
      console.error('Product image upload error:', err);
      const msg =
        err instanceof Error ? err.message : 'Upload failed. Please try again.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setUploadingProductImage(false);
    }
  };

  const handleCatImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCatImage(true);
    setFeedback(null);
    try {
      const url = await uploadProductImage(file);
      setNewCatImageUrl(url);
      showToast('Category image uploaded!', 'success');
    } catch (err) {
      console.error('Category image upload error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'ImgBB image upload failed. Please try again or paste an image URL.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setUploadingCatImage(false);
    }
  };

  const handleEditCatImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingEditCatImage(true);
    setFeedback(null);
    try {
      const url = await uploadProductImage(file);
      setEditingCategoryImageUrl(url);
      showToast('Category image uploaded!', 'success');
    } catch (err) {
      console.error('Edit category image upload error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'ImgBB image upload failed. Please try again or paste an image URL.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setUploadingEditCatImage(false);
    }
  };

  const requestAiProductDescription = async (params: {
    title: string;
    currentDescription: string;
    imageUrl: string;
    categoryId: string;
    condition: ProductCondition;
  }): Promise<string> => {
    const trimmedTitle = params.title.trim();
    const trimmedImage = params.imageUrl.trim();
    if (!trimmedTitle && !trimmedImage) {
      throw new Error('Enter a product title or upload an image first.');
    }

    const matchedCategory = availableCategories.find((c) => c.id === params.categoryId);

    const response = await fetch(buildApiUrl('/api/ai/generate-product-description'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: trimmedTitle,
        currentDescription: params.currentDescription.trim(),
        imageUrl: trimmedImage,
        categoryName: matchedCategory?.name || '',
        condition: params.condition || 'Brand New',
      }),
    });

    const data = (await response.json().catch(() => ({}))) as {
      description?: string;
      error?: string;
    };

    if (!response.ok) {
      throw new Error(
        data.error || 'Unable to generate description with AI. Please try again.'
      );
    }

    const cleaned = String(data.description ?? '').trim();
    if (!cleaned) {
      throw new Error('AI could not generate a description. Please try again.');
    }

    return cleaned;
  };

  const handleGenerateNewDescription = async () => {
    if (generatingNewDescription || busy) return;
    setGeneratingNewDescription(true);
    setFeedback(null);
    try {
      const generated = await requestAiProductDescription({
        title: newTitle,
        currentDescription: newDescription,
        imageUrl: newImageUrl,
        categoryId: newCategoryId,
        condition: newCondition,
      });
      setNewDescription(generated);
      showToast('Product description generated with AI!', 'success');
    } catch (err) {
      console.error('Admin AI description generation error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to generate description with AI. Please try again.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setGeneratingNewDescription(false);
    }
  };

  const handleGenerateEditDescription = async () => {
    if (generatingEditDescription || busy) return;
    setGeneratingEditDescription(true);
    setFeedback(null);
    try {
      const generated = await requestAiProductDescription({
        title: editProdTitle,
        currentDescription: editProdDescription,
        imageUrl: editProdImageUrl,
        categoryId: editProdCategoryId,
        condition: editProdCondition,
      });
      setEditProdDescription(generated);
      showToast('Product description generated with AI!', 'success');
    } catch (err) {
      console.error('Admin AI edit description generation error:', err);
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to generate description with AI. Please try again.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setGeneratingEditDescription(false);
    }
  };

  const handleCreateDirectProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(newPrice);
    const trimmedOrig = newOriginalPrice.trim();
    const numericOriginalPrice = trimmedOrig ? Number(trimmedOrig) : undefined;
    const trimmedImageUrl = newImageUrl.trim();

    if (!newTitle.trim() || newTitle.trim().length < 2) {
      const msg = 'Enter a product title of at least 2 characters.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      const msg = 'Enter a valid positive price in NGN.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (
      numericOriginalPrice !== undefined &&
      (!Number.isFinite(numericOriginalPrice) || numericOriginalPrice <= 0)
    ) {
      const msg = 'Original Price must be a valid positive number.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!trimmedImageUrl || !isValidSafeMediaUrl(trimmedImageUrl)) {
      const msg = 'Please upload a valid product image or provide a safe https:// image URL.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!newDescription.trim() || newDescription.trim().length < 10) {
      const msg = 'Enter a product description of at least 10 characters.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }

    const matchedCategory =
      availableCategories.find((c) => c.id === newCategoryId) ||
      availableCategories[0] || {
        id: 'other',
        name: 'Uncategorized',
      };

    setBusy(true);
    setFeedback(null);
    try {
      await adminCreateDirectProduct({
        name: newTitle.trim(),
        price: numericPrice,
        ...(numericOriginalPrice !== undefined
          ? { originalPrice: numericOriginalPrice }
          : {}),
        categoryId: matchedCategory.id,
        categoryName: matchedCategory.name,
        description: newDescription.trim(),
        condition: newCondition,
        imageUrl: trimmedImageUrl,
        sellerWhatsapp: activeStoreWhatsapp,
      });

      const publishedTitle = newTitle.trim();
      setNewTitle('');
      setNewPrice('');
      setNewOriginalPrice('');
      setNewDescription('');
      setNewImageUrl('');
      setNewCondition('Brand New');
      const successMsg = `Published "${publishedTitle}" live to ONE STOP SHOP.`;
      setFeedback({ type: 'success', text: successMsg });
      showToast(successMsg, 'success');
      setActiveTab('all-live-products');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to publish product. Please try again.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEditProductModal = (product: Product) => {
    setEditingProduct(product);
    setEditProdTitle(product.name || '');
    setEditProdPrice(String(product.price || ''));
    setEditProdOriginalPrice(
      typeof product.originalPrice === 'number' &&
        Number.isFinite(product.originalPrice) &&
        product.originalPrice > 0
        ? String(product.originalPrice)
        : ''
    );
    const hasActiveMatch = availableCategories.some((c) => c.id === product.categoryId);
    setEditProdCategoryId(hasActiveMatch ? product.categoryId : 'other');
    setEditProdCondition(product.condition || 'Brand New');
    setEditProdStatus(
      product.availability === 'out_of_stock' || product.stock === 0 ? 'sold' : 'live'
    );
    setEditProdStock(String(typeof product.stock === 'number' ? product.stock : 1));
    setEditProdDescription(product.description || '');
    setEditProdImageUrl((product.imageUrl || '').trim());
  };

  const handleEditProductImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingEditProductImage(true);
    setFeedback(null);
    try {
      const uploadedUrl = await uploadProductImage(file);
      setEditProdImageUrl(uploadedUrl);
      showToast('Product image uploaded.', 'success');
    } catch (err) {
      console.error('Edit product image upload error:', err);
      const msg =
        err instanceof Error ? err.message : 'Upload failed. Please try again.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
    } finally {
      setUploadingEditProductImage(false);
    }
  };

  const handleSaveEditedProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const numericPrice = Number(editProdPrice);
    const trimmedOrig = editProdOriginalPrice.trim();
    const numericOriginalPrice = trimmedOrig ? Number(trimmedOrig) : null;
    const trimmedImageUrl = editProdImageUrl.trim();

    if (!editProdTitle.trim() || editProdTitle.trim().length < 2) {
      const msg = 'Enter a valid product name.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      const msg = 'Enter a valid positive price in NGN.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (
      numericOriginalPrice !== null &&
      (!Number.isFinite(numericOriginalPrice) || numericOriginalPrice <= 0)
    ) {
      const msg = 'Original Price must be a valid positive number.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!trimmedImageUrl || !isValidSafeMediaUrl(trimmedImageUrl)) {
      const msg = 'Please upload a valid product image or provide a safe https:// image URL.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }
    if (!editProdDescription.trim() || editProdDescription.trim().length < 10) {
      const msg = 'Enter a product description of at least 10 characters.';
      setFeedback({ type: 'error', text: msg });
      showToast(msg, 'error');
      return;
    }

    const matchedCategory =
      editProdCategoryId === 'other'
        ? { id: 'other', name: 'Uncategorized' }
        : availableCategories.find((c) => c.id === editProdCategoryId) ||
          availableCategories[0] || {
            id: 'other',
            name: 'Uncategorized',
          };

    const isSoldSelection = editProdStatus === 'sold';
    const nextAvailability: ProductAvailability = isSoldSelection
      ? 'out_of_stock'
      : 'in_stock';
    const nextStock = isSoldSelection
      ? 0
      : Math.max(1, Math.floor(Number(editProdStock) || 1));

    const targetId = editingProduct.id;
    const updatedTitle = editProdTitle.trim();
    const baseSnapshot = editingProduct;

    await runAction(async () => {
      await adminModerateProduct(
        targetId,
        updatedTitle,
        {
          name: updatedTitle,
          price: numericPrice,
          originalPrice: numericOriginalPrice,
          categoryId: matchedCategory.id,
          categoryName: matchedCategory.name,
          condition: editProdCondition,
          status: 'live',
          availability: nextAvailability,
          stock: nextStock,
          description: editProdDescription.trim(),
          imageUrl: trimmedImageUrl,
        },
        'product_updated',
        `Updated "${updatedTitle}" (${isSoldSelection ? 'Sold' : 'Live'})`,
        baseSnapshot
      );
      setEditingProduct(null);
    }, `Updated "${updatedTitle}".`);
  };


  const handleCustomBannerImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingBannerImage(true);
    setFeedback(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1080, 0.78);
      setNewBannerImageUrl(dataUrl);
      setFeedback({
        type: 'success',
        text: `Loaded banner image "${file.name}".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process banner image.',
      });
    } finally {
      setUploadingBannerImage(false);
    }
  };

  const handleSplashImageUpload = async (
    index: number,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingSplashIndex(index);
    setSplashFeedback(null);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, 1080, 0.78);
      setSplashScreensDraft((prev) =>
        prev.map((item, idx) => (idx === index ? { ...item, imageUrl: dataUrl } : item))
      );
      setSplashFeedback({
        type: 'success',
        text: `Loaded image for Screen ${index + 1}. Click "Save Splash Screens" to publish.`,
      });
    } catch (err) {
      setSplashFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process splash image.',
      });
    } finally {
      setUploadingSplashIndex(null);
    }
  };

  const startEditBanner = (banner: StoreBanner) => {
    setEditingBannerId(banner.id);
    setEditBannerTitle(banner.title);
    setEditBannerSubtitle(banner.subtitle || '');
    setEditBannerImageUrl(banner.imageUrl || '');
  };

  const customBanners = useMemo(
    () =>
      (Array.isArray(platformSettings?.banners) ? platformSettings.banners : []).filter(
        (b) => Boolean(b && b.id && b.isActive !== false)
      ),
    [platformSettings?.banners]
  );

  const tabs: { id: AdminTab; label: string; badge?: number }[] = [
    {
      id: 'all-live-products',
      label: 'All Live Products',
      badge: liveAvailableCount || undefined,
    },
    {
      id: 'add-new-product',
      label: 'Add New Product',
    },
    {
      id: 'categories',
      label: 'Categories',
      badge: availableCategories.length || undefined,
    },
    {
      id: 'banners',
      label: 'Banners',
      badge: customBanners.length || undefined,
    },
    {
      id: 'customers',
      label: 'Customer Directory',
    },
    {
      id: 'settings',
      label: 'Settings',
    },
  ];

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* 1. TOP BAR HEADER: Back (left), App Logo/Icon + Title (center), Refresh (right) */}
      <header className="sticky top-0 z-30 bg-[#1E3A8A] text-white border-b border-blue-950/40 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 grid grid-cols-[auto_1fr_auto] items-center gap-3">
          <button
            type="button"
            onClick={onExitAdmin}
            aria-label="Back to ONE STOP SHOP"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden xs:inline sm:inline">Back</span>
          </button>

          <div className="flex items-center justify-center gap-2.5 min-w-0">
            <CampusMarketLogo size="sm" showText={false} inverted />
            <h1 className="font-display font-bold text-sm sm:text-base md:text-lg tracking-tight text-white truncate">
              ONE STOP SHOP Admin Panel
            </h1>
          </div>

          <button
            type="button"
            onClick={handleHeaderRefresh}
            disabled={refreshing}
            aria-label="Refresh admin data"
            title="Refresh Dashboard"
            className="p-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white transition-colors cursor-pointer shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-6">
        {/* 2. HORIZONTALLY SCROLLABLE TAB NAVIGATION */}
        <nav
          aria-label="Admin sections"
          className="flex items-center gap-2 p-1.5 bg-white border border-slate-200 rounded-2xl overflow-x-auto no-scrollbar shadow-2xs"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelectTab(tab.id)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-[#2563EB] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-[#EFF6FF] text-[#1E3A8A]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {feedback && (
          <div
            role="status"
            className={`p-4 rounded-xl border text-sm flex items-center justify-between gap-4 ${
              feedback.type === 'success'
                ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Close
            </button>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 1: ALL LIVE PRODUCTS                                         */}
        {/* ================================================================ */}
        {activeTab === 'all-live-products' && (
          <div className="space-y-5">
            {/* Top Banner: Total Live Products + Add New Product */}
            <div className="rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-0.5">
                <p className="font-display font-bold text-lg sm:text-xl text-slate-900">
                  Total Live Products:{' '}
                  <span className="text-[#1E3A8A] font-mono tabular-nums">
                    {liveAvailableCount}
                  </span>
                </p>
                <p className="text-xs text-slate-600">
                  {products.length} total ONE STOP SHOP listings in inventory
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleSelectTab('customers')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-[#BFDBFE] text-[#1E3A8A] text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  <span>Customer Directory</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectTab('add-new-product')}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add New Product</span>
                </button>
              </div>
            </div>

            {/* Search Bar (Searches ONLY by Product Title or Category) */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={liveProductSearch}
                onChange={(e) => setLiveProductSearch(e.target.value)}
                placeholder="Search by Product Title or Category"
                className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
              />
            </div>

            {/* Product Cards List */}
            {allLiveCatalogProducts.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-3">
                <Package className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-sm text-slate-600">
                  {products.length === 0
                    ? 'No products found yet. Use "Add New Product" to publish your first store item.'
                    : 'No products match your search query.'}
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {allLiveCatalogProducts.map((p) => {
                  const isSold = p.availability === 'out_of_stock';
                  const isLiveStatus =
                    p.status === 'live' || p.status === 'approved';

                  return (
                    <article
                      key={p.id}
                      className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs"
                    >
                      <div className="flex items-start gap-4">
                        {/* Left: Square Thumbnail Image */}
                        <div className="w-24 h-24 sm:w-28 sm:h-28 aspect-square rounded-xl overflow-hidden bg-slate-100 border border-slate-200 shrink-0">
                          <ProductImage
                            src={p.imageUrl}
                            alt={p.name}
                            className="w-full h-full object-cover"
                          />
                        </div>

                        {/* Right: Product Title, Status Badge, Category & ONE STOP SHOP label, Price */}
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-display font-bold text-base sm:text-lg text-slate-900 leading-snug break-words">
                              {p.name}
                            </h3>
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase tracking-wide shrink-0 ${
                                isSold
                                  ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                  : isLiveStatus
                                  ? 'bg-[#DBEAFE] text-[#1E3A8A] border border-[#BFDBFE]'
                                  : 'bg-[#EFF6FF] text-[#1E3A8A] border border-[#BFDBFE]'
                              }`}
                            >
                              {isSold
                                ? 'SOLD'
                                : isLiveStatus
                                ? 'Live'
                                : p.status}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-600">
                            <span className="font-semibold text-[#2563EB]">
                              {p.categoryName || 'General'}
                            </span>
                            <span className="text-slate-300" aria-hidden="true">
                              &middot;
                            </span>
                            <span className="font-medium text-slate-700">
                              {p.storeName || 'ONE STOP SHOP'}
                            </span>
                            <span className="text-slate-400">
                              &middot; Store
                            </span>
                            {p.condition && (
                              <>
                                <span
                                  className="text-slate-300"
                                  aria-hidden="true"
                                >
                                  &middot;
                                </span>
                                <span className="text-slate-500">
                                  {p.condition}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-baseline gap-2 pt-0.5">
                            <p className="font-mono font-bold text-base sm:text-lg text-[#1E3A8A] tabular-nums">
                              {formatPrice(p.price, p.currency)}
                            </p>
                            {typeof p.originalPrice === 'number' &&
                              Number.isFinite(p.originalPrice) &&
                              p.originalPrice > p.price && (
                                <>
                                  <span className="font-mono text-xs text-gray-400 line-through tabular-nums">
                                    {formatPrice(p.originalPrice, p.currency)}
                                  </span>
                                  <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-extrabold uppercase tracking-wider">
                                    SALE
                                  </span>
                                </>
                              )}
                          </div>
                        </div>
                      </div>

                      {/* Bottom Action Row */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEditProductModal(p)}
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4 shrink-0 text-[#2563EB]" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              () =>
                                adminModerateProduct(
                                  p.id,
                                  p.name,
                                  {
                                    availability: isSold
                                      ? 'in_stock'
                                      : 'out_of_stock',
                                    stock: isSold ? 1 : 0,
                                  },
                                  isSold
                                    ? 'product_marked_available'
                                    : 'product_marked_sold',
                                  isSold
                                    ? 'Marked product available'
                                    : 'Marked product as SOLD'
                                ),
                              isSold
                                ? `Marked "${p.name}" as Available.`
                                : `Marked "${p.name}" as SOLD.`
                            )
                          }
                          className={`inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                            isSold
                              ? 'bg-[#2563EB] hover:bg-[#1E3A8A] text-white'
                              : 'bg-[#1E3A8A] hover:bg-[#0F172A] text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>{isSold ? 'Mark Available' : 'Mark as Sold'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            runAction(
                              () => adminDeleteProduct(p.id, p.name),
                              `Deleted "${p.name}" from store.`
                            )
                          }
                          className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Edit Product Modal */}
            {editingProduct && (
              <div
                className="fixed inset-0 z-50 bg-[#0F172A]/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
                role="dialog"
                aria-modal="true"
                aria-label="Edit Product"
              >
                <form
                  onSubmit={handleSaveEditedProduct}
                  className="max-w-xl w-full rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-xl my-8 max-h-[90vh] overflow-y-auto"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="font-display font-bold text-lg text-[#0F172A]">
                        Edit Product
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Changes save directly to Firestore and update the live storefront immediately.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setEditingProduct(null)}
                      aria-label="Close edit product modal"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-[#0F172A] cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <div>
                    <label
                      htmlFor="edit-product-name"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Product Name *
                    </label>
                    <input
                      id="edit-product-name"
                      type="text"
                      value={editProdTitle}
                      onChange={(e) => setEditProdTitle(e.target.value)}
                      required
                      maxLength={140}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="edit-product-price"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Price (NGN) *
                      </label>
                      <input
                        id="edit-product-price"
                        type="number"
                        min="1"
                        step="1"
                        value={editProdPrice}
                        onChange={(e) => setEditProdPrice(e.target.value)}
                        required
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="edit-product-original-price"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Original Price (NGN, Optional)
                      </label>
                      <input
                        id="edit-product-original-price"
                        type="number"
                        min="1"
                        step="1"
                        value={editProdOriginalPrice}
                        onChange={(e) => setEditProdOriginalPrice(e.target.value)}
                        placeholder="Shows SALE badge if higher than price"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="edit-product-category"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Category *
                      </label>
                      <select
                        id="edit-product-category"
                        value={editProdCategoryId}
                        onChange={(e) => setEditProdCategoryId(e.target.value)}
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                      >
                        {availableCategories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                        {(editProdCategoryId === 'other' || availableCategories.length === 0) && (
                          <option value="other">Uncategorized</option>
                        )}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-product-condition"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Condition
                      </label>
                      <select
                        id="edit-product-condition"
                        value={editProdCondition}
                        onChange={(e) =>
                          setEditProdCondition(e.target.value as ProductCondition)
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A]"
                      >
                        {CONDITION_OPTIONS.map((cond) => (
                          <option key={cond} value={cond}>
                            {cond}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="edit-product-status"
                        className="block text-xs font-semibold text-slate-700 mb-1"
                      >
                        Status *
                      </label>
                      <select
                        id="edit-product-status"
                        value={editProdStatus}
                        onChange={(e) =>
                          setEditProdStatus(e.target.value as 'live' | 'sold')
                        }
                        className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-[#0F172A] focus:outline-none focus:border-[#2563EB]"
                      >
                        <option value="live">Live</option>
                        <option value="sold">Sold</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="edit-product-description"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Description *
                      </label>
                      <button
                        type="button"
                        disabled={generatingEditDescription || busy}
                        onClick={handleGenerateEditDescription}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] disabled:opacity-60 text-[#1E3A8A] text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {generatingEditDescription ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
                        )}
                        <span>
                          {generatingEditDescription
                            ? 'AI is writing...'
                            : '✨ Generate Description with AI'}
                        </span>
                      </button>
                    </div>
                    <textarea
                      id="edit-product-description"
                      rows={3}
                      value={editProdDescription}
                      onChange={(e) => setEditProdDescription(e.target.value)}
                      disabled={generatingEditDescription}
                      required
                      maxLength={4000}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
                    />
                  </div>

                  {/* Single Product Image */}
                  <div className="space-y-2.5">
                    <label
                      htmlFor="edit-product-image-url"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Product Image *
                    </label>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        ref={editProductImageFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleEditProductImageUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingEditProductImage || busy}
                        onClick={() => editProductImageFileInputRef.current?.click()}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                      >
                        {uploadingEditProductImage ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
                        )}
                        <span>
                          {uploadingEditProductImage ? 'Uploading...' : 'Upload Image'}
                        </span>
                      </button>

                      <input
                        id="edit-product-image-url"
                        type="text"
                        value={editProdImageUrl}
                        onChange={(e) => setEditProdImageUrl(e.target.value)}
                        placeholder="Or paste product image URL (https://...)"
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 text-sm text-[#0F172A]"
                      />
                    </div>

                    {editProdImageUrl.trim() && (
                      <div className="relative w-32 aspect-square rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                        <ProductImage
                          src={editProdImageUrl.trim()}
                          alt={editProdTitle || 'Product preview'}
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setEditProdImageUrl('')}
                          aria-label="Remove product image"
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs hover:bg-rose-700 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setEditingProduct(null)}
                      className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || uploadingEditProductImage || generatingEditDescription}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Check className="w-4 h-4" />
                      <span>{busy ? 'Saving...' : 'Save Changes'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 2: ADD NEW PRODUCT (DIRECT OWNER CREATION)                   */}
        {/* ================================================================ */}
        {activeTab === 'add-new-product' && (
          <div className="max-w-3xl">
            <form
              onSubmit={handleCreateDirectProduct}
              className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-7 space-y-5 shadow-2xs"
            >
              <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                <Package className="w-5 h-5 text-[#2563EB]" />
                <div>
                  <h2 className="font-display font-bold text-lg text-slate-900">
                    Add New Product
                  </h2>
                  <p className="text-xs text-slate-500">
                    Publish a product directly as ONE STOP SHOP Admin. It goes live immediately on the store.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-new-product-title"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Product Title *
                </label>
                <input
                  id="admin-new-product-title"
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g., Apple MacBook Air M2 256GB"
                  required
                  maxLength={140}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="admin-new-product-price"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Price (NGN) *
                  </label>
                  <input
                    id="admin-new-product-price"
                    type="number"
                    min="1"
                    step="1"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="e.g., 45000"
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-new-product-original-price"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Original Price (NGN, Optional)
                  </label>
                  <input
                    id="admin-new-product-original-price"
                    type="number"
                    min="1"
                    step="1"
                    value={newOriginalPrice}
                    onChange={(e) => setNewOriginalPrice(e.target.value)}
                    placeholder="e.g., 60000 (triggers SALE badge)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm font-mono text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="admin-new-product-category"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Category *
                  </label>
                  <select
                    id="admin-new-product-category"
                    value={newCategoryId}
                    onChange={(e) => setNewCategoryId(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  >
                    {availableCategories.length > 0 ? (
                      availableCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))
                    ) : (
                      <option value="other">Uncategorized</option>
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="admin-new-product-condition"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Condition *
                  </label>
                  <select
                    id="admin-new-product-condition"
                    value={newCondition}
                    onChange={(e) =>
                      setNewCondition(e.target.value as ProductCondition)
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  >
                    {CONDITION_OPTIONS.map((cond) => (
                      <option key={cond} value={cond}>
                        {cond}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label
                    htmlFor="admin-new-product-description"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Description *
                  </label>
                  <button
                    type="button"
                    disabled={generatingNewDescription || busy}
                    onClick={handleGenerateNewDescription}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] disabled:opacity-60 text-[#1E3A8A] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    {generatingNewDescription ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2563EB]" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
                    )}
                    <span>
                      {generatingNewDescription
                        ? 'AI is writing...'
                        : '✨ Generate Description with AI'}
                    </span>
                  </button>
                </div>
                <textarea
                  id="admin-new-product-description"
                  rows={4}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  disabled={generatingNewDescription}
                  placeholder="Describe item condition, specifications, accessories included, and delivery or pickup info..."
                  required
                  minLength={10}
                  maxLength={4000}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
                />
              </div>

              <div className="space-y-2.5">
                <label
                  htmlFor="admin-new-product-image-url"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Product Image *
                </label>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    ref={productImageFileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleProductImageUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    disabled={uploadingProductImage || busy}
                    onClick={() => productImageFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                  >
                    {uploadingProductImage ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#2563EB]" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#2563EB]" />
                    )}
                    <span>
                      {uploadingProductImage ? 'Uploading...' : 'Upload Image'}
                    </span>
                  </button>
                  <input
                    id="admin-new-product-image-url"
                    type="text"
                    value={newImageUrl}
                    onChange={(e) => setNewImageUrl(e.target.value)}
                    placeholder="Or paste product image URL (https://...)"
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm text-slate-900 focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                {newImageUrl.trim() ? (
                  <div className="relative w-36 aspect-square rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                    <ProductImage
                      src={newImageUrl.trim()}
                      alt={newTitle || 'Product preview'}
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setNewImageUrl('')}
                      aria-label="Remove product image"
                      className="absolute top-2 right-2 w-6 h-6 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-xs cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4 flex items-center gap-2.5 text-xs text-slate-500">
                    <ImageIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    <span>
                      Select 1 product photo to upload or paste an image URL.
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={busy || uploadingProductImage || generatingNewDescription}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{busy ? 'Publishing...' : 'Publish Live Product'}</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 3: CATEGORIES (REAL-TIME FIRESTORE SYNC)                     */}
        {/* ================================================================ */}
        {activeTab === 'categories' && (
          <div className="space-y-6 max-w-4xl">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                    <Tag className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display font-bold text-lg text-[#0F172A]">
                      Manage Categories ({availableCategories.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Add, rename, or delete store categories. Changes sync to the Buyer App in real time, and deleting a category keeps its products under All Items &amp; Uncategorized.
                    </p>
                  </div>
                </div>
                {availableCategories.length === 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      runAction(
                        () => adminSeedDefaultCategories(),
                        'Restored default store categories.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1E3A8A] border border-[#BFDBFE] text-xs font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Restore Defaults</span>
                  </button>
                )}
              </div>

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const trimmedName = newCatName.trim();
                  const trimmedImage = newCatImageUrl.trim();
                  if (trimmedName.length < 2) {
                    const msg = 'Category name must be at least 2 characters.';
                    setFeedback({ type: 'error', text: msg });
                    showToast(msg, 'error');
                    return;
                  }
                  if (trimmedImage && !isValidSafeMediaUrl(trimmedImage)) {
                    const msg = 'Enter a valid Category Image URL (https://...) or upload an image.';
                    setFeedback({ type: 'error', text: msg });
                    showToast(msg, 'error');
                    return;
                  }
                  await runAction(async () => {
                    await adminUpsertCategory(
                      {
                        name: trimmedName,
                        iconName: 'Package',
                        imageUrl: trimmedImage,
                        sortOrder: availableCategories.length + 1,
                        isActive: true,
                      },
                      false
                    );
                    setNewCatName('');
                    setNewCatImageUrl('');
                  }, `Added category "${trimmedName}".`);
                }}
                className="space-y-3 p-4 rounded-xl border border-slate-200 bg-[#F8FAFC]"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="admin-new-cat-name"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Category Name
                    </label>
                    <input
                      id="admin-new-cat-name"
                      type="text"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="e.g., Perfumes"
                      maxLength={80}
                      minLength={2}
                      required
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="admin-new-cat-image"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Category Image URL (Optional)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="admin-new-cat-image"
                        type="text"
                        value={newCatImageUrl}
                        onChange={(e) => setNewCatImageUrl(e.target.value)}
                        placeholder="https://... or upload image"
                        maxLength={1000}
                        className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                      />
                      <input
                        ref={catImageFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleCatImageUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={busy || uploadingCatImage}
                        onClick={() => catImageFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-[#BFDBFE] bg-white hover:bg-[#EFF6FF] text-[#1E3A8A] text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                      >
                        {uploadingCatImage ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        <span>{uploadingCatImage ? 'Uploading...' : 'Upload'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  {newCatImageUrl.trim() && isValidSafeMediaUrl(newCatImageUrl.trim()) ? (
                    <div className="inline-flex items-center gap-2.5 text-xs text-slate-600">
                      <div className="w-9 h-9 rounded-full overflow-hidden border border-slate-200 bg-white shrink-0">
                        <ProductImage
                          src={newCatImageUrl.trim()}
                          alt="New category preview"
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <span>Image preview ready</span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-500">
                      Optional: upload or paste an image URL to show a thumbnail next to this category.
                    </span>
                  )}

                  <button
                    type="submit"
                    disabled={busy || uploadingCatImage}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Category</span>
                  </button>
                </div>
              </form>

              {uncategorizedProductCount > 0 && (
                <div className="p-3.5 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] text-xs text-[#1E3A8A] flex items-center justify-between gap-3">
                  <span>
                    <strong>{uncategorizedProductCount}</strong>{' '}
                    {uncategorizedProductCount === 1 ? 'product is' : 'products are'} currently in{' '}
                    <strong>Uncategorized</strong> and still visible to buyers under All Items.
                  </span>
                </div>
              )}

              {availableCategories.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center space-y-2">
                  <Tag className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-semibold text-slate-700">
                    No categories configured
                  </p>
                  <p className="text-xs text-slate-500">
                    Add a new category above or click Restore Defaults. Existing products remain safe under All Items.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {availableCategories.map((cat) => {
                    const isEditing = editingCategoryId === cat.id;
                    const prodCount =
                      productCountByCategory[cat.id.toLowerCase()] || 0;
                    return (
                      <div
                        key={cat.id}
                        className="px-4 py-3.5 flex items-center justify-between gap-3 text-sm bg-white"
                      >
                        {isEditing ? (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
                            <input
                              type="text"
                              value={editingCategoryName}
                              onChange={(e) => setEditingCategoryName(e.target.value)}
                              placeholder="Category name"
                              maxLength={80}
                              className="sm:w-44 px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                            />
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <input
                                type="text"
                                value={editingCategoryImageUrl}
                                onChange={(e) => setEditingCategoryImageUrl(e.target.value)}
                                placeholder="Category Image URL (optional)"
                                maxLength={1000}
                                className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:border-[#2563EB]"
                              />
                              <input
                                ref={editCatImageFileInputRef}
                                type="file"
                                accept="image/*"
                                onChange={handleEditCatImageUpload}
                                className="hidden"
                              />
                              <button
                                type="button"
                                disabled={busy || uploadingEditCatImage}
                                onClick={() => editCatImageFileInputRef.current?.click()}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1E3A8A] text-xs font-semibold cursor-pointer shrink-0 disabled:opacity-60"
                              >
                                {uploadingEditCatImage ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5" />
                                )}
                                <span>{uploadingEditCatImage ? '...' : 'Upload'}</span>
                              </button>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy || uploadingEditCatImage}
                                onClick={async () => {
                                  const trimmed = editingCategoryName.trim();
                                  const trimmedImg = editingCategoryImageUrl.trim();
                                  if (trimmed.length < 2) {
                                    showToast(
                                      'Category name must be at least 2 characters.',
                                      'error'
                                    );
                                    return;
                                  }
                                  if (trimmedImg && !isValidSafeMediaUrl(trimmedImg)) {
                                    showToast(
                                      'Enter a valid Category Image URL (https://...) or leave blank.',
                                      'error'
                                    );
                                    return;
                                  }
                                  await runAction(async () => {
                                    await adminUpsertCategory(
                                      {
                                        id: cat.id,
                                        name: trimmed,
                                        iconName: cat.iconName,
                                        imageUrl: trimmedImg,
                                        description: cat.description,
                                        sortOrder: cat.sortOrder,
                                        isActive: cat.isActive,
                                      },
                                      true
                                    );
                                    setEditingCategoryId(null);
                                  }, `Updated category "${trimmed}".`);
                                }}
                                className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingCategoryId(null)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-3 min-w-0">
                              {cat.imageUrl ? (
                                <div className="w-9 h-9 rounded-full overflow-hidden border border-slate-200 shrink-0">
                                  <ProductImage
                                    src={cat.imageUrl}
                                    alt={cat.name}
                                    className="w-full h-full object-cover"
                                  />
                                </div>
                              ) : (
                                <div className="w-9 h-9 rounded-full bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                                  <Tag className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 truncate">
                                  {cat.name}
                                </p>
                                <p className="text-[11px] text-slate-500 tabular-nums">
                                  {prodCount} {prodCount === 1 ? 'product' : 'products'}
                                </p>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setEditingCategoryId(cat.id);
                                  setEditingCategoryName(cat.name);
                                  setEditingCategoryImageUrl(cat.imageUrl || '');
                                }}
                                aria-label={`Edit ${cat.name}`}
                                className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#2563EB] cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  runAction(
                                    () => adminDeleteCategory(cat.id, cat.name),
                                    `Deleted category "${cat.name}". Products in it remain under All Items.`
                                  )
                                }
                                aria-label={`Delete ${cat.name}`}
                                className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 4: BANNERS (STOREFRONT BANNERS & TOP ANNOUNCEMENT)           */}
        {/* ================================================================ */}
        {activeTab === 'banners' && (
          <div className="space-y-6 max-w-4xl">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6 shadow-2xs">
              <div className="pb-3 border-b border-slate-100 flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg text-[#0F172A]">
                    Manage Banners
                  </h2>
                  <p className="text-xs text-slate-500">
                    View, edit, or delete active storefront banners, or upload a new promotional banner. Changes update the Buyer App immediately.
                  </p>
                </div>
              </div>

              {/* Active Storefront Banners List */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Storefront Banners ({customBanners.length})
                </h3>

                {customBanners.length > 0 && (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {customBanners.map((banner) => {
                      const isEditingBanner = editingBannerId === banner.id;
                      return (
                        <div key={banner.id} className="p-4 bg-white space-y-3">
                          {isEditingBanner ? (
                            <div className="space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <input
                                  type="text"
                                  value={editBannerTitle}
                                  onChange={(e) => setEditBannerTitle(e.target.value)}
                                  placeholder="Banner Headline *"
                                  maxLength={120}
                                  className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
                                />
                                <input
                                  type="text"
                                  value={editBannerSubtitle}
                                  onChange={(e) =>
                                    setEditBannerSubtitle(e.target.value)
                                  }
                                  placeholder="Subtitle"
                                  maxLength={260}
                                  className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
                                />
                              </div>
                              <input
                                type="text"
                                value={editBannerImageUrl}
                                onChange={(e) => setEditBannerImageUrl(e.target.value)}
                                placeholder="Banner Image URL (https://...)"
                                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingBannerId(null)}
                                  className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    const trimmedImg = editBannerImageUrl.trim();
                                    if (trimmedImg && !isValidSafeMediaUrl(trimmedImg)) {
                                      const msg = 'Banner image URL must start with https:// or http://.';
                                      setFeedback({ type: 'error', text: msg });
                                      showToast(msg, 'error');
                                      return;
                                    }
                                    runAction(async () => {
                                      await adminUpdateCustomBanner(
                                        platformSettings,
                                        banner.id,
                                        {
                                          title: editBannerTitle.trim(),
                                          subtitle: editBannerSubtitle.trim(),
                                          imageUrl: trimmedImg,
                                        }
                                      );
                                      setEditingBannerId(null);
                                    }, `Updated banner "${editBannerTitle.trim()}".`);
                                  }}
                                  className="px-3.5 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-xs font-semibold cursor-pointer"
                                >
                                  Save Banner
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                              <div className="flex items-center gap-3.5 min-w-0">
                                <div className="w-20 h-14 rounded-lg overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                  {banner.imageUrl ? (
                                    <ProductImage
                                      src={banner.imageUrl}
                                      alt={banner.title}
                                      className="w-full h-full object-cover"
                                    />
                                  ) : (
                                    <ImageIcon className="w-5 h-5 text-slate-400" />
                                  )}
                                </div>
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="font-display font-bold text-sm text-slate-900 truncate">
                                      {banner.title}
                                    </p>
                                    <span className="px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1E3A8A] text-[10px] font-bold uppercase">
                                      Active
                                    </span>
                                  </div>
                                  {banner.subtitle && (
                                    <p className="text-xs text-slate-500 line-clamp-1">
                                      {banner.subtitle}
                                    </p>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => startEditBanner(banner)}
                                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span>Edit</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    runAction(
                                      () =>
                                        adminDeleteCustomBanner(
                                          platformSettings,
                                          banner.id
                                        ),
                                      `Deleted banner "${banner.title}".`
                                    )
                                  }
                                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {customBanners.length === 0 && (
                  <p className="text-xs text-slate-500 py-2">
                    No custom banners added yet. Use the form below to upload a storefront banner.
                  </p>
                )}
              </div>

              {/* Upload New Custom Banner Form */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newBannerTitle.trim() || newBannerTitle.trim().length < 2) {
                    setFeedback({
                      type: 'error',
                      text: 'Enter a banner headline (at least 2 characters).',
                    });
                    return;
                  }
                  const uploadedTitle = newBannerTitle.trim();
                  const trimmedBannerImage = newBannerImageUrl.trim();
                  if (trimmedBannerImage && !isValidSafeMediaUrl(trimmedBannerImage)) {
                    const msg = 'Banner image URL must start with https:// or http://.';
                    setFeedback({ type: 'error', text: msg });
                    showToast(msg, 'error');
                    return;
                  }
                  await runAction(async () => {
                    await adminAddCustomBanner(platformSettings, {
                      title: uploadedTitle,
                      subtitle: newBannerSubtitle.trim(),
                      imageUrl: trimmedBannerImage,
                    });
                    setNewBannerTitle('');
                    setNewBannerSubtitle('');
                    setNewBannerImageUrl('');
                  }, `Uploaded custom banner "${uploadedTitle}" to the store homepage.`);
                }}
                className="pt-4 border-t border-slate-100 space-y-4"
              >
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Upload New Banner
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="admin-new-banner-title"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Banner Headline *
                    </label>
                    <input
                      id="admin-new-banner-title"
                      type="text"
                      value={newBannerTitle}
                      onChange={(e) => setNewBannerTitle(e.target.value)}
                      placeholder="e.g. Weekend Tech Flash Sale"
                      required
                      maxLength={120}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="admin-new-banner-subtitle"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Subtitle (Optional)
                    </label>
                    <input
                      id="admin-new-banner-subtitle"
                      type="text"
                      value={newBannerSubtitle}
                      onChange={(e) => setNewBannerSubtitle(e.target.value)}
                      placeholder="e.g. Up to 20% off laptops & smartphones"
                      maxLength={260}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="admin-new-banner-image-url"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Banner Image (Upload from Device or Paste Image URL)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      ref={bannerFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleCustomBannerImageUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingBannerImage || busy}
                      onClick={() => bannerFileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer shrink-0"
                    >
                      <Upload className="w-4 h-4 text-[#2563EB]" />
                      <span>
                        {uploadingBannerImage ? 'Processing...' : 'Upload Image'}
                      </span>
                    </button>
                    <input
                      id="admin-new-banner-image-url"
                      type="text"
                      value={newBannerImageUrl}
                      onChange={(e) => setNewBannerImageUrl(e.target.value)}
                      placeholder="Or paste banner image URL (https://...)"
                      className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                    />
                  </div>

                  {sanitizeSafeImageUrl(newBannerImageUrl) && (
                    <div className="relative rounded-xl border border-slate-200 overflow-hidden bg-slate-50 max-w-sm">
                      <img
                        src={sanitizeSafeImageUrl(newBannerImageUrl)}
                        alt="Custom banner preview"
                        className="w-full h-36 object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setNewBannerImageUrl('')}
                        className="absolute top-2 right-2 px-2.5 py-1 rounded-lg bg-slate-900/75 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy || uploadingBannerImage}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Upload New Banner</span>
                  </button>
                </div>
              </form>

              {/* Top Announcement Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runAction(
                    () =>
                      adminUpdatePlatformSettings({
                        promoBannerText: promoText,
                        promoBannerActive: promoActive,
                      }),
                    'Saved top announcement bar settings.'
                  );
                }}
                className="pt-4 border-t border-slate-100 space-y-3"
              >
                <div>
                  <label
                    htmlFor="admin-promo-text"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Top Announcement Bar Text
                  </label>
                  <input
                    id="admin-promo-text"
                    type="text"
                    value={promoText}
                    onChange={(e) => setPromoText(e.target.value)}
                    placeholder="Optional top announcement bar message..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                  />
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoActive}
                      onChange={(e) => setPromoActive(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
                    />
                    <span>Display Top Announcement Bar</span>
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5 text-[#2563EB]" />
                    <span>Save Announcement</span>
                  </button>
                </div>
              </form>
            </section>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 5: CUSTOMER DIRECTORY                                        */}
        {/* ================================================================ */}
        {activeTab === 'customers' && <CustomerDirectory />}

        {/* ================================================================ */}
        {/* TAB 6: SETTINGS (WhatsApp, Splash Screens, Legal, Password)      */}
        {/* ================================================================ */}
        {activeTab === 'settings' && (
          <div className="space-y-6 max-w-4xl">
            {/* DOWNLOADABLE SOURCE CODE ARCHIVES */}
            <div className="rounded-2xl border border-[#BFDBFE] bg-[#EFF6FF] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-display font-bold text-base text-[#1E3A8A]">
                  Download Store Source Code
                </h2>
                <p className="text-xs text-slate-600">
                  Download the complete full-stack React + Express + Firebase project (all folders &amp; subfolders) or the standalone HTML/CSS/JS bundle.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={buildApiUrl('/one-stop-shop-full-source.zip')}
                  download="one-stop-shop-full-source.zip"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-xs font-semibold transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>Full Source (.zip)</span>
                </a>
                <a
                  href={buildApiUrl('/one-stop-shop-html.zip')}
                  download="one-stop-shop-html.zip"
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-[#1E3A8A] border border-[#BFDBFE] text-xs font-semibold transition-colors"
                >
                  <Download className="w-4 h-4" />
                  <span>HTML/CSS/JS (.zip)</span>
                </a>
              </div>
            </div>

            {/* SECTION 0: STORE CONTACT / WHATSAPP SETTINGS */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingStoreWhatsapp || busy) return;
                setStoreWhatsappFeedback(null);

                const trimmed = storeWhatsappInput.trim();
                const validation = validateAndNormalizeWhatsApp(trimmed);
                if (!validation.valid || !/^[0-9]{7,15}$/.test(validation.normalized)) {
                  const errMsg =
                    validation.error ||
                    "Enter a valid WhatsApp number in international format without '+' (e.g., 2348012345678).";
                  setStoreWhatsappFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                  return;
                }

                setSavingStoreWhatsapp(true);
                try {
                  const res = await adminUpdateStoreWhatsAppNumber(
                    validation.normalized
                  );
                  setActiveStoreWhatsapp(res.whatsappNumber);
                  setStoreWhatsappInput(res.whatsappNumber);
                  const successMsg = `Store WhatsApp number saved successfully! Customers will contact ${res.whatsappNumber}.`;
                  setStoreWhatsappFeedback({ type: 'success', text: successMsg });
                  showToast(successMsg, 'success');
                } catch (err) {
                  const errMsg =
                    err instanceof Error
                      ? err.message
                      : 'Unable to save store WhatsApp number.';
                  setStoreWhatsappFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                } finally {
                  setSavingStoreWhatsapp(false);
                }
              }}
              className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xs"
            >
              <div className="flex items-start gap-3 pb-3 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <Phone className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg text-[#0F172A]">
                    Store Contact / WhatsApp Settings
                  </h2>
                  <p className="text-xs text-slate-500">
                    Set the global WhatsApp number used on every Product Detail page for Chat and Call buttons.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-store-whatsapp-number"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  WhatsApp Number
                </label>
                <input
                  id="admin-store-whatsapp-number"
                  type="tel"
                  inputMode="numeric"
                  value={storeWhatsappInput}
                  onChange={(e) => {
                    setStoreWhatsappInput(e.target.value);
                    if (storeWhatsappFeedback) setStoreWhatsappFeedback(null);
                  }}
                  disabled={savingStoreWhatsapp}
                  placeholder="e.g., 2348012345678"
                  maxLength={20}
                  required
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-mono text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Enter in international format without the &quot;+&quot; sign (e.g., <span className="font-mono font-semibold text-slate-700">2348012345678</span>). Current active number: <span className="font-mono font-semibold text-[#1E3A8A]">{activeStoreWhatsapp}</span>
                </p>
              </div>

              {storeWhatsappFeedback && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-xl border text-xs font-medium ${
                    storeWhatsappFeedback.type === 'success'
                      ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {storeWhatsappFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingStoreWhatsapp || busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {savingStoreWhatsapp ? 'Saving Number...' : 'Save Number'}
                </span>
              </button>
            </form>

            {/* SECTION 2B: MANAGE SPLASH SCREENS */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (savingSplashScreens || busy) return;
                setSplashFeedback(null);

                const hasMissingText = splashScreensDraft.some(
                  (item) => !item.text || !item.text.trim()
                );
                if (hasMissingText) {
                  const errMsg = 'Please provide headline text for all 3 splash screens.';
                  setSplashFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                  return;
                }

                setSavingSplashScreens(true);
                try {
                  const res = await adminUpdateSplashScreens(splashScreensDraft);
                  setSplashScreensDraft(res.screens);
                  const successMsg =
                    'Splash screens updated! New visitors will see these 3 screens immediately.';
                  setSplashFeedback({ type: 'success', text: successMsg });
                  showToast(successMsg, 'success');
                } catch (err) {
                  const errMsg =
                    err instanceof Error
                      ? err.message
                      : 'Unable to save splash screens.';
                  setSplashFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                } finally {
                  setSavingSplashScreens(false);
                }
              }}
              className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xs"
            >
              <div className="flex items-start gap-3 pb-3 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <ImageIcon className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg text-[#0F172A]">
                    Manage Splash Screens
                  </h2>
                  <p className="text-xs text-slate-500">
                    Customize the 3-screen welcome splash sequence shown to new store visitors.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {(Array.isArray(splashScreensDraft) ? splashScreensDraft : []).map((screenItem, index) => (
                  <div
                    key={screenItem?.id || index}
                    className="p-4 rounded-xl border border-slate-200 bg-[#F8FAFC] space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display font-bold text-sm text-[#0F172A]">
                        Screen {index + 1}
                      </h3>
                      <span className="text-[11px] font-medium text-slate-500">
                        Step {index + 1} of 3
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-4 items-start">
                      <div className="relative aspect-[16/9] sm:aspect-[4/3] w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
                        {sanitizeSafeImageUrl(screenItem?.imageUrl) ? (
                          <img
                            src={sanitizeSafeImageUrl(screenItem.imageUrl)}
                            alt={`Splash Screen ${index + 1} preview`}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-400">
                            <ImageIcon className="w-6 h-6" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent flex items-end p-2">
                          <p className="text-[11px] font-semibold text-white line-clamp-2 leading-tight">
                            {screenItem.text || `Screen ${index + 1}`}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label
                            htmlFor={`admin-splash-text-${index}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Screen {index + 1} Headline Text
                          </label>
                          <input
                            id={`admin-splash-text-${index}`}
                            type="text"
                            value={screenItem.text}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setSplashScreensDraft((prev) =>
                                prev.map((item, idx) =>
                                  idx === index ? { ...item, text: nextVal } : item
                                )
                              );
                              if (splashFeedback) setSplashFeedback(null);
                            }}
                            disabled={savingSplashScreens}
                            placeholder={
                              DEFAULT_SPLASH_SCREENS[index]?.text || 'Enter headline...'
                            }
                            maxLength={180}
                            required
                            className="w-full px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`admin-splash-image-${index}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Background Image (Upload or Paste URL)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              ref={(el) => {
                                splashFileInputRefs.current[index] = el;
                              }}
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleSplashImageUpload(index, e)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              disabled={
                                uploadingSplashIndex === index || savingSplashScreens
                              }
                              onClick={() => splashFileInputRefs.current[index]?.click()}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-[#0F172A] transition-colors cursor-pointer shrink-0"
                            >
                              <Upload className="w-3.5 h-3.5 text-[#2563EB]" />
                              <span>
                                {uploadingSplashIndex === index
                                  ? 'Processing...'
                                  : 'Upload Image'}
                              </span>
                            </button>
                            <input
                              id={`admin-splash-image-${index}`}
                              type="text"
                              value={screenItem.imageUrl}
                              onChange={(e) => {
                                const nextUrl = e.target.value;
                                setSplashScreensDraft((prev) =>
                                  prev.map((item, idx) =>
                                    idx === index ? { ...item, imageUrl: nextUrl } : item
                                  )
                                );
                                if (splashFeedback) setSplashFeedback(null);
                              }}
                              disabled={savingSplashScreens}
                              placeholder="Or paste background image URL (https://...)"
                              className="flex-1 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {splashFeedback && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-xl border text-xs font-medium ${
                    splashFeedback.type === 'success'
                      ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {splashFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={savingSplashScreens || busy || uploadingSplashIndex !== null}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>
                  {savingSplashScreens ? 'Saving Splash Screens...' : 'Save Splash Screens'}
                </span>
              </button>
            </form>

            {/* SECTION 3: LEGAL / POLICIES */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(
                  () =>
                    updateLegalPoliciesConfig({
                      privacyPolicy: privacyPolicyText,
                      termsOfService: termsOfServiceText,
                    }),
                  'Saved Privacy Policy and Terms of Service.'
                );
              }}
              className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xs"
            >
              <div className="flex items-start gap-3 pb-3 border-b border-slate-100">
                <FileText className="w-5 h-5 text-[#2563EB] mt-0.5 shrink-0" />
                <div>
                  <h2 className="font-display font-bold text-lg text-slate-900">
                    Legal / Policies
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manage your Privacy Policy text/URL and Terms of Service displayed to store customers.
                  </p>
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-privacy-policy"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Privacy Policy Text / URL
                </label>
                <textarea
                  id="admin-privacy-policy"
                  rows={4}
                  value={privacyPolicyText}
                  onChange={(e) => setPrivacyPolicyText(e.target.value)}
                  placeholder="Enter Privacy Policy text or policy URL (https://...)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="admin-terms-of-service"
                  className="block text-xs font-semibold text-slate-700 mb-1.5"
                >
                  Terms of Service
                </label>
                <textarea
                  id="admin-terms-of-service"
                  rows={4}
                  value={termsOfServiceText}
                  onChange={(e) => setTermsOfServiceText(e.target.value)}
                  placeholder="Enter Terms of Service text..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Save Legal Policies</span>
              </button>
            </form>

            {/* SECTION 4: SECURITY / ADMIN PASSWORD */}
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (updatingPassword || busy) return;
                setPasswordFeedback(null);

                const trimmedNew = newAdminPassword.trim();
                const trimmedConfirm = confirmAdminPassword.trim();

                if (trimmedNew.length < 4) {
                  const errMsg = 'New password must be at least 4 characters.';
                  setPasswordFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                  return;
                }

                if (trimmedNew !== trimmedConfirm) {
                  const errMsg =
                    'Passwords do not match. Please enter the same password in both fields.';
                  setPasswordFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                  return;
                }

                setUpdatingPassword(true);
                try {
                  await adminUpdateAdminPassword(trimmedNew);
                  setNewAdminPassword('');
                  setConfirmAdminPassword('');
                  const successMsg = 'Password updated successfully!';
                  setPasswordFeedback({ type: 'success', text: successMsg });
                  showToast(successMsg, 'success');
                } catch (err) {
                  const errMsg =
                    err instanceof Error
                      ? err.message
                      : 'Unable to update admin password.';
                  setPasswordFeedback({ type: 'error', text: errMsg });
                  showToast(errMsg, 'error');
                } finally {
                  setUpdatingPassword(false);
                }
              }}
              className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5 shadow-2xs"
            >
              <div className="flex items-start gap-3 pb-3 border-b border-slate-100">
                <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="font-display font-bold text-lg text-[#0F172A]">
                    Security / Admin Password
                  </h2>
                  <p className="text-xs text-slate-500">
                    Change the password required to unlock the Admin Dashboard.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="admin-new-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    New Password
                  </label>
                  <input
                    id="admin-new-password"
                    type="password"
                    value={newAdminPassword}
                    onChange={(e) => {
                      setNewAdminPassword(e.target.value);
                      if (passwordFeedback) setPasswordFeedback(null);
                    }}
                    disabled={updatingPassword}
                    placeholder="Enter new password"
                    autoComplete="new-password"
                    minLength={4}
                    maxLength={128}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-confirm-password"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Confirm New Password
                  </label>
                  <input
                    id="admin-confirm-password"
                    type="password"
                    value={confirmAdminPassword}
                    onChange={(e) => {
                      setConfirmAdminPassword(e.target.value);
                      if (passwordFeedback) setPasswordFeedback(null);
                    }}
                    disabled={updatingPassword}
                    placeholder="Confirm new password"
                    autoComplete="new-password"
                    minLength={4}
                    maxLength={128}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
                  />
                </div>
              </div>

              {passwordFeedback && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-xl border text-xs font-medium ${
                    passwordFeedback.type === 'success'
                      ? 'bg-[#EFF6FF] border-[#BFDBFE] text-[#1E3A8A]'
                      : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                >
                  {passwordFeedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={updatingPassword || busy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>
                  {updatingPassword ? 'Updating Password...' : 'Update Password'}
                </span>
              </button>
            </form>

            {/* SECTION 5: ADMIN SESSION LOCK */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
              <span className="text-xs text-slate-600">
                Lock admin session when stepping away from this device.
              </span>
              <button
                type="button"
                onClick={onLockAdmin}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock Admin Session</span>
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
