# NovaMart Security Specification

## 1. Data Invariants
1. **Identity & Role Integrity**: A user document at `/users/{userId}` can only be created by the verified authenticated user (`request.auth.uid == userId`) with `role` restricted strictly to `'buyer'` or `'seller'`. Self-assignment to `'admin'` is forbidden. A user can never escalate or modify their `role` after creation; only a verified administrator can change roles.
2. **PII Isolation**: User documents (`/users/{userId}`) contain private PII (`email`) and are strictly readable (`get`) only by the owner (`request.auth.uid == userId`) or an administrator. Listing `/users` is strictly restricted to administrators. Buyer favorites reside in `/users/{userId}/favorites/{productId}` and are strictly private to the owner.
3. **Seller Onboarding & Storefront Control**: A seller storefront (`/sellers/{sellerId}`) can only be created by the owner after their `/users/{sellerId}` record exists, and MUST initialize with `status: 'pending'`. Sellers can update store details (`storeName`, `businessDescription`, `whatsappNumber`, `location`, `logoUrl`) only if their account is not `'suspended'`, and cannot alter their own `status`. Only administrators can approve, reject, or suspend sellers.
4. **Product Ownership & Approval Gate**: Every `/products/{productId}` MUST reference an existing seller (`/sellers/{sellerId}`) and an existing category (`/categories/{categoryId}`). Newly created products MUST have `sellerId == request.auth.uid`, `status == 'pending'`, `featured == false`, and `popularityScore == 0`.
5. **Re-Review on Seller Edit**: If a seller edits any field on their own product (including an already `'approved'` product), the product's `status` MUST transition back to `'pending'` so the edited version is reviewed by an administrator before appearing in the public marketplace.
6. **Public Marketplace Read Boundary**: Unauthenticated and buyer queries on `/products` are enforced at the rule level (`resource.data.status == 'approved'`) so pending or rejected products are never exposed to buyers.
7. **Immutable Audit Trail**: All administrative moderation actions write to `/auditLogs/{logId}`. Audit logs are append-only for administrators and can never be updated or deleted.
8. **Temporal & Volumetric Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`. All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all strings and arrays enforce strict size bounds.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Privilege Escalation on Create (`users`)**: Buyer attempts `setDoc('/users/uid1', { uid: 'uid1', role: 'admin', ... })` -> `PERMISSION_DENIED`.
2. **Role Mutation on Update (`users`)**: Buyer attempts `updateDoc('/users/uid1', { role: 'seller', updatedAt: serverTimestamp() })` -> `PERMISSION_DENIED`.
3. **PII Cross-Read (`users`)**: Authenticated user A attempts `getDoc('/users/uid2')` or `getDocs('/users')` -> `PERMISSION_DENIED`.
4. **Self-Approving Seller (`sellers`)**: Seller attempts `setDoc('/sellers/uid1', { status: 'approved', ... })` -> `PERMISSION_DENIED`.
5. **Buyer Uploading Product (`products`)**: User without a `/sellers/{uid}` profile attempts `setDoc('/products/p1', ...)` -> `PERMISSION_DENIED`.
6. **Product Ownership Spoofing (`products`)**: Seller A attempts `setDoc('/products/p1', { sellerId: 'sellerB', ... })` -> `PERMISSION_DENIED`.
7. **Self-Publishing Product (`products`)**: Seller attempts to create or update a product with `status: 'approved'` or `featured: true` -> `PERMISSION_DENIED`.
8. **Shadow / Ghost Field Injection (`products`)**: Seller attempts `updateDoc('/products/p1', { name: 'Valid', adminOverride: true, ... })` -> `PERMISSION_DENIED`.
9. **Unapproved Product Listing Scrape (`products`)**: Guest or buyer executes `getDocs(collection(db, 'products'))` without `where('status', '==', 'approved')` -> `PERMISSION_DENIED`.
10. **Category / Banner Tampering (`categories`, `platformSettings`)**: Non-admin seller or buyer attempts to create or modify a category or homepage banner -> `PERMISSION_DENIED`.
11. **Audit Log Tampering (`auditLogs`)**: Admin or non-admin attempts `updateDoc` or `deleteDoc` on `/auditLogs/{logId}` -> `PERMISSION_DENIED`.
12. **ID & Value Poisoning (`products`)**: Malicious client attempts `setDoc('/products/bad$id..', { price: -500, images: [] })` -> `PERMISSION_DENIED`.
