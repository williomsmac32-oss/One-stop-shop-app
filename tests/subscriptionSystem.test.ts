import assert from 'node:assert/strict';
import {
  addOneCalendarMonthUtc,
  calculateMonthlySubscriptionDates,
  evaluateSellerSubscription,
  resolveBuyerProductContact,
} from '../src/utils/subscription';
import {
  getTrustedServerNowMs,
  isServerTimeSynced,
  syncTrustedServerTime,
} from '../src/services/serverTimeService';
import { DIRTY_DOZEN_TESTS } from '../firestore.rules.test';
import {
  SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN,
  type PlatformSettings,
  type Product,
  type SellerProfile,
} from '../src/types/marketplace';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

const baseProduct: Product = {
  id: 'prod_test_1',
  sellerId: 'seller_real_1',
  storeName: 'ONE STOP SHOP Tech',
  sellerWhatsapp: '2348011112222',
  name: 'HP EliteBook 840 G8',
  description: '16GB RAM, 512GB NVMe SSD in neat condition.',
  price: 420000,
  currency: 'NGN',
  categoryId: 'laptops',
  categoryName: 'Laptops',
  imageUrl: 'https://example.com/laptop.jpg',
  stock: 4,
  availability: 'in_stock',
  status: 'approved',
  featured: false,
  popularityScore: 10,
};

const baseSettings: PlatformSettings = {
  id: 'homepage',
  heroTitle: 'Seasonal Deals',
  heroSubtitle: 'ONE STOP SHOP curated deals.',
  heroCtaLabel: 'Shop Now',
  promoBannerActive: true,
  companyWhatsappNumber: '2348099887766',
};

const unconfiguredSettings: PlatformSettings = {
  ...baseSettings,
  companyWhatsappNumber: '',
};

async function run(): Promise<void> {
  // Scenario 1 & 2: New seller awaiting payment / pending verification is not active
  await test('Scenario 1-2: Unpaid and pending verification sellers cannot publish or appear active', () => {
    assert.equal(SELLER_MONTHLY_SUBSCRIPTION_FEE_NGN, 2000);
    const awaitingSeller: SellerProfile = {
      uid: 'seller_new',
      storeName: 'Fresh Store',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'pending',
      sellerApplicationStatus: 'awaiting_payment',
      paymentStatus: 'unpaid',
      subscriptionStatus: 'inactive',
    };
    const evalAwaiting = evaluateSellerSubscription(awaitingSeller, Date.UTC(2026, 4, 10));
    assert.equal(evalAwaiting.isActive, false);
    assert.equal(evalAwaiting.status, 'inactive');

    const pendingSeller: SellerProfile = {
      ...awaitingSeller,
      sellerApplicationStatus: 'pending_verification',
      paymentStatus: 'pending',
      subscriptionStatus: 'pending',
    };
    const evalPending = evaluateSellerSubscription(pendingSeller, Date.UTC(2026, 4, 10));
    assert.equal(evalPending.isActive, false);
    assert.equal(evalPending.isPending, true);
    assert.equal(evalPending.status, 'pending');
  });

  // Scenario 3: Initial payment approval sets active status, start date, and +1 calendar month expiry
  await test('Scenario 3: Initial approval sets 1 calendar month subscription window', () => {
    const verifiedAtMs = Date.UTC(2026, 4, 10, 12, 0, 0); // May 10, 2026
    const calc = calculateMonthlySubscriptionDates({
      verifiedAtMs,
      isRenewal: false,
    });
    assert.equal(calc.startMs, verifiedAtMs);
    assert.equal(calc.expiryMs, Date.UTC(2026, 5, 10, 12, 0, 0)); // June 10, 2026
    assert.equal(calc.isEarlyRenewal, false);

    const activeSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'active',
      subscriptionStartDate: calc.startMs,
      subscriptionExpiryDate: calc.expiryMs,
    };

    const evaluated = evaluateSellerSubscription(activeSeller, Date.UTC(2026, 4, 20));
    assert.equal(evaluated.isActive, true);
    assert.equal(evaluated.isExpired, false);
    assert.equal(evaluated.status, 'active');
    assert.ok(evaluated.daysRemaining >= 20);
  });

  // Scenario 4, 5, 6: Active seller unlimited products & buyer routes directly to seller's current WhatsApp
  await test('Scenario 4-6: Active seller buyer contact routes directly to seller updated WhatsApp', () => {
    const nowMs = Date.UTC(2026, 4, 15);
    const activeSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348022223333', // seller updated their WhatsApp number
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'active',
      subscriptionStartDate: Date.UTC(2026, 4, 10),
      subscriptionExpiryDate: Date.UTC(2026, 5, 10),
    };

    const contact = resolveBuyerProductContact({
      product: baseProduct, // still has older snapshot 2348011112222; live seller profile takes precedence
      seller: activeSeller,
      platformSettings: baseSettings,
      trustedServerNowMs: nowMs,
      formattedDisplayPrice: '₦420,000',
    });

    assert.equal(contact.contactAvailable, true);
    assert.equal(contact.isRoutedToCompany, false);
    assert.equal(contact.isSellerExpired, false);
    assert.equal(contact.allowDirectCall, true);
    assert.equal(contact.targetNumberNormalized, '2348022223333');
    assert.ok(contact.whatsappUrl.startsWith('https://wa.me/2348022223333?text='));
    assert.equal(contact.telUrl, 'tel:+2348022223333');
  });

  // Scenario 7, 8, 9: Server-time expiration automatically revokes seller edit/publish rights
  await test('Scenario 7-9: Reaching expiration timestamp marks seller expired regardless of stale Firestore field', () => {
    const expiryMs = Date.UTC(2026, 5, 10, 12, 0, 0);
    const staleActiveSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'active', // stale flag in DB before sync
      subscriptionStartDate: Date.UTC(2026, 4, 10, 12, 0, 0),
      subscriptionExpiryDate: expiryMs,
    };

    // Exactly at expiry
    const evalAtExpiry = evaluateSellerSubscription(staleActiveSeller, expiryMs);
    assert.equal(evalAtExpiry.isActive, false);
    assert.equal(evalAtExpiry.isExpired, true);
    assert.equal(evalAtExpiry.status, 'expired');
    assert.equal(evalAtExpiry.daysRemaining, 0);
    assert.equal(evalAtExpiry.overdueInFirestore, true);
  });

  // Scenario 10 & 11: Expired seller products route buyer WhatsApp to ONE STOP SHOP company number
  await test('Scenario 10-11: Expired seller product routes to company WhatsApp with product enquiry and blocks personal call', () => {
    const expiryMs = Date.UTC(2026, 5, 10, 12, 0, 0);
    const expiredSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'expired',
      subscriptionStartDate: Date.UTC(2026, 4, 10, 12, 0, 0),
      subscriptionExpiryDate: expiryMs,
    };

    const contact = resolveBuyerProductContact({
      product: baseProduct,
      seller: expiredSeller,
      platformSettings: baseSettings,
      trustedServerNowMs: expiryMs + 60_000,
      formattedDisplayPrice: '₦420,000',
    });

    assert.equal(contact.contactAvailable, true);
    assert.equal(contact.isRoutedToCompany, true);
    assert.equal(contact.isSellerExpired, true);
    assert.equal(contact.allowDirectCall, false);
    assert.equal(contact.targetNumberNormalized, '2348099887766');
    assert.ok(contact.whatsappUrl.startsWith('https://wa.me/2348099887766?text='));
    assert.ok(!contact.whatsappUrl.includes('2348011112222'));
    assert.equal(
      contact.prefilledMessage,
      'Hello ONE STOP SHOP, I am interested in the HP EliteBook 840 G8 listed on your store. Please help me contact the seller or confirm availability.'
    );
    assert.ok(contact.notice?.includes('Seller availability must be confirmed through ONE STOP SHOP.'));
  });

  // Scenario 12: Missing company WhatsApp MUST NOT fall back to expired seller number
  await test('Scenario 12: Missing company WhatsApp disables contact and never leaks expired seller personal number', () => {
    const expiryMs = Date.UTC(2026, 5, 10, 12, 0, 0);
    const expiredSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'expired',
      subscriptionStartDate: Date.UTC(2026, 4, 10, 12, 0, 0),
      subscriptionExpiryDate: expiryMs,
    };

    const contact = resolveBuyerProductContact({
      product: baseProduct,
      seller: expiredSeller,
      platformSettings: unconfiguredSettings,
      trustedServerNowMs: expiryMs + 60_000,
      formattedDisplayPrice: '₦420,000',
    });

    assert.equal(contact.contactAvailable, false);
    assert.equal(contact.isRoutedToCompany, true);
    assert.equal(contact.isSellerExpired, true);
    assert.equal(contact.allowDirectCall, false);
    assert.equal(contact.whatsappUrl, '');
    assert.equal(contact.targetNumberNormalized, '');
    assert.ok(contact.unavailableReason?.includes('temporarily disabled'));
  });

  // Scenario 13, 14, 15: Pending renewal keeps expired state until admin approval; approval reactivates seller & restores seller WhatsApp
  await test('Scenario 13-15: Renewal pending stays expired; admin approval restarts 1 month and restores seller WhatsApp', () => {
    const oldExpiryMs = Date.UTC(2026, 5, 10, 12, 0, 0);
    const renewalPendingSeller: SellerProfile = {
      uid: 'seller_real_1',
      storeName: 'ONE STOP SHOP Tech',
      whatsappNumber: '2348011112222',
      location: 'Online Store',
      status: 'approved',
      sellerApplicationStatus: 'approved',
      paymentStatus: 'verified',
      subscriptionStatus: 'expired',
      renewalPaymentStatus: 'pending',
      subscriptionStartDate: Date.UTC(2026, 4, 10, 12, 0, 0),
      subscriptionExpiryDate: oldExpiryMs,
    };

    const renewalVerifyTimeMs = Date.UTC(2026, 5, 18, 9, 30, 0);
    // Before admin verifies: STILL expired
    const beforeApprovalEval = evaluateSellerSubscription(renewalPendingSeller, renewalVerifyTimeMs);
    assert.equal(beforeApprovalEval.isActive, false);
    assert.equal(beforeApprovalEval.isExpired, true);

    // Admin verifies expired renewal
    const renewalCalc = calculateMonthlySubscriptionDates({
      verifiedAtMs: renewalVerifyTimeMs,
      currentExpiryMs: oldExpiryMs,
      currentStartMs: Date.UTC(2026, 4, 10, 12, 0, 0),
      isRenewal: true,
    });
    assert.equal(renewalCalc.isEarlyRenewal, false);
    assert.equal(renewalCalc.startMs, renewalVerifyTimeMs);
    assert.equal(renewalCalc.expiryMs, Date.UTC(2026, 6, 18, 9, 30, 0));

    const renewedSeller: SellerProfile = {
      ...renewalPendingSeller,
      subscriptionStatus: 'active',
      renewalPaymentStatus: 'verified',
      subscriptionStartDate: renewalCalc.startMs,
      subscriptionExpiryDate: renewalCalc.expiryMs,
    };

    const afterEval = evaluateSellerSubscription(renewedSeller, renewalVerifyTimeMs + 1000);
    assert.equal(afterEval.isActive, true);

    const restoredContact = resolveBuyerProductContact({
      product: baseProduct,
      seller: renewedSeller,
      platformSettings: baseSettings,
      trustedServerNowMs: renewalVerifyTimeMs + 1000,
      formattedDisplayPrice: '₦420,000',
    });
    assert.equal(restoredContact.isRoutedToCompany, false);
    assert.equal(restoredContact.allowDirectCall, true);
    assert.equal(restoredContact.targetNumberNormalized, '2348011112222');
  });

  // Scenario 16: Early renewal extends from currentExpiryDate so seller keeps remaining paid days
  await test('Scenario 16: Early renewal extends 1 calendar month from existing expiry date', () => {
    const startMs = Date.UTC(2026, 4, 10, 12, 0, 0);
    const currentExpiryMs = Date.UTC(2026, 5, 10, 12, 0, 0); // June 10
    const earlyVerifyMs = Date.UTC(2026, 5, 5, 8, 0, 0); // June 5 (5 days remaining)

    const calc = calculateMonthlySubscriptionDates({
      verifiedAtMs: earlyVerifyMs,
      currentExpiryMs,
      currentStartMs: startMs,
      isRenewal: true,
    });

    assert.equal(calc.isEarlyRenewal, true);
    assert.equal(calc.startMs, startMs);
    assert.equal(calc.baseFromMs, currentExpiryMs);
    assert.equal(calc.expiryMs, Date.UTC(2026, 6, 10, 12, 0, 0)); // July 10
  });

  // Scenario 17: Calendar month edge cases (Jan 31 -> Feb 28/29, Mar 31 -> Apr 30, Dec -> Jan)
  await test('Scenario 17: Calendar-month end clamping works accurately across leap/non-leap years and year rollover', () => {
    const nonLeapJan31 = new Date(Date.UTC(2026, 0, 31, 14, 0, 0));
    assert.equal(addOneCalendarMonthUtc(nonLeapJan31).toISOString(), '2026-02-28T14:00:00.000Z');

    const leapJan31 = new Date(Date.UTC(2028, 0, 31, 14, 0, 0));
    assert.equal(addOneCalendarMonthUtc(leapJan31).toISOString(), '2028-02-29T14:00:00.000Z');

    const mar31 = new Date(Date.UTC(2026, 2, 31, 9, 15, 0));
    assert.equal(addOneCalendarMonthUtc(mar31).toISOString(), '2026-04-30T09:15:00.000Z');

    const dec20 = new Date(Date.UTC(2026, 11, 20, 10, 0, 0));
    assert.equal(addOneCalendarMonthUtc(dec20).toISOString(), '2027-01-20T10:00:00.000Z');
  });

  // Scenario 18: Server-time monotonic anchor ignores client device Date.now() spoofing & Security Rules cases verified
  await test('Scenario 18: Monotonic server time ignores Date.now() tampering & 22 adversarial rules defined', async () => {
    const originalFetch = globalThis.fetch;
    const originalDateNow = Date.now;
    const authoritativeServerNow = Date.UTC(2026, 5, 12, 10, 0, 0); // June 12, 2026

    try {
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ serverNowMs: authoritativeServerNow }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch;

      const synced = await syncTrustedServerTime();
      assert.equal(synced, authoritativeServerNow);
      assert.equal(isServerTimeSynced(), true);

      // Simulate user rewinding their device clock back by 30 days to May 13, 2026
      Date.now = () => Date.UTC(2026, 4, 13, 10, 0, 0);

      const trustedNow = getTrustedServerNowMs();
      assert.ok(
        trustedNow >= authoritativeServerNow,
        `Expected trustedNow (${trustedNow}) >= serverNow (${authoritativeServerNow}) even when Date.now() was spoofed backward`
      );

      // Seller expired June 10, 2026 -> must STILL evaluate expired despite device clock set to May 13
      const seller: SellerProfile = {
        uid: 'seller_tamper',
        storeName: 'Tamper Test Store',
        whatsappNumber: '2348011112222',
        location: 'Online Store',
        status: 'approved',
        sellerApplicationStatus: 'approved',
        paymentStatus: 'verified',
        subscriptionStatus: 'active',
        subscriptionStartDate: Date.UTC(2026, 4, 10, 10, 0, 0),
        subscriptionExpiryDate: Date.UTC(2026, 5, 10, 10, 0, 0),
      };
      const evalResult = evaluateSellerSubscription(seller, trustedNow);
      assert.equal(evalResult.isActive, false);
      assert.equal(evalResult.isExpired, true);

      assert.equal(DIRTY_DOZEN_TESTS.length, 22);
    } finally {
      globalThis.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  console.log(`\nSubscription Test Summary: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

run();
