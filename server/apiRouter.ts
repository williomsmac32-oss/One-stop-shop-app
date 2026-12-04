import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import {
  EmailProviderNotConfiguredError,
  getEmailProviderStatus,
} from './emailService.ts';
import {
  isAuthorizedAdminUser,
  PRIMARY_ADMIN_EMAIL,
  verifyFirebaseIdToken,
  type TokenVerifierFn,
  type VerifiedFirebaseUser,
} from './firebaseTokenVerifier.ts';
import {
  createOtpService,
  defaultOtpService,
  OtpServiceError,
} from './otpService.ts';
import {
  createPhotoStorage,
  defaultPhotoStorage,
  PhotoStorageError,
} from './photoStorage.ts';
import {
  createSellerApplicationStore,
  defaultSellerApplicationStore,
  SellerApplicationStoreError,
} from './sellerApplicationStore.ts';
import {
  GeminiServiceError,
  generateHelpChatReplyWithGemini,
  generateProductDescriptionWithGemini,
  streamHelpChatReplyWithGemini,
} from './geminiService.ts';
import {
  initializePaystackTransaction,
  PaystackServiceError,
  verifyPaystackTransaction,
} from './paystackService.ts';

export interface ApiRouterDeps {
  otpService?: ReturnType<typeof createOtpService>;
  photoStorage?: ReturnType<typeof createPhotoStorage>;
  applicationStore?: ReturnType<typeof createSellerApplicationStore>;
  verifyToken?: TokenVerifierFn;
  getEmailStatus?: typeof getEmailProviderStatus;
}

export function addOneCalendarMonthUtc(baseDate: Date): Date {
  const year = baseDate.getUTCFullYear();
  const month = baseDate.getUTCMonth();
  const day = baseDate.getUTCDate();
  const hours = baseDate.getUTCHours();
  const minutes = baseDate.getUTCMinutes();
  const seconds = baseDate.getUTCSeconds();
  const ms = baseDate.getUTCMilliseconds();

  const targetMonthIndex = month + 1;
  const targetYear = year + Math.floor(targetMonthIndex / 12);
  const targetMonth = targetMonthIndex % 12;
  const maxDayInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonth + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, maxDayInTargetMonth);

  return new Date(
    Date.UTC(targetYear, targetMonth, clampedDay, hours, minutes, seconds, ms)
  );
}

export function createMarketplaceApiApp(deps: ApiRouterDeps = {}) {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  const otpService = deps.otpService || defaultOtpService;
  const photoStorage = deps.photoStorage || defaultPhotoStorage;
  const applicationStore = deps.applicationStore || defaultSellerApplicationStore;
  const verifyToken = deps.verifyToken || verifyFirebaseIdToken;
  const getEmailStatus = deps.getEmailStatus || getEmailProviderStatus;

  async function requireAuthenticatedUser(
    req: Request,
    res: Response
  ): Promise<VerifiedFirebaseUser | null> {
    try {
      const user = await verifyToken(req.headers.authorization);
      return user;
    } catch (err) {
      res.status(401).json({
        error:
          err instanceof Error
            ? err.message
            : 'Authentication required to access this endpoint.',
        code: 'UNAUTHENTICATED',
      });
      return null;
    }
  }

  // Authoritative server UTC time endpoint (immune to client device clock changes)
  app.get('/api/server-time', (_req, res) => {
    const nowMs = Date.now();
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate'
    );
    res.json({
      serverNowMs: nowMs,
      serverIso: new Date(nowMs).toISOString(),
    });
  });

  // Authoritative server-side monthly subscription expiry calculator
  app.post('/api/subscription/calculate', (req, res) => {
    const serverNowMs = Date.now();
    const rawCurrentExpiry = req.body?.currentExpiryMs;
    const rawCurrentStart = req.body?.currentStartMs;
    const isRenewal = Boolean(req.body?.isRenewal);

    const currentExpiryMs =
      typeof rawCurrentExpiry === 'number' && Number.isFinite(rawCurrentExpiry)
        ? rawCurrentExpiry
        : null;
    const currentStartMs =
      typeof rawCurrentStart === 'number' && Number.isFinite(rawCurrentStart)
        ? rawCurrentStart
        : null;

    const isEarlyRenewal =
      isRenewal && currentExpiryMs !== null && currentExpiryMs > serverNowMs;

    const baseFromMs =
      isEarlyRenewal && currentExpiryMs ? currentExpiryMs : serverNowMs;
    const startMs =
      isEarlyRenewal && currentStartMs && currentStartMs > 0
        ? currentStartMs
        : serverNowMs;
    const expiryMs = addOneCalendarMonthUtc(new Date(baseFromMs)).getTime();

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverNowMs,
      startMs,
      expiryMs,
      baseFromMs,
      isEarlyRenewal,
      startIso: new Date(startMs).toISOString(),
      expiryIso: new Date(expiryMs).toISOString(),
    });
  });

  // Safe configuration inspection for email OTP delivery (never leaks secrets)
  app.get('/api/seller-otp/config', (_req, res) => {
    const status = getEmailStatus();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      configured: status.configured,
      provider: status.provider,
      missingVariables: status.missingVariables,
    });
  });

  // Check seller email OTP verification status for authenticated account
  app.get('/api/seller-otp/status', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.query.email || user.email || '').trim();
    if (!email) {
      res.status(400).json({ error: 'Email query parameter is required.', code: 'MISSING_EMAIL' });
      return;
    }

    const status = otpService.getStatus({ uid: user.uid, email });
    res.setHeader('Cache-Control', 'no-store');
    res.json(status);
  });

  // Send 6-digit numeric OTP to seller's email via external email provider
  app.post('/api/seller-otp/send', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.body?.email || '').trim();
    const fullName = String(req.body?.fullName || user.displayName || '').trim();

    try {
      const result = await otpService.sendOtp({
        uid: user.uid,
        email,
        fullName,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof EmailProviderNotConfiguredError) {
        res.status(503).json({
          error: err.message,
          code: err.code,
          missingVariables: err.missingVariables,
        });
        return;
      }
      if (err instanceof OtpServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          retryAfterSeconds: err.retryAfterSeconds,
          attemptsRemaining: err.attemptsRemaining,
        });
        return;
      }
      res.status(502).json({
        error:
          err instanceof Error
            ? err.message
            : 'Unable to dispatch verification email at this time.',
        code: 'EMAIL_DELIVERY_FAILED',
      });
    }
  });

  // Verify 6-digit OTP code and issue signed emailVerificationProof
  app.post('/api/seller-otp/verify', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.body?.email || '').trim();
    const code = String(req.body?.code || '').trim();

    try {
      const result = otpService.verifyOtp({
        uid: user.uid,
        email,
        code,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof OtpServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
          attemptsRemaining: err.attemptsRemaining,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to verify code right now.',
        code: 'VERIFY_FAILED',
      });
    }
  });

  // Verify seller email using server-validated Firebase Google Sign-In claim when matching account email
  app.post('/api/seller-otp/verify-firebase-email', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.body?.email || user.email || '').trim();
    try {
      const result = otpService.verifyFirebaseEmail({
        uid: user.uid,
        email,
        authenticatedEmail: user.email,
        firebaseEmailVerified: user.emailVerified,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof OtpServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to verify email right now.',
        code: 'VERIFY_FAILED',
      });
    }
  });

  // Validate OTP proof server-side and generate unique CM-PAY payment reference before Firestore claim write
  app.post('/api/seller-payments/prepare', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.body?.email || '').trim();
    const emailVerificationProof = String(req.body?.emailVerificationProof || '').trim();
    const allowReuseForRetry = Boolean(req.body?.allowReuseForRetry);

    try {
      const result = otpService.preparePaymentSubmission({
        uid: user.uid,
        email,
        emailVerificationProof,
        allowReuseForRetry,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof OtpServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to prepare payment submission.',
        code: 'PREPARE_FAILED',
      });
    }
  });

  // Protected seller profile photograph upload (authenticated owner only)
  app.post('/api/seller-photos', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const imageBase64 = String(req.body?.imageBase64 || '');
    try {
      const saved = photoStorage.saveSellerPhoto({
        sellerUid: user.uid,
        imageBase64,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(saved);
    } catch (err) {
      if (err instanceof PhotoStorageError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Failed to store seller profile photograph.',
        code: 'PHOTO_SAVE_FAILED',
      });
    }
  });

  // Protected seller profile photograph retrieval (STRICTLY owner or authorized admin; buyers/guests get 401/403)
  app.get('/api/seller-photos/:sellerUid', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const targetUid = String(req.params.sellerUid || '').trim();
    const isOwner = user.uid === targetUid;
    const isAdmin = isAuthorizedAdminUser(user);

    if (!isOwner && !isAdmin) {
      res.status(403).json({
        error: 'Access denied. Seller profile photographs are restricted to the seller and marketplace administrator.',
        code: 'FORBIDDEN',
      });
      return;
    }

    try {
      const photo = photoStorage.readSellerPhoto(targetUid);
      if (!photo) {
        res.status(404).json({
          error: 'Seller profile photograph not found.',
          code: 'NOT_FOUND',
        });
        return;
      }

      res.setHeader('Content-Type', photo.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(photo.buffer);
    } catch (err) {
      if (err instanceof PhotoStorageError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Failed to retrieve seller profile photograph.',
        code: 'PHOTO_READ_FAILED',
      });
    }
  });

  // Protected seller Student ID Card upload (authenticated owner only, JPG/JPEG/PNG strictly)
  app.post('/api/seller-id-cards', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const imageBase64 = String(req.body?.imageBase64 || '');
    try {
      const saved = photoStorage.saveSellerStudentIdCard({
        sellerUid: user.uid,
        imageBase64,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(saved);
    } catch (err) {
      if (err instanceof PhotoStorageError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Failed to store university Student ID card photograph.',
        code: 'ID_CARD_SAVE_FAILED',
      });
    }
  });

  // Protected seller Student ID Card retrieval (STRICTLY owner or authorized admin; buyers/other sellers get 401/403)
  app.get('/api/seller-id-cards/:sellerUid', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const targetUid = String(req.params.sellerUid || '').trim();
    const isOwner = user.uid === targetUid;
    const isAdmin = isAuthorizedAdminUser(user);

    if (!isOwner && !isAdmin) {
      res.status(403).json({
        error:
          'Access denied. University Student ID cards are private documents restricted to the applicant and authorized administrators.',
        code: 'FORBIDDEN',
      });
      return;
    }

    try {
      const card = photoStorage.readSellerStudentIdCard(targetUid);
      if (!card) {
        res.status(404).json({
          error: 'Student ID card photograph not found.',
          code: 'NOT_FOUND',
        });
        return;
      }

      res.setHeader('Content-Type', card.mimeType);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(card.buffer);
    } catch (err) {
      if (err instanceof PhotoStorageError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Failed to retrieve Student ID card photograph.',
        code: 'ID_CARD_READ_FAILED',
      });
    }
  });

  // Save/update authenticated seller registration metadata (including protected Student ID card, photo, verified email check)
  app.post('/api/seller-applications', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const email = String(req.body?.email || '').trim();
    const proof = String(req.body?.emailVerificationProof || '').trim();
    const otpStatus = email
      ? otpService.getStatus({ uid: user.uid, email })
      : { emailVerified: false, verifiedAtMs: null };
    const signedProof = proof && email
      ? otpService.verifySignedProof(user.uid, email, proof)
      : null;

    const isEmailVerified = Boolean(otpStatus.emailVerified || signedProof);
    const verifiedAtMs =
      signedProof?.verifiedAtMs || otpStatus.verifiedAtMs || null;

    try {
      const saved = applicationStore.saveApplication({
        sellerUid: user.uid,
        fullName: String(req.body?.fullName || ''),
        email,
        phoneNumber: String(req.body?.phoneNumber || ''),
        studentId:
          typeof req.body?.studentId === 'string' ? req.body.studentId : undefined,
        studentIdCardUrl: String(req.body?.studentIdCardUrl || ''),
        profilePhotoUrl: String(req.body?.profilePhotoUrl || ''),
        description:
          typeof req.body?.description === 'string' ? req.body.description : '',
        storeName: String(req.body?.storeName || ''),
        universityId: String(req.body?.universityId || 'fuo'),
        universityCode: String(req.body?.universityCode || 'FUO'),
        universityName: String(req.body?.universityName || 'Federal University Otuoke'),
        whatsappNumber: String(req.body?.whatsappNumber || ''),
        location: String(req.body?.location || ''),
        emailVerified: isEmailVerified,
        emailVerifiedAtMs: verifiedAtMs,
        sellerApplicationStatus: req.body?.sellerApplicationStatus === 'rejected'
          ? 'awaiting_payment'
          : undefined,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(saved);
    } catch (err) {
      if (err instanceof SellerApplicationStoreError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to save seller registration details.',
        code: 'APPLICATION_SAVE_FAILED',
      });
    }
  });

  // Update application payment status/reference when seller submits payment claim (never allows self-approval)
  app.post('/api/seller-applications/payment-submitted', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const paymentReference = String(req.body?.paymentReference || '').trim().slice(0, 128);
    const updated = applicationStore.updateApplicationStatus({
      sellerUid: user.uid,
      sellerApplicationStatus: 'pending_verification',
      paymentStatus: 'pending',
      paymentReference,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json({ updated: Boolean(updated), application: updated });
  });

  // Fetch authenticated seller's own application record
  app.get('/api/seller-applications/me', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const appRecord = applicationStore.getApplication(user.uid);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ application: appRecord });
  });

  // Server-verified administrator check (supports primary admin email, Firebase custom claims, and /admins/{uid})
  app.get('/api/admin/verify', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    const authorized = isAuthorizedAdminUser(user);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      authorized,
      uid: user.uid,
      email: user.email,
      emailVerified: user.emailVerified,
      isPrimaryAdmin:
        user.emailVerified &&
        user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase(),
      isCustomAdmin: Boolean(user.isCustomAdmin || user.roleClaim === 'admin'),
      isFirestoreAdmin: Boolean(user.isFirestoreAdmin),
    });
  });

  // Admin-only listing of all seller registration applications (includes protected ID card & photo URLs)
  app.get('/api/seller-applications', async (req, res) => {
    const user = await requireAuthenticatedUser(req, res);
    if (!user) return;

    if (!isAuthorizedAdminUser(user)) {
      res.status(403).json({
        error: 'Administrator access required.',
        code: 'FORBIDDEN',
      });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({ applications: applicationStore.listApplications() });
  });

  // Server-side Gemini product description generator for Admin Console
  app.post('/api/ai/generate-product-description', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await generateProductDescriptionWithGemini({
        title: typeof body.title === 'string' ? body.title : '',
        currentDescription:
          typeof body.currentDescription === 'string' ? body.currentDescription : '',
        imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : '',
        categoryName:
          typeof body.categoryName === 'string' ? body.categoryName : '',
        condition: typeof body.condition === 'string' ? body.condition : '',
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to generate product description. Please try again.',
        code: 'AI_GENERATION_FAILED',
      });
    }
  });

  // Server-side Gemini Help Center Chat endpoint (JSON fallback)
  app.post('/api/ai/help-chat', async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const result = await generateHelpChatReplyWithGemini({
        message: typeof body.message === 'string' ? body.message : '',
        history: Array.isArray(body.history) ? body.history : [],
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof GeminiServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to reach Help Center AI. Please try again.',
        code: 'AI_CHAT_FAILED',
      });
    }
  });

  // Real-time Server-Sent Events (SSE) streaming AI chat endpoint
  app.post('/api/ai/help-chat/stream', async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const input = {
      message: typeof body.message === 'string' ? body.message : '',
      history: Array.isArray(body.history) ? body.history : [],
    };

    let headersSent = false;
    try {
      const stream = streamHelpChatReplyWithGemini(input);
      for await (const delta of stream) {
        if (!headersSent) {
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          headersSent = true;
        }
        res.write(`data: ${JSON.stringify({ delta })}\n\n`);
      }

      if (!headersSent) {
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        headersSent = true;
      }
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err) {
      const statusCode = err instanceof GeminiServiceError ? err.statusCode : 500;
      const code = err instanceof GeminiServiceError ? err.code : 'AI_CHAT_FAILED';
      const message =
        err instanceof GeminiServiceError
          ? err.message
          : 'Unable to reach Help Center AI. Please try again.';

      if (!headersSent) {
        res.status(statusCode).json({ error: message, code });
        return;
      }
      res.write(`data: ${JSON.stringify({ error: message, code })}\n\n`);
      res.end();
    }
  });

  // Paystack transaction initialization (always forces NGN kobo charge on Paystack)
  app.post('/api/paystack/initialize', async (req, res) => {
    let buyerUid = '';
    let verifiedEmail = '';
    if (req.headers.authorization) {
      try {
        const verifiedUser = await verifyToken(req.headers.authorization);
        buyerUid = verifiedUser.uid;
        verifiedEmail = verifiedUser.email || '';
      } catch {
        // Optional auth enrichment; Paystack email is still validated below
      }
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = String(body.email || verifiedEmail || '').trim();
    const rawAmountNgn = Number(body.amountNgn);
    const rawAmountKobo = Number(body.amount);
    const amountNgn =
      Number.isFinite(rawAmountNgn) && rawAmountNgn > 0
        ? rawAmountNgn
        : Number.isFinite(rawAmountKobo) && rawAmountKobo > 0
        ? rawAmountKobo / 100
        : 0;

    try {
      const result = await initializePaystackTransaction({
        email,
        amountNgn,
        productId: typeof body.productId === 'string' ? body.productId : '',
        productName: typeof body.productName === 'string' ? body.productName : '',
        displayCurrency:
          typeof body.displayCurrency === 'string' ? body.displayCurrency : 'NGN',
        displayFormattedPrice:
          typeof body.displayFormattedPrice === 'string'
            ? body.displayFormattedPrice
            : '',
        country: typeof body.country === 'string' ? body.country : '',
        callbackUrl: typeof body.callbackUrl === 'string' ? body.callbackUrl : '',
        buyerUid,
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof PaystackServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to initialize Paystack checkout.',
        code: 'PAYSTACK_ERROR',
      });
    }
  });

  // Paystack transaction verification
  app.get('/api/paystack/verify/:reference', async (req, res) => {
    try {
      const reference = String(req.params.reference || '').trim();
      const result = await verifyPaystackTransaction(reference);
      res.setHeader('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      if (err instanceof PaystackServiceError) {
        res.status(err.statusCode).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      res.status(500).json({
        error: 'Unable to verify Paystack transaction.',
        code: 'PAYSTACK_VERIFY_FAILED',
      });
    }
  });

  // Download standalone HTML/CSS/JS archive or full source archive
  const sendZipArchive = (zipFilename: string, res: Response) => {
    const safeName = path.basename(zipFilename);
    const publicZip = path.resolve(process.cwd(), 'public', safeName);
    const distZip = path.resolve(process.cwd(), 'dist', safeName);
    const zipPath = fs.existsSync(publicZip) ? publicZip : distZip;
    if (!fs.existsSync(zipPath)) {
      res.status(404).json({ error: 'Archive not found.' });
      return;
    }
    res.download(zipPath, safeName);
  };

  app.get('/one-stop-shop-html.zip', (_req, res) =>
    sendZipArchive('one-stop-shop-html.zip', res)
  );
  app.get('/api/download/html-bundle', (_req, res) =>
    sendZipArchive('one-stop-shop-html.zip', res)
  );
  app.get('/one-stop-shop-full-source.zip', (_req, res) =>
    sendZipArchive('one-stop-shop-full-source.zip', res)
  );
  app.get('/api/download/full-source', (_req, res) =>
    sendZipArchive('one-stop-shop-full-source.zip', res)
  );

  return app;
}
