/* ONE STOP SHOP — Standalone HTML / CSS / JavaScript Storefront */
'use strict';

const FIREBASE_CONFIG = {
  projectId: 'macro-ellipse-p83d0',
  appId: '1:678121849037:web:c32c5196f1ffdb794de984',
  apiKey: 'AIzaSyCNOfYeVtfSNL1sg9nz3Y-GGwKj438TAHs',
  authDomain: 'macro-ellipse-p83d0.firebaseapp.com',
  storageBucket: 'macro-ellipse-p83d0.firebasestorage.app',
  messagingSenderId: '678121849037',
};
const FIRESTORE_DATABASE_ID = 'ai-studio-a37980a1-71d3-449d-818d-df3d43cfce33';
const PRIMARY_ADMIN_EMAIL = 'maclaurinandrew@gmail.com';
const STORAGE_KEYS = {
  products: 'oss_html_products_v1',
  categories: 'oss_html_categories_v1',
  favorites: 'oss_html_favorites_v1',
  settings: 'oss_html_settings_v1',
  currency: 'oss_html_currency_v1',
  adminPin: 'oss_html_admin_pin_v1',
};

const CURRENCY_RATES_FROM_NGN = { NGN: 1, USD: 1 / 1550, GBP: 1 / 1950, EUR: 1 / 1680 };
const CURRENCY_SYMBOLS = { NGN: '₦', USD: '$', GBP: '£', EUR: '€' };

const DEFAULT_CATEGORIES = [
  { id: 'phones', name: 'Phones', iconName: 'Smartphone', imageUrl: 'images/product_flagship_phone_1794585722165.jpg' },
  { id: 'laptops', name: 'Laptops', iconName: 'Laptop', imageUrl: 'images/cat_laptop_ultrabook_1794587380250.jpg' },
  { id: 'electronics', name: 'Electronics', iconName: 'Headphones', imageUrl: 'images/cat_electronics_audio_1794587380937.jpg' },
  { id: 'beauty', name: 'Beauty & Perfumes', iconName: 'Sparkles', imageUrl: 'images/cat_beauty_skincare_1794587381738.jpg' },
  { id: 'fashion', name: 'Fashion', iconName: 'Shirt', imageUrl: 'images/cat_fashion_apparel_1794587380889.jpg' },
  { id: 'shoes', name: 'Shoes', iconName: 'Footprints', imageUrl: 'images/product_leather_sneakers_1794585722524.jpg' },
  { id: 'accessories', name: 'Accessories', iconName: 'Watch', imageUrl: 'images/cat_accessories_watch_1794587382824.jpg' },
  { id: 'home-living', name: 'Home & Living', iconName: 'Home', imageUrl: 'images/cat_home_living_1794587381724.jpg' },
];

const DEFAULT_PRODUCTS = [
  {
    id: 'prod-phone-1',
    name: 'Pro Max Dual-SIM 256GB Smartphone',
    price: 485000,
    originalPrice: 540000,
    currency: 'NGN',
    categoryId: 'phones',
    condition: 'Brand New',
    imageUrl: 'images/product_flagship_phone_1794585722165.jpg',
    description: 'Factory sealed 256GB flagship smartphone with OLED display, triple pro camera system, and all-day fast charging battery.',
    featured: true,
    createdAt: Date.now() - 50000,
  },
  {
    id: 'prod-laptop-1',
    name: 'SlimBook 14" Ultrabook Core i7 (16GB / 512GB)',
    price: 620000,
    originalPrice: 690000,
    currency: 'NGN',
    categoryId: 'laptops',
    condition: 'Brand New',
    imageUrl: 'images/cat_laptop_ultrabook_1794587380250.jpg',
    description: 'Lightweight aluminum ultrabook built for productivity, creative work, and everyday multitasking with rapid SSD storage.',
    featured: true,
    createdAt: Date.now() - 40000,
  },
  {
    id: 'prod-audio-1',
    name: 'Active Noise-Canceling Studio Headphones',
    price: 85000,
    originalPrice: 105000,
    currency: 'NGN',
    categoryId: 'electronics',
    condition: 'Brand New',
    imageUrl: 'images/cat_electronics_audio_1794587380937.jpg',
    description: 'Rich wireless spatial audio with up to 40 hours of battery life, plush memory-foam ear cushions, and USB-C quick charge.',
    featured: true,
    createdAt: Date.now() - 30000,
  },
  {
    id: 'prod-beauty-1',
    name: 'Velvet Rose Eau de Parfum & Body Lotion Set',
    price: 42000,
    originalPrice: 50000,
    currency: 'NGN',
    categoryId: 'beauty',
    condition: 'Brand New',
    imageUrl: 'images/cat_beauty_skincare_1794587381738.jpg',
    description: 'Long-lasting floral amber fragrance paired with a hydrating silk body lotion for an effortless all-day glow.',
    featured: true,
    createdAt: Date.now() - 20000,
  },
  {
    id: 'prod-shoes-1',
    name: 'Classic White Leather Low-Top Sneakers',
    price: 54000,
    currency: 'NGN',
    categoryId: 'shoes',
    condition: 'Brand New',
    imageUrl: 'images/product_leather_sneakers_1794585722524.jpg',
    description: 'Clean everyday sneakers crafted with supple leather uppers, cushioned insoles, and durable rubber outsoles.',
    featured: false,
    createdAt: Date.now() - 10000,
  },
  {
    id: 'prod-watch-1',
    name: 'Minimalist Rose Gold Chrono Wristwatch',
    price: 68000,
    originalPrice: 78000,
    currency: 'NGN',
    categoryId: 'accessories',
    condition: 'Brand New',
    imageUrl: 'images/cat_accessories_watch_1794587382824.jpg',
    description: 'Scratch-resistant mineral crystal wristwatch with stainless steel strap and water-resistant everyday build.',
    featured: false,
    createdAt: Date.now() - 5000,
  },
];

const HERO_BANNERS = [
  {
    title: 'Smart Devices & Everyday Essentials',
    subtitle: 'Curated gadgets, perfumes, fashion & accessories with instant WhatsApp ordering.',
    imageUrl: 'images/banner_flagship_tech_1794585722545.jpg',
  },
  {
    title: 'Fresh Arrivals & Verified Deals',
    subtitle: 'Tap any item to inspect specifications and chat directly with our store team on WhatsApp.',
    imageUrl: 'images/campus_semester_deals_1794589722555.jpg',
  },
];

const state = {
  screen: 'buyer-home',
  previousScreen: 'buyer-home',
  selectedCategoryId: 'all',
  sidebarCategoryId: 'all',
  searchQuery: '',
  sortBy: 'featured',
  currency: localStorage.getItem(STORAGE_KEYS.currency) || 'NGN',
  bannerIndex: 0,
  categories: loadJson(STORAGE_KEYS.categories, DEFAULT_CATEGORIES),
  products: loadJson(STORAGE_KEYS.products, DEFAULT_PRODUCTS),
  favorites: loadJson(STORAGE_KEYS.favorites, []),
  settings: loadJson(STORAGE_KEYS.settings, {
    whatsappNumber: '+2348000000000',
    announcementText: 'Welcome to ONE STOP SHOP! Genuine gadgets, perfumes, lotions & accessories — order directly via WhatsApp!',
  }),
  selectedProduct: null,
  authMode: 'login',
  user: null,
  adminUnlocked: false,
  chatHistory: [],
  chatMessages: [
    {
      role: 'model',
      text: "Hi! I'm Max, your ONE STOP SHOP support assistant. Ask me anything about our gadgets, perfumes, body lotions, accessories, or how to order on WhatsApp!",
    },
  ],
  firebase: null,
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function sanitizeImageUrl(rawUrl) {
  const value = String(rawUrl || '').trim();
  if (!value) return 'images/welcome_marketplace_illustration_1794585721994.jpg';
  if (
    value.startsWith('https://') ||
    value.startsWith('http://') ||
    value.startsWith('images/') ||
    value.startsWith('data:image/')
  ) {
    return value;
  }
  return 'images/welcome_marketplace_illustration_1794585721994.jpg';
}

function formatPrice(amountNgn, targetCurrency = state.currency) {
  const num = Number(amountNgn) || 0;
  const rate = CURRENCY_RATES_FROM_NGN[targetCurrency] || 1;
  const converted = num * rate;
  const symbol = CURRENCY_SYMBOLS[targetCurrency] || '₦';
  const decimals = targetCurrency === 'NGN' ? 0 : 2;
  return `${symbol}${converted.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

function normalizePhoneDigits(raw) {
  return String(raw || '').replace(/[^\d]/g, '');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3200);
}

function setScreen(nextScreen) {
  if (nextScreen !== 'product-detail') {
    state.previousScreen = state.screen;
  }
  state.screen = nextScreen;

  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  const target = document.getElementById(`screen-${nextScreen}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.nav-link, .bottom-nav-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.screen === nextScreen);
  });

  window.scrollTo({ top: 0, behavior: 'smooth' });
  renderAll();
}

function getCategoryName(categoryId) {
  const match = state.categories.find((c) => c.id === categoryId);
  return match ? match.name : 'Uncategorized';
}

function buildProductCard(product) {
  const card = document.createElement('article');
  card.className = 'product-card';

  const media = document.createElement('div');
  media.className = 'product-card-media';
  media.addEventListener('click', () => openProductDetail(product));

  const img = document.createElement('img');
  img.src = sanitizeImageUrl(product.imageUrl);
  img.alt = product.name || 'Product';
  img.loading = 'lazy';
  media.appendChild(img);

  const hasSale = Number(product.originalPrice) > Number(product.price);
  if (hasSale) {
    const sale = document.createElement('span');
    sale.className = 'sale-badge';
    sale.textContent = 'SALE';
    media.appendChild(sale);
  }

  const isFav = state.favorites.includes(product.id);
  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = `fav-heart-btn ${isFav ? 'active' : ''}`;
  favBtn.setAttribute('aria-label', isFav ? 'Remove from favorites' : 'Save to favorites');
  favBtn.textContent = isFav ? '♥' : '♡';
  favBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleFavorite(product.id);
  });
  media.appendChild(favBtn);

  const body = document.createElement('div');
  body.className = 'product-card-body';
  body.addEventListener('click', () => openProductDetail(product));

  const title = document.createElement('h3');
  title.className = 'product-card-title';
  title.textContent = product.name;

  const meta = document.createElement('div');
  meta.className = 'product-card-meta';
  meta.textContent = `${getCategoryName(product.categoryId)} • ${product.condition || 'Brand New'}`;

  const priceRow = document.createElement('div');
  priceRow.className = 'product-price-row';

  const price = document.createElement('span');
  price.className = 'product-price';
  price.textContent = formatPrice(product.price);
  priceRow.appendChild(price);

  if (hasSale) {
    const orig = document.createElement('span');
    orig.className = 'product-original-price';
    orig.textContent = formatPrice(product.originalPrice);
    priceRow.appendChild(orig);
  }

  body.append(title, meta, priceRow);
  card.append(media, body);
  return card;
}

function toggleFavorite(productId) {
  if (!state.user) {
    showToast('Sign in to save favorites to your account.', 'info');
    setScreen('buyer-account');
    return;
  }
  if (state.favorites.includes(productId)) {
    state.favorites = state.favorites.filter((id) => id !== productId);
    showToast('Removed from Favorites', 'info');
  } else {
    state.favorites = [...state.favorites, productId];
    showToast('Added to Favorites', 'success');
  }
  saveJson(STORAGE_KEYS.favorites, state.favorites);
  renderAll();
}

function openProductDetail(product) {
  state.selectedProduct = product;
  setScreen('product-detail');
}

function renderAnnouncementAndBanner() {
  const text = state.settings.announcementText || 'Welcome to ONE STOP SHOP!';
  document.getElementById('announcement-text-a').textContent = text;
  document.getElementById('announcement-text-b').textContent = text;

  const banner = HERO_BANNERS[state.bannerIndex % HERO_BANNERS.length];
  document.getElementById('hero-img').src = banner.imageUrl;
  document.getElementById('hero-title').textContent = banner.title;
  document.getElementById('hero-subtitle').textContent = banner.subtitle;
}

function renderHome() {
  const strip = document.getElementById('home-category-strip');
  strip.textContent = '';

  const allChip = document.createElement('button');
  allChip.type = 'button';
  allChip.className = `cat-chip ${state.selectedCategoryId === 'all' ? 'active' : ''}`;
  allChip.textContent = `All Items (${state.products.length})`;
  allChip.addEventListener('click', () => {
    state.selectedCategoryId = 'all';
    renderHome();
  });
  strip.appendChild(allChip);

  state.categories.forEach((cat) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = `cat-chip ${state.selectedCategoryId === cat.id ? 'active' : ''}`;
    chip.addEventListener('click', () => {
      state.selectedCategoryId = cat.id;
      renderHome();
    });

    const thumb = document.createElement('span');
    thumb.className = 'cat-thumb';
    if (cat.imageUrl) {
      const img = document.createElement('img');
      img.src = sanitizeImageUrl(cat.imageUrl);
      img.alt = cat.name;
      thumb.appendChild(img);
    } else {
      thumb.textContent = cat.name.slice(0, 1).toUpperCase();
    }

    const label = document.createElement('span');
    label.textContent = cat.name;

    chip.append(thumb, label);
    strip.appendChild(chip);
  });

  const q = state.searchQuery.trim().toLowerCase();
  let filtered = state.products.filter((p) => {
    const matchesCat = state.selectedCategoryId === 'all' || p.categoryId === state.selectedCategoryId;
    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.description || '').toLowerCase().includes(q) ||
      getCategoryName(p.categoryId).toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  filtered = [...filtered].sort((a, b) => {
    if (state.sortBy === 'price-asc') return (a.price || 0) - (b.price || 0);
    if (state.sortBy === 'price-desc') return (b.price || 0) - (a.price || 0);
    if (state.sortBy === 'newest') return (b.createdAt || 0) - (a.createdAt || 0);
    return Number(Boolean(b.featured)) - Number(Boolean(a.featured));
  });

  document.getElementById('home-catalog-heading').textContent =
    state.selectedCategoryId === 'all' ? 'All Products' : getCategoryName(state.selectedCategoryId);
  document.getElementById('home-catalog-count').textContent =
    `${filtered.length} ${filtered.length === 1 ? 'product' : 'products'}`;

  document.getElementById('clear-filters-btn').classList.toggle(
    'hidden',
    state.selectedCategoryId === 'all' && !q
  );

  const grid = document.getElementById('home-product-grid');
  const empty = document.getElementById('home-empty-state');
  grid.textContent = '';

  if (filtered.length === 0) {
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    filtered.forEach((p) => grid.appendChild(buildProductCard(p)));
  }
}

function renderCategoriesScreen() {
  const sidebar = document.getElementById('categories-sidebar');
  sidebar.textContent = '';

  const items = [
    { id: 'all', name: 'All Items', imageUrl: '' },
    ...state.categories,
  ];

  items.forEach((cat) => {
    const count =
      cat.id === 'all'
        ? state.products.length
        : state.products.filter((p) => p.categoryId === cat.id).length;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sidebar-cat-btn ${state.sidebarCategoryId === cat.id ? 'active' : ''}`;
    btn.addEventListener('click', () => {
      state.sidebarCategoryId = cat.id;
      renderCategoriesScreen();
    });

    const thumb = document.createElement('span');
    thumb.className = 'cat-thumb';
    if (cat.imageUrl) {
      const img = document.createElement('img');
      img.src = sanitizeImageUrl(cat.imageUrl);
      img.alt = cat.name;
      thumb.appendChild(img);
    } else {
      thumb.textContent = cat.id === 'all' ? '★' : cat.name.slice(0, 1).toUpperCase();
    }

    const textWrap = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.className = 'sidebar-cat-name';
    nameEl.textContent = cat.name;

    const countEl = document.createElement('div');
    countEl.className = 'sidebar-cat-count';
    countEl.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;

    textWrap.append(nameEl, countEl);
    btn.append(thumb, textWrap);
    sidebar.appendChild(btn);
  });

  const visible =
    state.sidebarCategoryId === 'all'
      ? state.products
      : state.products.filter((p) => p.categoryId === state.sidebarCategoryId);

  document.getElementById('cat-selected-title').textContent =
    state.sidebarCategoryId === 'all' ? 'All Items' : getCategoryName(state.sidebarCategoryId);
  document.getElementById('cat-selected-count').textContent =
    `${visible.length} ${visible.length === 1 ? 'product' : 'products'}`;

  const grid = document.getElementById('categories-product-grid');
  grid.textContent = '';
  visible.forEach((p) => grid.appendChild(buildProductCard(p)));
}

function renderFavoritesScreen() {
  const favCount = state.favorites.length;
  ['fav-badge-desktop', 'fav-badge-mobile'].forEach((id) => {
    const el = document.getElementById(id);
    el.textContent = String(favCount);
    el.classList.toggle('hidden', favCount === 0);
  });

  const favProducts = state.products.filter((p) => state.favorites.includes(p.id));
  document.getElementById('fav-count-label').textContent = `${favProducts.length} saved`;

  const grid = document.getElementById('favorites-grid');
  const empty = document.getElementById('favorites-empty');
  grid.textContent = '';

  if (favProducts.length === 0) {
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    favProducts.forEach((p) => grid.appendChild(buildProductCard(p)));
  }
}

function renderProductDetail() {
  const product = state.selectedProduct;
  if (!product) return;

  document.getElementById('detail-img').src = sanitizeImageUrl(product.imageUrl);
  document.getElementById('detail-img').alt = product.name;
  document.getElementById('detail-category-badge').textContent = getCategoryName(product.categoryId);
  document.getElementById('detail-condition-badge').textContent = product.condition || 'Brand New';
  document.getElementById('detail-title').textContent = product.name;
  document.getElementById('detail-price').textContent = formatPrice(product.price);
  document.getElementById('detail-description').textContent = product.description || '';

  const hasSale = Number(product.originalPrice) > Number(product.price);
  document.getElementById('detail-sale-badge').classList.toggle('hidden', !hasSale);
  const origEl = document.getElementById('detail-original-price');
  origEl.classList.toggle('hidden', !hasSale);
  if (hasSale) origEl.textContent = formatPrice(product.originalPrice);

  const isFav = state.favorites.includes(product.id);
  document.getElementById('detail-fav-btn').textContent = isFav
    ? 'Saved in Favorites'
    : 'Save to Favorites';

  document.getElementById('detail-auth-hint').textContent = state.user
    ? `Signed in as ${state.user.email}. Ready to order via WhatsApp.`
    : 'Sign in required before placing a WhatsApp order.';
}

function renderAccountScreen() {
  const signedOut = document.getElementById('account-signed-out');
  const signedIn = document.getElementById('account-signed-in');

  if (state.user) {
    signedOut.classList.add('hidden');
    signedIn.classList.remove('hidden');
    const name = state.user.displayName || state.user.email.split('@')[0];
    document.getElementById('account-display-name').textContent = name;
    document.getElementById('account-email').textContent = state.user.email;
    document.getElementById('account-avatar').textContent = name.slice(0, 1).toUpperCase();
  } else {
    signedOut.classList.remove('hidden');
    signedIn.classList.add('hidden');
  }
}

function renderAdminScreen() {
  if (!state.adminUnlocked) return;

  const catSelect = document.getElementById('admin-prod-category');
  catSelect.textContent = '';
  state.categories.forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    catSelect.appendChild(opt);
  });

  const prodList = document.getElementById('admin-products-list');
  prodList.textContent = '';
  state.products.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'admin-row';

    const info = document.createElement('div');
    info.className = 'admin-row-info';

    const thumb = document.createElement('span');
    thumb.className = 'cat-thumb';
    const img = document.createElement('img');
    img.src = sanitizeImageUrl(p.imageUrl);
    img.alt = p.name;
    thumb.appendChild(img);

    const details = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = p.name;
    const sub = document.createElement('div');
    sub.className = 'muted-text';
    sub.textContent = `${formatPrice(p.price, 'NGN')} • ${getCategoryName(p.categoryId)}`;
    details.append(title, sub);
    info.append(thumb, details);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-danger';
    del.textContent = 'Delete';
    del.addEventListener('click', () => deleteProduct(p.id));

    row.append(info, del);
    prodList.appendChild(row);
  });

  const catList = document.getElementById('admin-categories-list');
  catList.textContent = '';
  state.categories.forEach((c) => {
    const row = document.createElement('div');
    row.className = 'admin-row';

    const info = document.createElement('div');
    info.className = 'admin-row-info';

    const thumb = document.createElement('span');
    thumb.className = 'cat-thumb';
    if (c.imageUrl) {
      const img = document.createElement('img');
      img.src = sanitizeImageUrl(c.imageUrl);
      img.alt = c.name;
      thumb.appendChild(img);
    } else {
      thumb.textContent = c.name.slice(0, 1).toUpperCase();
    }

    const name = document.createElement('strong');
    name.textContent = c.name;
    info.append(thumb, name);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-danger';
    del.textContent = 'Delete';
    del.addEventListener('click', () => deleteCategory(c.id));

    row.append(info, del);
    catList.appendChild(row);
  });

  document.getElementById('admin-whatsapp-input').value = state.settings.whatsappNumber || '';
  document.getElementById('admin-announcement-input').value = state.settings.announcementText || '';
}

function renderChatMessages() {
  const container = document.getElementById('ai-chat-messages');
  container.textContent = '';
  state.chatMessages.forEach((m) => {
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble ${m.role}`;
    bubble.textContent = m.text;
    container.appendChild(bubble);
  });
  container.scrollTop = container.scrollHeight;
}

function renderAll() {
  renderAnnouncementAndBanner();
  renderHome();
  renderCategoriesScreen();
  renderFavoritesScreen();
  renderProductDetail();
  renderAccountScreen();
  renderAdminScreen();
  renderChatMessages();
}

async function saveProduct(product) {
  state.products = [product, ...state.products];
  saveJson(STORAGE_KEYS.products, state.products);
  if (state.firebase?.db) {
    try {
      const { doc, setDoc } = state.firebase.fs;
      await setDoc(doc(state.firebase.db, 'products', product.id), product);
    } catch {
      // Local state still updated
    }
  }
  renderAll();
}

async function deleteProduct(productId) {
  state.products = state.products.filter((p) => p.id !== productId);
  saveJson(STORAGE_KEYS.products, state.products);
  if (state.firebase?.db) {
    try {
      const { doc, deleteDoc } = state.firebase.fs;
      await deleteDoc(doc(state.firebase.db, 'products', productId));
    } catch {
      // Ignore if offline
    }
  }
  showToast('Product removed.', 'info');
  renderAll();
}

async function saveCategory(cat) {
  state.categories = [...state.categories, cat];
  saveJson(STORAGE_KEYS.categories, state.categories);
  if (state.firebase?.db) {
    try {
      const { doc, setDoc } = state.firebase.fs;
      await setDoc(doc(state.firebase.db, 'categories', cat.id), cat);
    } catch {
      // Ignore if offline
    }
  }
  renderAll();
}

async function deleteCategory(categoryId) {
  state.categories = state.categories.filter((c) => c.id !== categoryId);
  saveJson(STORAGE_KEYS.categories, state.categories);
  if (state.firebase?.db) {
    try {
      const { doc, deleteDoc } = state.firebase.fs;
      await deleteDoc(doc(state.firebase.db, 'categories', categoryId));
    } catch {
      // Ignore if offline
    }
  }
  showToast('Category deleted.', 'info');
  renderAll();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

function openWhatsAppOrder(isCall) {
  if (!state.user) {
    showToast('Please sign in to place an order', 'error');
    setScreen('buyer-account');
    return;
  }
  const product = state.selectedProduct;
  if (!product) return;
  const digits = normalizePhoneDigits(state.settings.whatsappNumber) || '2348000000000';
  if (isCall) {
    window.location.href = `https://wa.me/${digits}`;
    return;
  }
  const text = `Hello ONE STOP SHOP! I'd like to order:\n*${product.name}*\nCondition: ${product.condition || 'Brand New'}\nPrice: ${formatPrice(product.price)}\nBuyer: ${state.user.email}`;
  const url = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
  window.location.href = url;
}

function getStaticFallbackChatReply(userText) {
  const lower = userText.toLowerCase();
  if (lower.includes('buy') || lower.includes('order')) {
    return 'Tap on the product you like, then tap the "Order on WhatsApp" button. It will automatically send the product details to our team!';
  }
  if (lower.includes('delivery') || lower.includes('ship') || lower.includes('fee')) {
    return 'Delivery details and fees are discussed directly on WhatsApp when you place your order. Tap "Order on WhatsApp" to chat with us!';
  }
  if (lower.includes('recommend') || lower.includes('perfume') || lower.includes('gadget')) {
    return 'Check out our Phones, Electronics, and Beauty & Perfumes sections right on the Home page!';
  }
  return 'Thanks for reaching out! Tap any product and choose "Order on WhatsApp" to speak directly with our store team.';
}

async function handleChatSend(messageText) {
  const trimmed = messageText.trim();
  if (!trimmed) return;

  state.chatMessages.push({ role: 'user', text: trimmed });
  renderChatMessages();

  try {
    const response = await fetch('/api/ai/help-chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: trimmed,
        history: state.chatHistory.slice(-10),
      }),
    });
    if (response.ok) {
      const data = await response.json();
      if (data.reply) {
        state.chatHistory.push({ role: 'user', text: trimmed }, { role: 'model', text: data.reply });
        state.chatMessages.push({ role: 'model', text: data.reply });
        renderChatMessages();
        return;
      }
    }
  } catch {
    // Fallback below when hosted purely statically without backend
  }

  const reply = getStaticFallbackChatReply(trimmed);
  state.chatMessages.push({ role: 'model', text: reply });
  renderChatMessages();
}

async function initFirebase() {
  if (!window.location.protocol.startsWith('http')) return;
  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import('https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js'),
      import('https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js'),
      import('https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js'),
    ]);
    const firebaseApp = appMod.initializeApp(FIREBASE_CONFIG);
    const auth = authMod.getAuth(firebaseApp);
    const db = fsMod.getFirestore(firebaseApp, FIRESTORE_DATABASE_ID);
    state.firebase = { auth, db, authMod, fs: fsMod };

    authMod.onAuthStateChanged(auth, (user) => {
      state.user = user ? { uid: user.uid, email: user.email || '', displayName: user.displayName || '' } : null;
      renderAll();
    });

    fsMod.onSnapshot(fsMod.collection(db, 'products'), (snap) => {
      if (!snap.empty) {
        state.products = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((p) => p && p.name && p.status !== 'rejected');
        renderAll();
      }
    });

    fsMod.onSnapshot(fsMod.collection(db, 'categories'), (snap) => {
      if (!snap.empty) {
        state.categories = snap.docs
          .map((d) => ({ id: d.id, ...d.data() }))
          .filter((c) => c && c.isActive !== false);
        renderAll();
      }
    });
  } catch {
    // Graceful offline / static fallback
  }
}

function wireEvents() {
  document.getElementById('brand-logo-btn').addEventListener('click', () => setScreen('buyer-home'));
  document.getElementById('view-all-categories-btn').addEventListener('click', () => setScreen('buyer-categories'));
  document.getElementById('fav-browse-btn').addEventListener('click', () => setScreen('buyer-home'));
  document.getElementById('detail-back-btn').addEventListener('click', () => setScreen(state.previousScreen || 'buyer-home'));

  document.querySelectorAll('.nav-link, .bottom-nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => setScreen(btn.dataset.screen));
  });

  document.getElementById('currency-select').value = state.currency;
  document.getElementById('currency-select').addEventListener('change', (e) => {
    state.currency = e.target.value;
    localStorage.setItem(STORAGE_KEYS.currency, state.currency);
    renderAll();
  });

  document.getElementById('home-sort-select').addEventListener('change', (e) => {
    state.sortBy = e.target.value;
    renderHome();
  });

  document.getElementById('clear-filters-btn').addEventListener('click', resetHomeFilters);
  document.getElementById('empty-reset-btn').addEventListener('click', resetHomeFilters);
  document.getElementById('hero-cta-btn').addEventListener('click', () => {
    document.getElementById('home-product-grid').scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('hero-prev-btn').addEventListener('click', () => {
    state.bannerIndex = (state.bannerIndex - 1 + HERO_BANNERS.length) % HERO_BANNERS.length;
    renderAnnouncementAndBanner();
  });
  document.getElementById('hero-next-btn').addEventListener('click', () => {
    state.bannerIndex = (state.bannerIndex + 1) % HERO_BANNERS.length;
    renderAnnouncementAndBanner();
  });

  document.getElementById('global-search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('global-search-input');
    const val = input.value.trim();
    if (val.toLowerCase() === 'admin120') {
      input.value = '';
      if (state.user && state.user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL) {
        state.adminUnlocked = true;
        setScreen('admin-console');
        return;
      }
      document.getElementById('admin-unlock-modal').classList.remove('hidden');
      return;
    }
    state.searchQuery = val;
    setScreen('buyer-home');
  });

  document.getElementById('admin-modal-close').addEventListener('click', () => {
    document.getElementById('admin-unlock-modal').classList.add('hidden');
  });

  document.getElementById('admin-unlock-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const passcode = document.getElementById('admin-passcode-input').value.trim();
    const savedPin = localStorage.getItem(STORAGE_KEYS.adminPin);
    if (!savedPin && passcode.length >= 4) {
      localStorage.setItem(STORAGE_KEYS.adminPin, passcode);
      state.adminUnlocked = true;
      document.getElementById('admin-unlock-modal').classList.add('hidden');
      showToast('Admin passcode set and unlocked!', 'success');
      setScreen('admin-console');
      return;
    }
    if (savedPin && passcode === savedPin) {
      state.adminUnlocked = true;
      document.getElementById('admin-unlock-modal').classList.add('hidden');
      setScreen('admin-console');
      return;
    }
    showToast('Invalid passcode.', 'error');
  });

  document.getElementById('order-whatsapp-btn').addEventListener('click', () => openWhatsAppOrder(false));
  document.getElementById('call-whatsapp-btn').addEventListener('click', () => openWhatsAppOrder(true));
  document.getElementById('detail-fav-btn').addEventListener('click', () => {
    if (state.selectedProduct) toggleFavorite(state.selectedProduct.id);
  });

  // Auth handlers
  document.getElementById('auth-mode-login').addEventListener('click', () => setAuthMode('login'));
  document.getElementById('auth-mode-signup').addEventListener('click', () => setAuthMode('signup'));

  document.getElementById('auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('auth-name').value.trim();
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;

    if (state.firebase?.auth) {
      try {
        const { auth, authMod } = state.firebase;
        if (state.authMode === 'signup') {
          const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
          if (name) await authMod.updateProfile(cred.user, { displayName: name });
        } else {
          await authMod.signInWithEmailAndPassword(auth, email, password);
        }
        showToast('Signed in successfully!', 'success');
        setScreen('buyer-home');
      } catch (err) {
        showToast(err.message || 'Authentication failed.', 'error');
      }
      return;
    }

    state.user = { uid: 'local-user', email, displayName: name || email.split('@')[0] };
    showToast('Signed in!', 'success');
    setScreen('buyer-home');
  });

  document.getElementById('google-signin-btn').addEventListener('click', async () => {
    if (!state.firebase?.auth) {
      showToast('Serve over https:// or http:// with Firebase enabled for Google Sign-In.', 'info');
      return;
    }
    try {
      const { auth, authMod } = state.firebase;
      await authMod.signInWithPopup(auth, new authMod.GoogleAuthProvider());
      showToast('Signed in with Google!', 'success');
      setScreen('buyer-home');
    } catch (err) {
      showToast(err.message || 'Google Sign-In failed.', 'error');
    }
  });

  document.getElementById('account-open-favs').addEventListener('click', () => setScreen('buyer-favorites'));
  document.getElementById('account-signout-btn').addEventListener('click', async () => {
    if (state.firebase?.auth) {
      await state.firebase.authMod.signOut(state.firebase.auth);
    }
    state.user = null;
    showToast('Signed out.', 'info');
    renderAll();
  });

  // Admin handlers
  document.getElementById('admin-exit-btn').addEventListener('click', () => setScreen('buyer-home'));
  document.getElementById('admin-lock-btn').addEventListener('click', () => {
    state.adminUnlocked = false;
    setScreen('buyer-home');
  });

  document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.admin-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`admin-panel-${btn.dataset.adminTab}`).classList.add('active');
    });
  });

  document.getElementById('admin-prod-upload-btn').addEventListener('click', () => {
    document.getElementById('admin-prod-file').click();
  });
  document.getElementById('admin-prod-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('admin-prod-image').value = await readFileAsDataUrl(file);
    showToast('Product image attached!', 'success');
  });

  document.getElementById('admin-cat-upload-btn').addEventListener('click', () => {
    document.getElementById('admin-cat-file').click();
  });
  document.getElementById('admin-cat-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    document.getElementById('admin-cat-image').value = await readFileAsDataUrl(file);
    showToast('Category image attached!', 'success');
  });

  document.getElementById('admin-add-product-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('admin-prod-title').value.trim();
    const categoryId = document.getElementById('admin-prod-category').value;
    const price = Number(document.getElementById('admin-prod-price').value);
    const origRaw = document.getElementById('admin-prod-original-price').value.trim();
    const condition = document.getElementById('admin-prod-condition').value;
    const imageUrl = document.getElementById('admin-prod-image').value.trim();
    const description = document.getElementById('admin-prod-desc').value.trim();

    await saveProduct({
      id: `prod-${Date.now()}`,
      name: title,
      categoryId,
      price,
      originalPrice: origRaw ? Number(origRaw) : undefined,
      currency: 'NGN',
      condition,
      imageUrl: sanitizeImageUrl(imageUrl),
      description,
      featured: true,
      status: 'live',
      createdAt: Date.now(),
    });
    e.target.reset();
    showToast(`Published "${title}"!`, 'success');
  });

  document.getElementById('admin-add-category-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('admin-cat-name').value.trim();
    const imageUrl = document.getElementById('admin-cat-image').value.trim();
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    await saveCategory({ id, name, slug: id, iconName: 'Tag', imageUrl, isActive: true });
    e.target.reset();
    showToast(`Added category "${name}"!`, 'success');
  });

  document.getElementById('admin-settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.settings.whatsappNumber = document.getElementById('admin-whatsapp-input').value.trim();
    state.settings.announcementText = document.getElementById('admin-announcement-input').value.trim();
    saveJson(STORAGE_KEYS.settings, state.settings);
    renderAnnouncementAndBanner();
    showToast('Store settings saved!', 'success');
  });

  // Floating Max Chat handlers
  document.getElementById('ai-chat-fab').addEventListener('click', () => {
    document.getElementById('ai-chat-backdrop').classList.remove('hidden');
  });
  document.getElementById('ai-chat-close').addEventListener('click', () => {
    document.getElementById('ai-chat-backdrop').classList.add('hidden');
  });
  document.getElementById('ai-chat-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'ai-chat-backdrop') {
      document.getElementById('ai-chat-backdrop').classList.add('hidden');
    }
  });
  document.querySelectorAll('.quick-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('ai-chat-input').value = chip.dataset.prompt;
    });
  });
  document.getElementById('ai-chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('ai-chat-input');
    const val = input.value;
    input.value = '';
    handleChatSend(val);
  });
}

function resetHomeFilters() {
  state.selectedCategoryId = 'all';
  state.searchQuery = '';
  document.getElementById('global-search-input').value = '';
  renderHome();
}

function setAuthMode(mode) {
  state.authMode = mode;
  document.getElementById('auth-mode-login').classList.toggle('active', mode === 'login');
  document.getElementById('auth-mode-signup').classList.toggle('active', mode === 'signup');
  document.getElementById('auth-name-field').classList.toggle('hidden', mode !== 'signup');
  document.getElementById('auth-submit-btn').textContent = mode === 'signup' ? 'Create Account' : 'Sign In';
}

document.addEventListener('DOMContentLoaded', () => {
  wireEvents();
  renderAll();
  initFirebase();
});
