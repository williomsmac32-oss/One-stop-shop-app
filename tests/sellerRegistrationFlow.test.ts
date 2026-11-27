import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createMarketplaceApiApp } from '../server/apiRouter.ts';
import { createOtpService } from '../server/otpService.ts';
import { createPhotoStorage } from '../server/photoStorage.ts';
import { createSellerApplicationStore } from '../server/sellerApplicationStore.ts';
import type { VerifiedFirebaseUser } from '../server/firebaseTokenVerifier.ts';
import { validateAndNormalizeWhatsApp } from '../src/utils/formatters.ts';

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

// Minimal valid 1x1 PNG encoded as base64 data URI
const VALID_PNG_BASE64 =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// Minimal WebP header ("RIFF" + 4 bytes + "WEBP" + 4 bytes) to test strict JPG/PNG enforcement on ID cards
const WEBP_HEADER_BASE64 =
  'data:image/webp;base64,' + Buffer.from('RIFF\x00\x00\x00\x00WEBPAAAA', 'latin1').toString('base64');

const USERS: Record<string, VerifiedFirebaseUser> = {
  'token-seller-1': {
    uid: 'seller_uid_1',
    email: 'seller1@fuotuoke.edu.ng',
    emailVerified: true,
    displayName: 'Adaeze Okafor',
  },
  'token-seller-2': {
    uid: 'seller_uid_2',
    email: 'seller2@fuotuoke.edu.ng',
    emailVerified: true,
    displayName: 'Chidi Eze',
  },
  'token-buyer-1': {
    uid: 'buyer_uid_1',
    email: 'buyer1@fuotuoke.edu.ng',
    emailVerified: true,
    displayName: 'Ordinary Buyer',
  },
  'token-unverified': {
    uid: 'seller_uid_unverified',
    email: 'unverified@example.com',
    emailVerified: false,
    displayName: 'Unverified User',
  },
  'token-admin': {
    uid: 'admin_uid_1',
    email: 'williomsmac17@gmail.com',
    emailVerified: true,
    displayName: 'Primary Admin',
  },
  'token-claim-admin': {
    uid: 'admin_uid_custom',
    email: 'staff-admin@fuotuoke.edu.ng',
    emailVerified: true,
    displayName: 'Custom Claim Admin',
    isCustomAdmin: true,
    roleClaim: 'admin',
  },
};

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'campus-market-reg-test-'));
  const sentOtps: Array<{ toEmail: string; code: string }> = [];

  const otpService = createOtpService({
    signingSecret: 'test-hmac-secret-for-unit-tests-only',
    dataDir: path.join(tmpDir, 'otp'),
    emailTransport: async ({ toEmail, code }) => {
      sentOtps.push({ toEmail, code });
      return { provider: 'MockTestMailer' };
    },
  });

  const photoStorage = createPhotoStorage(path.join(tmpDir, 'photos'));
  const applicationStore = createSellerApplicationStore(path.join(tmpDir, 'apps'));

  const app = createMarketplaceApiApp({
    otpService,
    photoStorage,
    applicationStore,
    verifyToken: async (authHeader?: string) => {
      const token = (authHeader || '').replace(/^Bearer\s+/i, '').trim();
      const user = USERS[token];
      if (!user) {
        throw new Error('Invalid or missing test auth token.');
      }
      return user;
    },
    getEmailStatus: () => ({
      configured: true,
      provider: 'smtp',
      fromEmail: 'noreply@campusmarket.test',
      missingVariables: [],
    }),
  });

  const server = app.listen(0);
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    let seller1PhotoUrl = '';
    let seller1IdCardUrl = '';
    let seller1Proof = '';
    let seller1PaymentRef = '';

    await test('Unauthenticated requests to protected seller & ID card endpoints return 401', async () => {
      const resPhoto = await fetch(`${baseUrl}/api/seller-photos`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      assert.equal(resPhoto.status, 401);

      const resIdCardPost = await fetch(`${baseUrl}/api/seller-id-cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      assert.equal(resIdCardPost.status, 401);

      const resIdCardGet = await fetch(`${baseUrl}/api/seller-id-cards/seller_uid_1`);
      assert.equal(resIdCardGet.status, 401);

      const resApp = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: 'No Auth' }),
      });
      assert.equal(resApp.status, 401);
    });

    await test('Protected seller profile photograph upload & role-based access control', async () => {
      const badRes = await fetch(`${baseUrl}/api/seller-photos`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: 'data:text/plain;base64,aGVsbG8=' }),
      });
      assert.equal(badRes.status, 400);

      const okRes = await fetch(`${baseUrl}/api/seller-photos`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as { photoUrl: string };
      assert.ok(okBody.photoUrl.startsWith('/api/seller-photos/seller_uid_1'));
      seller1PhotoUrl = okBody.photoUrl;

      const otherGet = await fetch(`${baseUrl}${seller1PhotoUrl}`, {
        headers: { Authorization: 'Bearer token-seller-2' },
      });
      assert.equal(otherGet.status, 403);

      const ownerGet = await fetch(`${baseUrl}${seller1PhotoUrl}`, {
        headers: { Authorization: 'Bearer token-seller-1' },
      });
      assert.equal(ownerGet.status, 200);
      assert.equal(ownerGet.headers.get('content-type'), 'image/png');

      const adminGet = await fetch(`${baseUrl}${seller1PhotoUrl}`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(adminGet.status, 200);
    });

    await test('University Student ID Card strictly requires JPG/JPEG/PNG and blocks buyers and other sellers', async () => {
      // WebP must be rejected for ID cards (strict JPG/JPEG/PNG requirement)
      const webpRes = await fetch(`${baseUrl}/api/seller-id-cards`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: WEBP_HEADER_BASE64 }),
      });
      assert.equal(webpRes.status, 400);

      // Valid PNG succeeds
      const okRes = await fetch(`${baseUrl}/api/seller-id-cards`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      assert.equal(okRes.status, 200);
      const okBody = (await okRes.json()) as { studentIdCardUrl: string };
      assert.ok(okBody.studentIdCardUrl.startsWith('/api/seller-id-cards/seller_uid_1'));
      seller1IdCardUrl = okBody.studentIdCardUrl;

      // Ordinary buyer gets 403
      const buyerGet = await fetch(`${baseUrl}${seller1IdCardUrl}`, {
        headers: { Authorization: 'Bearer token-buyer-1' },
      });
      assert.equal(buyerGet.status, 403);

      // Another seller gets 403
      const otherSellerGet = await fetch(`${baseUrl}${seller1IdCardUrl}`, {
        headers: { Authorization: 'Bearer token-seller-2' },
      });
      assert.equal(otherSellerGet.status, 403);

      // Owner gets 200
      const ownerGet = await fetch(`${baseUrl}${seller1IdCardUrl}`, {
        headers: { Authorization: 'Bearer token-seller-1' },
      });
      assert.equal(ownerGet.status, 200);
      assert.equal(ownerGet.headers.get('content-type'), 'image/png');

      // Primary Admin and Custom-Claim Admin get 200
      const adminGet = await fetch(`${baseUrl}${seller1IdCardUrl}`, {
        headers: { Authorization: 'Bearer token-admin' },
      });
      assert.equal(adminGet.status, 200);

      const claimAdminGet = await fetch(`${baseUrl}${seller1IdCardUrl}`, {
        headers: { Authorization: 'Bearer token-claim-admin' },
      });
      assert.equal(claimAdminGet.status, 200);
    });

    await test('Email verification supports both Google Firebase verified email and 6-digit OTP', async () => {
      const unverifiedRes = await fetch(`${baseUrl}/api/seller-otp/verify-firebase-email`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-unverified',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: 'unverified@example.com' }),
      });
      assert.equal(unverifiedRes.status, 403);

      const mismatchRes = await fetch(`${baseUrl}/api/seller-otp/verify-firebase-email`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: 'someoneelse@example.com' }),
      });
      assert.equal(mismatchRes.status, 403);

      const firebaseVerifiedRes = await fetch(`${baseUrl}/api/seller-otp/verify-firebase-email`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email: 'seller1@fuotuoke.edu.ng' }),
      });
      assert.equal(firebaseVerifiedRes.status, 200);
      const body1 = (await firebaseVerifiedRes.json()) as {
        verified: boolean;
        emailVerificationProof: string;
      };
      assert.equal(body1.verified, true);
      assert.ok(body1.emailVerificationProof.includes('.'));
      seller1Proof = body1.emailVerificationProof;

      const sendRes = await fetch(`${baseUrl}/api/seller-otp/send`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'seller2@fuotuoke.edu.ng',
          fullName: 'Chidi Eze',
        }),
      });
      assert.equal(sendRes.status, 200);
      assert.equal(sentOtps.length, 1);
      const issuedCode = sentOtps[0].code;
      assert.match(issuedCode, /^\d{6}$/);

      const wrongVerify = await fetch(`${baseUrl}/api/seller-otp/verify`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'seller2@fuotuoke.edu.ng',
          code: '000000',
        }),
      });
      assert.equal(wrongVerify.status, 400);

      const rightVerify = await fetch(`${baseUrl}/api/seller-otp/verify`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'seller2@fuotuoke.edu.ng',
          code: issuedCode,
        }),
      });
      assert.equal(rightVerify.status, 200);
      const verifyBody = (await rightVerify.json()) as {
        verified: boolean;
        emailVerificationProof: string;
      };
      assert.equal(verifyBody.verified, true);
      assert.ok(verifyBody.emailVerificationProof.length > 10);
    });

    await test('Seller application requires Student ID card photo (no matriculation text field), optional description, and prepares CM-PAY', async () => {
      // Missing studentIdCardUrl returns 400
      const missingIdCardRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Adaeze Okafor',
          email: 'seller1@fuotuoke.edu.ng',
          phoneNumber: '08012345678',
          studentIdCardUrl: '',
          profilePhotoUrl: seller1PhotoUrl,
          description: '',
          storeName: 'Adaeze Campus Closet',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348012345678',
          location: 'Otuoke Main Gate',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(missingIdCardRes.status, 400);

      // Public https URL for Student ID card must be rejected (must stay private/restricted)
      const publicIdCardRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Adaeze Okafor',
          email: 'seller1@fuotuoke.edu.ng',
          phoneNumber: '08012345678',
          studentIdCardUrl: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/id.png?alt=media',
          profilePhotoUrl: seller1PhotoUrl,
          description: '',
          storeName: 'Adaeze Campus Closet',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348012345678',
          location: 'Otuoke Main Gate',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(publicIdCardRes.status, 400);

      // Forged/unverified proof without verified email returns 403
      const unverifiedSaveRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-unverified',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Fake Seller',
          email: 'unverified@example.com',
          phoneNumber: '08012345678',
          studentIdCardUrl: '/api/seller-id-cards/seller_uid_unverified',
          profilePhotoUrl: '/api/seller-photos/seller_uid_unverified',
          description: '',
          storeName: 'Fake Store',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348012345678',
          location: 'West Campus',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(unverifiedSaveRes.status, 403);

      // Valid submission WITHOUT matriculation number text field and WITHOUT description succeeds
      const saveRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Adaeze Okafor',
          email: 'seller1@fuotuoke.edu.ng',
          phoneNumber: '08012345678',
          studentIdCardUrl: seller1IdCardUrl,
          profilePhotoUrl: seller1PhotoUrl,
          description: '',
          storeName: 'Adaeze Campus Closet',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348012345678',
          location: 'Otuoke Main Gate',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(saveRes.status, 200);
      const savedApp = (await saveRes.json()) as {
        sellerUid: string;
        studentIdCardUrl: string;
        description: string;
        emailVerified: boolean;
        sellerApplicationStatus: string;
        paymentStatus: string;
      };
      assert.equal(savedApp.sellerUid, 'seller_uid_1');
      assert.equal(savedApp.studentIdCardUrl, seller1IdCardUrl);
      assert.equal(savedApp.description, '');
      assert.equal(savedApp.emailVerified, true);
      assert.equal(savedApp.sellerApplicationStatus, 'awaiting_payment');
      assert.equal(savedApp.paymentStatus, 'unpaid');

      const prepRes = await fetch(`${baseUrl}/api/seller-payments/prepare`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: 'seller1@fuotuoke.edu.ng',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(prepRes.status, 200);
      const prepBody = (await prepRes.json()) as { paymentReference: string };
      assert.match(prepBody.paymentReference, /^CM-PAY-\d+-[A-F0-9]+$/);
      seller1PaymentRef = prepBody.paymentReference;

      const paySubmitRes = await fetch(`${baseUrl}/api/seller-applications/payment-submitted`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ paymentReference: seller1PaymentRef }),
      });
      assert.equal(paySubmitRes.status, 200);
      const paySubmitBody = (await paySubmitRes.json()) as {
        updated: boolean;
        application: {
          sellerApplicationStatus: string;
          paymentStatus: string;
          paymentReference: string;
        };
      };
      assert.equal(paySubmitBody.updated, true);
      assert.equal(paySubmitBody.application.sellerApplicationStatus, 'pending_verification');
      assert.equal(paySubmitBody.application.paymentStatus, 'pending');
      assert.equal(paySubmitBody.application.paymentReference, seller1PaymentRef);
    });

    await test('Duplicate registration, duplicate storeName, and admin custom-claim RBAC enforcement work', async () => {
      const photoRes2 = await fetch(`${baseUrl}/api/seller-photos`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      const photo2 = ((await photoRes2.json()) as { photoUrl: string }).photoUrl;

      const idCardRes2 = await fetch(`${baseUrl}/api/seller-id-cards`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ imageBase64: VALID_PNG_BASE64 }),
      });
      const idCard2 = ((await idCardRes2.json()) as { studentIdCardUrl: string }).studentIdCardUrl;

      // Seller 1 cannot re-submit pending_verification application (409)
      const dupSelfRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-1',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Adaeze Okafor',
          email: 'seller1@fuotuoke.edu.ng',
          phoneNumber: '08012345678',
          studentIdCardUrl: seller1IdCardUrl,
          profilePhotoUrl: seller1PhotoUrl,
          description: '',
          storeName: 'Adaeze Campus Closet',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348012345678',
          location: 'Otuoke Main Gate',
          emailVerificationProof: seller1Proof,
        }),
      });
      assert.equal(dupSelfRes.status, 409);

      // Seller 2 using Seller 1's Store Name is blocked with 409
      const dupStoreRes = await fetch(`${baseUrl}/api/seller-applications`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-seller-2',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName: 'Chidi Eze',
          email: 'seller2@fuotuoke.edu.ng',
          phoneNumber: '08098765432',
          studentIdCardUrl: idCard2,
          profilePhotoUrl: photo2,
          description: '',
          storeName: 'Adaeze Campus Closet',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348098765432',
          location: 'West Campus',
        }),
      });
      assert.equal(dupStoreRes.status, 409);

      // Ordinary buyer/seller fails /api/admin/verify -> authorized: false
      const buyerVerifyRes = await fetch(`${baseUrl}/api/admin/verify`, {
        headers: { Authorization: 'Bearer token-buyer-1' },
      });
      assert.equal(buyerVerifyRes.status, 200);
      const buyerVerify = (await buyerVerifyRes.json()) as { authorized: boolean };
      assert.equal(buyerVerify.authorized, false);

      // Custom-claim admin passes /api/admin/verify -> authorized: true
      const customVerifyRes = await fetch(`${baseUrl}/api/admin/verify`, {
        headers: { Authorization: 'Bearer token-claim-admin' },
      });
      assert.equal(customVerifyRes.status, 200);
      const customVerify = (await customVerifyRes.json()) as {
        authorized: boolean;
        isCustomAdmin: boolean;
      };
      assert.equal(customVerify.authorized, true);
      assert.equal(customVerify.isCustomAdmin, true);

      // Non-admin seller cannot list all applications (403)
      const nonAdminList = await fetch(`${baseUrl}/api/seller-applications`, {
        headers: { Authorization: 'Bearer token-seller-1' },
      });
      assert.equal(nonAdminList.status, 403);

      // Custom-claim admin can list applications and inspect Student ID card reference
      const adminList = await fetch(`${baseUrl}/api/seller-applications`, {
        headers: { Authorization: 'Bearer token-claim-admin' },
      });
      assert.equal(adminList.status, 200);
      const listBody = (await adminList.json()) as {
        applications: Array<{
          sellerUid: string;
          studentIdCardUrl: string;
          paymentReference?: string;
        }>;
      };
      assert.equal(listBody.applications.length, 1);
      assert.equal(listBody.applications[0].studentIdCardUrl, seller1IdCardUrl);
      assert.equal(listBody.applications[0].paymentReference, seller1PaymentRef);
    });

    await test('WhatsApp & Phone validation normalizes Nigerian numbers correctly', () => {
      const validLocal = validateAndNormalizeWhatsApp('08012345678');
      assert.equal(validLocal.valid, true);
      assert.equal(validLocal.normalized, '2348012345678');

      const validIntl = validateAndNormalizeWhatsApp('+2348123456789');
      assert.equal(validIntl.valid, true);
      assert.equal(validIntl.normalized, '2348123456789');

      const invalidShort = validateAndNormalizeWhatsApp('080123');
      assert.equal(invalidShort.valid, false);
    });

    await test('Firestore and Storage rules protect Student ID cards and support custom admin claims', () => {
      const firestoreRules = fs.readFileSync(
        path.resolve(process.cwd(), 'firestore.rules'),
        'utf8'
      );
      assert.ok(firestoreRules.includes("incoming().status == 'pending'"));
      assert.ok(firestoreRules.includes("incoming().sellerApplicationStatus == 'awaiting_payment'"));
      assert.ok(firestoreRules.includes('studentIdCardUrl'));
      assert.ok(firestoreRules.includes('request.auth.token.admin == true'));
      assert.ok(firestoreRules.includes('match /sellerPaymentClaims/{sellerId}'));

      const storageRules = fs.readFileSync(
        path.resolve(process.cwd(), 'storage.rules'),
        'utf8'
      );
      assert.ok(storageRules.includes('match /sellerStudentIdCards/{sellerId}/{fileName}'));
      assert.ok(storageRules.includes('request.auth.uid == sellerId'));
      assert.ok(storageRules.includes("request.auth.token.admin == true"));
      assert.ok(storageRules.includes("image/(jpeg|jpg|png)"));
    });

    await test('Protected fbstorage:// Student ID refs are scoped per seller UID and rejected applications can resubmit', () => {
      const storageApp = createSellerApplicationStore(path.join(tmpDir, 'apps-storage'));
      const validFirebasePhotoUrl =
        'https://firebasestorage.googleapis.com/v0/b/macro-ellipse-p83d0.firebasestorage.app/o/sellerProfilePhotos%2Fseller_uid_fb%2Fprofile_1.jpg?alt=media';
      const validProtectedIdCardRef =
        'fbstorage://sellerStudentIdCards/seller_uid_fb/student_id_1.jpg?fallbackUid=seller_uid_fb&v=1';

      const saved = storageApp.saveApplication({
        sellerUid: 'seller_uid_fb',
        fullName: 'Efe Thompson',
        email: 'efe@fuotuoke.edu.ng',
        phoneNumber: '08033334444',
        studentIdCardUrl: validProtectedIdCardRef,
        profilePhotoUrl: validFirebasePhotoUrl,
        description: '',
        storeName: 'Efe Accessories',
        universityId: 'fuo',
        universityCode: 'FUO',
        universityName: 'Federal University Otuoke',
        whatsappNumber: '2348033334444',
        location: 'Faculty of Science Gate',
        emailVerified: true,
        emailVerifiedAtMs: Date.now(),
      });
      assert.equal(saved.studentIdCardUrl, validProtectedIdCardRef);

      // Foreign UID in fbstorage:// Student ID card ref must be rejected
      assert.throws(() => {
        storageApp.saveApplication({
          sellerUid: 'seller_uid_other',
          fullName: 'Other User',
          email: 'other@fuotuoke.edu.ng',
          phoneNumber: '08055556666',
          studentIdCardUrl: validProtectedIdCardRef,
          profilePhotoUrl: '/api/seller-photos/seller_uid_other',
          description: '',
          storeName: 'Other Store',
          universityId: 'fuo',
          universityCode: 'FUO',
          universityName: 'Federal University Otuoke',
          whatsappNumber: '2348055556666',
          location: 'East Campus',
          emailVerified: true,
          emailVerifiedAtMs: Date.now(),
        });
      });

      // Rejected seller application can be updated and resubmitted safely
      storageApp.updateApplicationStatus({
        sellerUid: 'seller_uid_fb',
        sellerApplicationStatus: 'rejected',
        paymentStatus: 'rejected',
      });
      const resubmitted = storageApp.saveApplication({
        sellerUid: 'seller_uid_fb',
        fullName: 'Efe Thompson',
        email: 'efe@fuotuoke.edu.ng',
        phoneNumber: '08033334444',
        studentIdCardUrl: validProtectedIdCardRef,
        profilePhotoUrl: validFirebasePhotoUrl,
        description: 'Updated description after rejection',
        storeName: 'Efe Accessories',
        universityId: 'fuo',
        universityCode: 'FUO',
        universityName: 'Federal University Otuoke',
        whatsappNumber: '2348033334444',
        location: 'Faculty of Science Gate',
        emailVerified: true,
        emailVerifiedAtMs: Date.now(),
      });
      assert.equal(resubmitted.sellerApplicationStatus, 'awaiting_payment');
      assert.equal(resubmitted.paymentStatus, 'unpaid');
    });

    await test('OTP security: 10-min expiry, resend cooldown, max attempts lockout, single-use, & duplicate payment block', async () => {
      let simulatedNowMs = Date.UTC(2026, 4, 15, 10, 0, 0);
      const sentCodes: string[] = [];
      const timedOtp = createOtpService({
        signingSecret: 'simulated-clock-test-hmac-secret-123456',
        dataDir: path.join(tmpDir, 'otp-timed'),
        nowFn: () => simulatedNowMs,
        emailTransport: async ({ code }) => {
          sentCodes.push(code);
          return { provider: 'MockResend' };
        },
      });

      const send1 = await timedOtp.sendOtp({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        fullName: 'Timed Seller',
      });
      assert.equal(send1.expiresInSeconds, 600);
      assert.equal(sentCodes.length, 1);

      await assert.rejects(
        () =>
          timedOtp.sendOtp({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            fullName: 'Timed Seller',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 429 && err.code === 'RESEND_COOLDOWN'
      );

      simulatedNowMs += 10 * 60 * 1000 + 1000;
      assert.throws(
        () =>
          timedOtp.verifyOtp({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            code: sentCodes[0],
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 400 && err.code === 'OTP_EXPIRED'
      );

      await timedOtp.sendOtp({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        fullName: 'Timed Seller',
      });
      assert.equal(sentCodes.length, 2);
      for (let i = 0; i < 4; i++) {
        assert.throws(
          () =>
            timedOtp.verifyOtp({
              uid: 'uid_timed_1',
              email: 'timed1@fuotuoke.edu.ng',
              code: '999999',
            }),
          (err: { statusCode?: number; code?: string }) =>
            err.statusCode === 400 && err.code === 'INVALID_OTP'
        );
      }
      assert.throws(
        () =>
          timedOtp.verifyOtp({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            code: '999999',
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 429 && err.code === 'MAX_ATTEMPTS_EXCEEDED'
      );
      assert.throws(
        () =>
          timedOtp.verifyOtp({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            code: sentCodes[1],
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 429 && err.code === 'MAX_ATTEMPTS_EXCEEDED'
      );

      simulatedNowMs += 61 * 1000;
      await timedOtp.sendOtp({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        fullName: 'Timed Seller',
      });
      const validCode = sentCodes[2];
      const verified = timedOtp.verifyOtp({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        code: validCode,
      });
      assert.equal(verified.verified, true);

      assert.throws(
        () =>
          timedOtp.verifyOtp({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            code: validCode,
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 400 && err.code === 'OTP_NOT_FOUND'
      );

      const firstPrep = timedOtp.preparePaymentSubmission({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        emailVerificationProof: verified.emailVerificationProof,
        allowReuseForRetry: false,
      });
      assert.match(firstPrep.paymentReference, /^CM-PAY-\d+-[A-F0-9]+$/);

      assert.throws(
        () =>
          timedOtp.preparePaymentSubmission({
            uid: 'uid_timed_1',
            email: 'timed1@fuotuoke.edu.ng',
            emailVerificationProof: verified.emailVerificationProof,
            allowReuseForRetry: false,
          }),
        (err: { statusCode?: number; code?: string }) =>
          err.statusCode === 409 && err.code === 'DUPLICATE_PAYMENT_SUBMISSION'
      );

      const retryPrep = timedOtp.preparePaymentSubmission({
        uid: 'uid_timed_1',
        email: 'timed1@fuotuoke.edu.ng',
        emailVerificationProof: verified.emailVerificationProof,
        allowReuseForRetry: true,
      });
      assert.equal(retryPrep.paymentReference, firstPrep.paymentReference);
    });

    await test('Public /api/seller-otp/config never exposes secret API keys or signing secrets', async () => {
      const cfgRes = await fetch(`${baseUrl}/api/seller-otp/config`);
      assert.equal(cfgRes.status, 200);
      const rawText = await cfgRes.text();
      assert.ok(!rawText.includes('test-hmac-secret-for-unit-tests-only'));
      assert.ok(!rawText.includes('RESEND_API_KEY'));
      const parsed = JSON.parse(rawText) as { configured: boolean; provider: string | null };
      assert.equal(parsed.configured, true);
      assert.equal(parsed.provider, 'smtp');
    });
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\nTest Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests();
