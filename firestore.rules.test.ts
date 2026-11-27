/**
 * NovaMart Firestore Security Rules Verification Suite
 * Covers the "Dirty Dozen" adversarial payloads and authorized Buyer/Seller/Admin flows.
 * Run against Firebase Rules Emulator when available.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  collection: string;
  actor: 'guest' | 'buyer' | 'seller' | 'suspendedSeller' | 'admin';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOW';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Privilege Escalation on Create (role: admin)',
    collection: 'users/buyer1',
    actor: 'buyer',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'buyer1',
      displayName: 'Mallory',
      email: 'mallory@example.com',
      photoURL: '',
      role: 'admin',
    },
  },
  {
    id: 2,
    name: 'Role Mutation on Update (buyer -> seller)',
    collection: 'users/buyer1',
    actor: 'buyer',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      role: 'seller',
    },
  },
  {
    id: 3,
    name: 'PII Cross-Read on Another User',
    collection: 'users/buyer2',
    actor: 'buyer',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Self-Approving Seller on Registration',
    collection: 'sellers/seller1',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      uid: 'seller1',
      storeName: 'Rogue Store',
      whatsappNumber: '2348012345678',
      location: 'Lagos',
      status: 'approved',
    },
  },
  {
    id: 5,
    name: 'Buyer Attempting Product Creation',
    collection: 'products/prod_hack1',
    actor: 'buyer',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'prod_hack1',
      sellerId: 'buyer1',
      name: 'Unauthorized Item',
      price: 5000,
      status: 'pending',
    },
  },
  {
    id: 6,
    name: 'Product Ownership Spoofing',
    collection: 'products/prod_spoof',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'prod_spoof',
      sellerId: 'other_seller',
      status: 'pending',
    },
  },
  {
    id: 7,
    name: 'Seller Self-Publishing Product (status: approved)',
    collection: 'products/prod_self_pub',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'prod_self_pub',
      sellerId: 'seller1',
      status: 'approved',
      featured: true,
    },
  },
  {
    id: 8,
    name: 'Shadow / Ghost Field Injection on Product Update',
    collection: 'products/prod_1',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      name: 'Updated Name',
      status: 'pending',
      ghostOverride: true,
    },
  },
  {
    id: 9,
    name: 'Unfiltered Public List Query for Pending Products',
    collection: 'products',
    actor: 'guest',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Non-Admin Modifying Categories or Banners',
    collection: 'categories/phones',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      name: 'Hacked Category',
    },
  },
  {
    id: 11,
    name: 'Audit Log Mutation / Deletion Attempt',
    collection: 'auditLogs/log_1',
    actor: 'admin',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'ID & Value Poisoning (Negative Price / Empty Image)',
    collection: 'products/bad$id',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'bad$id',
      price: -100,
      imageUrl: '',
    },
  },
  {
    id: 13,
    name: 'Seller Self-Verifying ₦2,000 Payment Claim',
    collection: 'sellerPaymentClaims/seller1',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      sellerUid: 'seller1',
      amount: 2000,
      currency: 'NGN',
      paymentStatus: 'verified',
      sellerApplicationStatus: 'approved',
    },
  },
  {
    id: 14,
    name: 'Non-Admin Updating Company Bank Details in platformSettings',
    collection: 'platformSettings/homepage',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      bankName: 'Hijacked Bank',
      accountNumber: '0000000000',
    },
  },
  {
    id: 15,
    name: 'Pending Unverified Seller Attempting Product Publication',
    collection: 'products/prod_unverified',
    actor: 'buyer',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'prod_unverified',
      sellerId: 'pending_seller',
      status: 'approved',
    },
  },
  {
    id: 16,
    name: 'Duplicate Payment Claim Overwrite When Pending',
    collection: 'sellerPaymentClaims/seller1',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      paymentStatus: 'pending',
      sellerApplicationStatus: 'pending_verification',
    },
  },
  {
    id: 17,
    name: 'Expired Seller Attempting Product Creation',
    collection: 'products/prod_expired_create',
    actor: 'seller',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'prod_expired_create',
      sellerId: 'expired_seller',
      status: 'approved',
    },
  },
  {
    id: 18,
    name: 'Expired Seller Attempting Product Edit or Delete',
    collection: 'products/prod_expired_item',
    actor: 'seller',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 19,
    name: 'Expired Seller Attempting Store WhatsApp Edit',
    collection: 'sellers/expired_seller',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      whatsappNumber: '2348099999999',
    },
  },
  {
    id: 20,
    name: 'Seller Attempting Self-Extension of subscriptionExpiryDate',
    collection: 'sellers/seller1',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      subscriptionStatus: 'active',
      subscriptionExpiryDate: '2099-01-01T00:00:00Z',
    },
  },
  {
    id: 21,
    name: 'Duplicate Approval on Already Verified Subscription Payment Ledger Record',
    collection: 'subscriptionPayments/subpay_verified_1',
    actor: 'admin',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      paymentStatus: 'verified',
    },
  },
  {
    id: 22,
    name: 'Non-Admin Updating Official companyWhatsappNumber in platformSettings',
    collection: 'platformSettings/homepage',
    actor: 'seller',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: {
      companyWhatsappNumber: '2348000000000',
    },
  },
];
