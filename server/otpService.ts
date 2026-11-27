import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EmailProviderNotConfiguredError,
  getEmailProviderStatus,
  sendSellerOtpEmail,
  type EmailTransportFn,
} from './emailService.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const OTP_EXPIRY_MINUTES = 10;
export const OTP_TTL_MS = OTP_EXPIRY_MINUTES * 60 * 1000;
export const RESEND_COOLDOWN_MS = 60 * 1000;
export const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const MAX_SENDS_PER_WINDOW = 5;
export const MAX_VERIFY_ATTEMPTS = 5;
export const VERIFIED_EMAIL_PROOF_TTL_MS = 60 * 60 * 1000;

interface ActiveOtpChallenge {
  challengeId: string;
  uid: string;
  email: string;
  salt: string;
  codeHash: string;
  createdAtMs: number;
  expiresAtMs: number;
  attempts: number;
  consumed: boolean;
}

interface VerifiedEmailRecord {
  uid: string;
  email: string;
  verifiedAtMs: number;
  expiresAtMs: number;
  proofNonce: string;
  issuedPaymentReference?: string;
  issuedPaymentProofNonce?: string;
}

interface PersistedOtpStore {
  challenges: Record<string, ActiveOtpChallenge>;
  sendHistory: Record<string, number[]>;
  verifiedEmails: Record<string, VerifiedEmailRecord>;
  usedReferences: Record<string, { uid: string; email: string; createdAtMs: number }>;
}

export class OtpServiceError extends Error {
  statusCode: number;
  code: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;

  constructor(
    message: string,
    statusCode: number,
    code: string,
    extras?: { retryAfterSeconds?: number; attemptsRemaining?: number }
  ) {
    super(message);
    this.name = 'OtpServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.retryAfterSeconds = extras?.retryAfterSeconds;
    this.attemptsRemaining = extras?.attemptsRemaining;
  }
}

export interface SendOtpResult {
  sent: true;
  email: string;
  provider: string;
  expiresAtMs: number;
  expiresInSeconds: number;
  cooldownSeconds: number;
}

export interface VerifyOtpResult {
  verified: true;
  email: string;
  verifiedAtMs: number;
  expiresAtMs: number;
  emailVerificationProof: string;
}

export interface OtpStatusResult {
  email: string;
  emailVerified: boolean;
  verifiedAtMs: number | null;
  cooldownRemainingSeconds: number;
  pendingExpiresAtMs: number | null;
  remainingSendsInWindow: number;
}

export interface PreparePaymentResult {
  paymentReference: string;
  email: string;
  verifiedAtMs: number;
  issuedAtMs: number;
}

export interface OtpServiceOptions {
  dataDir?: string;
  signingSecret?: string;
  nowFn?: () => number;
  emailTransport?: EmailTransportFn;
}

export function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmailFormat(email: string): boolean {
  const clean = email.trim();
  return clean.length >= 5 && clean.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

function formatUtcDateCompact(ms: number): string {
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

export function createOtpService(options: OtpServiceOptions = {}) {
  const dataDir = options.dataDir || path.resolve(__dirname, '../.data');
  const storeFilePath = path.join(dataDir, 'seller-otp-store.json');
  const secretFilePath = path.join(dataDir, 'server-secret.key');
  const nowFn = options.nowFn || (() => Date.now());

  function ensureDataDir(): void {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    }
  }

  function resolveSigningSecret(): string {
    const envSecret = (options.signingSecret || process.env.OTP_SIGNING_SECRET || '').trim();
    if (envSecret.length >= 32) {
      return envSecret;
    }
    ensureDataDir();
    if (fs.existsSync(secretFilePath)) {
      const saved = fs.readFileSync(secretFilePath, 'utf8').trim();
      if (saved.length >= 32) {
        return saved;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFilePath, generated, { mode: 0o600 });
    return generated;
  }

  const signingSecret = resolveSigningSecret();

  function loadStore(): PersistedOtpStore {
    ensureDataDir();
    if (!fs.existsSync(storeFilePath)) {
      return {
        challenges: {},
        sendHistory: {},
        verifiedEmails: {},
        usedReferences: {},
      };
    }
    try {
      const raw = fs.readFileSync(storeFilePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedOtpStore>;
      return {
        challenges: parsed.challenges || {},
        sendHistory: parsed.sendHistory || {},
        verifiedEmails: parsed.verifiedEmails || {},
        usedReferences: parsed.usedReferences || {},
      };
    } catch {
      return {
        challenges: {},
        sendHistory: {},
        verifiedEmails: {},
        usedReferences: {},
      };
    }
  }

  function saveStore(store: PersistedOtpStore): void {
    ensureDataDir();
    const tmpPath = `${storeFilePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, storeFilePath);
  }

  function hashOtpCode(challengeId: string, salt: string, code: string): string {
    return crypto
      .createHmac('sha256', signingSecret)
      .update(`${challengeId}:${salt}:${code}`)
      .digest('hex');
  }

  function signProofPayload(payload: {
    uid: string;
    email: string;
    verifiedAtMs: number;
    expiresAtMs: number;
    nonce: string;
  }): string {
    const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const signature = crypto
      .createHmac('sha256', signingSecret)
      .update(encodedPayload)
      .digest('base64url');
    return `${encodedPayload}.${signature}`;
  }

  function verifySignedProof(
    uid: string,
    rawEmail: string,
    proof: string
  ): {
    uid: string;
    email: string;
    verifiedAtMs: number;
    expiresAtMs: number;
    nonce: string;
  } | null {
    if (!proof || typeof proof !== 'string') return null;
    const parts = proof.split('.');
    if (parts.length !== 2) return null;
    const [encodedPayload, signature] = parts;
    if (!encodedPayload || !signature) return null;

    const expectedSig = crypto
      .createHmac('sha256', signingSecret)
      .update(encodedPayload)
      .digest('base64url');

    const sigBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
      return null;
    }

    try {
      const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as {
        uid?: string;
        email?: string;
        verifiedAtMs?: number;
        expiresAtMs?: number;
        nonce?: string;
      };
      const normalizedEmail = normalizeEmailAddress(rawEmail);
      if (
        !parsed.uid ||
        parsed.uid !== uid ||
        !parsed.email ||
        normalizeEmailAddress(parsed.email) !== normalizedEmail ||
        typeof parsed.expiresAtMs !== 'number' ||
        nowFn() >= parsed.expiresAtMs ||
        typeof parsed.verifiedAtMs !== 'number' ||
        !parsed.nonce
      ) {
        return null;
      }
      return {
        uid: parsed.uid,
        email: parsed.email,
        verifiedAtMs: parsed.verifiedAtMs,
        expiresAtMs: parsed.expiresAtMs,
        nonce: parsed.nonce,
      };
    } catch {
      return null;
    }
  }

  function makeKey(uid: string, email: string): string {
    return `${uid}::${normalizeEmailAddress(email)}`;
  }

  function pruneStaleEntries(store: PersistedOtpStore, nowMs: number): void {
    for (const [key, ch] of Object.entries(store.challenges)) {
      if (ch.consumed || nowMs >= ch.expiresAtMs + 60 * 60 * 1000) {
        delete store.challenges[key];
      }
    }
    for (const [uid, timestamps] of Object.entries(store.sendHistory)) {
      const recent = timestamps.filter((t) => nowMs - t < RATE_LIMIT_WINDOW_MS);
      if (recent.length === 0) {
        delete store.sendHistory[uid];
      } else {
        store.sendHistory[uid] = recent;
      }
    }
    for (const [key, rec] of Object.entries(store.verifiedEmails)) {
      if (nowMs >= rec.expiresAtMs) {
        delete store.verifiedEmails[key];
      }
    }
  }

  async function sendOtp(params: {
    uid: string;
    email: string;
    fullName: string;
  }): Promise<SendOtpResult> {
    const cleanEmail = normalizeEmailAddress(params.email);
    if (!isValidEmailFormat(cleanEmail)) {
      throw new OtpServiceError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
    }

    const nowMs = nowFn();
    const store = loadStore();
    pruneStaleEntries(store, nowMs);

    const recentSends = (store.sendHistory[params.uid] || []).filter(
      (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
    );

    if (recentSends.length > 0) {
      const lastSentMs = recentSends[recentSends.length - 1];
      const elapsedSinceLast = nowMs - lastSentMs;
      if (elapsedSinceLast < RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.max(
          1,
          Math.ceil((RESEND_COOLDOWN_MS - elapsedSinceLast) / 1000)
        );
        throw new OtpServiceError(
          `Please wait ${retryAfterSeconds}s before requesting another verification code.`,
          429,
          'RESEND_COOLDOWN',
          { retryAfterSeconds }
        );
      }
    }

    if (recentSends.length >= MAX_SENDS_PER_WINDOW) {
      const oldestInWindow = recentSends[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((RATE_LIMIT_WINDOW_MS - (nowMs - oldestInWindow)) / 1000)
      );
      throw new OtpServiceError(
        `Maximum verification code requests reached. Please wait ${Math.ceil(
          retryAfterSeconds / 60
        )} minute(s) before trying again.`,
        429,
        'RATE_LIMIT_EXCEEDED',
        { retryAfterSeconds }
      );
    }

    if (!options.emailTransport && !getEmailProviderStatus().configured) {
      const status = getEmailProviderStatus();
      throw new EmailProviderNotConfiguredError(status.missingVariables);
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const challengeId = crypto.randomBytes(12).toString('hex');
    const salt = crypto.randomBytes(16).toString('hex');
    const expiresAtMs = nowMs + OTP_TTL_MS;

    const delivery = await sendSellerOtpEmail(
      {
        toEmail: cleanEmail,
        fullName: params.fullName.trim() || 'Campus Seller',
        code,
        expiresMinutes: OTP_EXPIRY_MINUTES,
      },
      options.emailTransport
    );

    const key = makeKey(params.uid, cleanEmail);
    store.challenges[key] = {
      challengeId,
      uid: params.uid,
      email: cleanEmail,
      salt,
      codeHash: hashOtpCode(challengeId, salt, code),
      createdAtMs: nowMs,
      expiresAtMs,
      attempts: 0,
      consumed: false,
    };
    store.sendHistory[params.uid] = [...recentSends, nowMs];

    // Clear prior verified status if user requests a fresh OTP verification cycle (e.g. re-application)
    delete store.verifiedEmails[key];
    saveStore(store);

    return {
      sent: true,
      email: cleanEmail,
      provider: delivery.provider,
      expiresAtMs,
      expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
      cooldownSeconds: Math.round(RESEND_COOLDOWN_MS / 1000),
    };
  }

  function verifyOtp(params: {
    uid: string;
    email: string;
    code: string;
  }): VerifyOtpResult {
    const cleanEmail = normalizeEmailAddress(params.email);
    if (!isValidEmailFormat(cleanEmail)) {
      throw new OtpServiceError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
    }

    const cleanCode = (params.code || '').replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new OtpServiceError(
        'Enter the 6-digit numeric verification code sent to your email.',
        400,
        'INVALID_OTP_FORMAT'
      );
    }

    const nowMs = nowFn();
    const store = loadStore();
    const key = makeKey(params.uid, cleanEmail);
    const challenge = store.challenges[key];

    if (!challenge || challenge.consumed) {
      throw new OtpServiceError(
        'No active verification code found for this email. Request a new code.',
        400,
        'OTP_NOT_FOUND'
      );
    }

    if (nowMs >= challenge.expiresAtMs) {
      delete store.challenges[key];
      saveStore(store);
      throw new OtpServiceError(
        'This verification code has expired. Please request a new code.',
        400,
        'OTP_EXPIRED'
      );
    }

    if (challenge.attempts >= MAX_VERIFY_ATTEMPTS) {
      throw new OtpServiceError(
        'Too many incorrect verification attempts. Please request a new verification code.',
        429,
        'MAX_ATTEMPTS_EXCEEDED',
        { attemptsRemaining: 0 }
      );
    }

    const expectedHash = hashOtpCode(challenge.challengeId, challenge.salt, cleanCode);
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    const storedBuf = Buffer.from(challenge.codeHash, 'hex');
    const matched =
      expectedBuf.length === storedBuf.length && crypto.timingSafeEqual(expectedBuf, storedBuf);

    if (!matched) {
      challenge.attempts += 1;
      const attemptsRemaining = Math.max(0, MAX_VERIFY_ATTEMPTS - challenge.attempts);
      store.challenges[key] = challenge;
      saveStore(store);

      if (attemptsRemaining === 0) {
        throw new OtpServiceError(
          'Too many incorrect verification attempts. Please request a new verification code.',
          429,
          'MAX_ATTEMPTS_EXCEEDED',
          { attemptsRemaining: 0 }
        );
      }

      throw new OtpServiceError(
        `Incorrect verification code. ${attemptsRemaining} ${
          attemptsRemaining === 1 ? 'attempt' : 'attempts'
        } remaining.`,
        400,
        'INVALID_OTP',
        { attemptsRemaining }
      );
    }

    challenge.consumed = true;
    store.challenges[key] = challenge;

    const verifiedAtMs = nowMs;
    const expiresAtMs = nowMs + VERIFIED_EMAIL_PROOF_TTL_MS;
    const proofNonce = crypto.randomBytes(12).toString('hex');
    const emailVerificationProof = signProofPayload({
      uid: params.uid,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      nonce: proofNonce,
    });

    store.verifiedEmails[key] = {
      uid: params.uid,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      proofNonce,
    };

    saveStore(store);

    return {
      verified: true,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      emailVerificationProof,
    };
  }

  function getStatus(params: { uid: string; email: string }): OtpStatusResult {
    const cleanEmail = normalizeEmailAddress(params.email);
    const nowMs = nowFn();
    const store = loadStore();
    pruneStaleEntries(store, nowMs);

    const key = makeKey(params.uid, cleanEmail);
    const verified = store.verifiedEmails[key];
    const challenge = store.challenges[key];
    const recentSends = (store.sendHistory[params.uid] || []).filter(
      (ts) => nowMs - ts < RATE_LIMIT_WINDOW_MS
    );

    let cooldownRemainingSeconds = 0;
    if (recentSends.length > 0) {
      const elapsed = nowMs - recentSends[recentSends.length - 1];
      if (elapsed < RESEND_COOLDOWN_MS) {
        cooldownRemainingSeconds = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
      }
    }

    return {
      email: cleanEmail,
      emailVerified: Boolean(verified && nowMs < verified.expiresAtMs),
      verifiedAtMs: verified && nowMs < verified.expiresAtMs ? verified.verifiedAtMs : null,
      cooldownRemainingSeconds,
      pendingExpiresAtMs:
        challenge && !challenge.consumed && nowMs < challenge.expiresAtMs
          ? challenge.expiresAtMs
          : null,
      remainingSendsInWindow: Math.max(0, MAX_SENDS_PER_WINDOW - recentSends.length),
    };
  }

  function preparePaymentSubmission(params: {
    uid: string;
    email: string;
    emailVerificationProof: string;
    allowReuseForRetry?: boolean;
  }): PreparePaymentResult {
    const cleanEmail = normalizeEmailAddress(params.email);
    if (!isValidEmailFormat(cleanEmail)) {
      throw new OtpServiceError('A valid email address is required.', 400, 'INVALID_EMAIL');
    }

    const nowMs = nowFn();
    const store = loadStore();
    const key = makeKey(params.uid, cleanEmail);

    const signed = verifySignedProof(params.uid, cleanEmail, params.emailVerificationProof);
    const storedVerified = store.verifiedEmails[key];

    const isVerifiedInStore = Boolean(storedVerified && nowMs < storedVerified.expiresAtMs);
    if (!signed && !isVerifiedInStore) {
      throw new OtpServiceError(
        'Email verification is required before submitting your ₦2,000 payment confirmation. Please verify your email code first.',
        403,
        'EMAIL_NOT_VERIFIED'
      );
    }

    const activeRecord = storedVerified || {
      uid: params.uid,
      email: cleanEmail,
      verifiedAtMs: signed!.verifiedAtMs,
      expiresAtMs: signed!.expiresAtMs,
      proofNonce: signed!.nonce,
    };

    // Prevent duplicate payment claim preparation on the same verification cycle
    if (
      activeRecord.issuedPaymentReference &&
      activeRecord.issuedPaymentProofNonce === activeRecord.proofNonce
    ) {
      if (!params.allowReuseForRetry) {
        throw new OtpServiceError(
          `A payment confirmation (${activeRecord.issuedPaymentReference}) has already been prepared for your account.`,
          409,
          'DUPLICATE_PAYMENT_SUBMISSION'
        );
      }
      return {
        paymentReference: activeRecord.issuedPaymentReference,
        email: cleanEmail,
        verifiedAtMs: activeRecord.verifiedAtMs,
        issuedAtMs: nowMs,
      };
    }

    let paymentReference = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = `CM-PAY-${formatUtcDateCompact(nowMs)}-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;
      if (!store.usedReferences[candidate]) {
        paymentReference = candidate;
        break;
      }
    }
    if (!paymentReference) {
      paymentReference = `CM-PAY-${formatUtcDateCompact(nowMs)}-${crypto
        .randomBytes(4)
        .toString('hex')
        .toUpperCase()}`;
    }

    activeRecord.issuedPaymentReference = paymentReference;
    activeRecord.issuedPaymentProofNonce = activeRecord.proofNonce;
    store.verifiedEmails[key] = activeRecord;
    store.usedReferences[paymentReference] = {
      uid: params.uid,
      email: cleanEmail,
      createdAtMs: nowMs,
    };
    saveStore(store);

    return {
      paymentReference,
      email: cleanEmail,
      verifiedAtMs: activeRecord.verifiedAtMs,
      issuedAtMs: nowMs,
    };
  }

  function verifyFirebaseEmail(params: {
    uid: string;
    email: string;
    authenticatedEmail: string;
    firebaseEmailVerified: boolean;
  }): VerifyOtpResult {
    const cleanEmail = normalizeEmailAddress(params.email);
    if (!isValidEmailFormat(cleanEmail)) {
      throw new OtpServiceError('Please provide a valid email address.', 400, 'INVALID_EMAIL');
    }

    const authEmail = normalizeEmailAddress(params.authenticatedEmail || '');
    if (!params.firebaseEmailVerified || !authEmail || authEmail !== cleanEmail) {
      throw new OtpServiceError(
        'Email verification via sign-in only applies to your verified Google account email. Please use your signed-in Google email address or enter a 6-digit OTP code.',
        403,
        'FIREBASE_EMAIL_MISMATCH'
      );
    }

    const nowMs = nowFn();
    const store = loadStore();
    pruneStaleEntries(store, nowMs);

    const key = makeKey(params.uid, cleanEmail);
    const existing = store.verifiedEmails[key];
    if (existing && nowMs < existing.expiresAtMs && existing.proofNonce) {
      const proof = signProofPayload({
        uid: params.uid,
        email: cleanEmail,
        verifiedAtMs: existing.verifiedAtMs,
        expiresAtMs: existing.expiresAtMs,
        nonce: existing.proofNonce,
      });
      return {
        verified: true,
        email: cleanEmail,
        verifiedAtMs: existing.verifiedAtMs,
        expiresAtMs: existing.expiresAtMs,
        emailVerificationProof: proof,
      };
    }

    const verifiedAtMs = nowMs;
    const expiresAtMs = nowMs + VERIFIED_EMAIL_PROOF_TTL_MS;
    const proofNonce = crypto.randomBytes(12).toString('hex');
    const emailVerificationProof = signProofPayload({
      uid: params.uid,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      nonce: proofNonce,
    });

    store.verifiedEmails[key] = {
      uid: params.uid,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      proofNonce,
    };
    saveStore(store);

    return {
      verified: true,
      email: cleanEmail,
      verifiedAtMs,
      expiresAtMs,
      emailVerificationProof,
    };
  }

  return {
    sendOtp,
    verifyOtp,
    verifyFirebaseEmail,
    getStatus,
    preparePaymentSubmission,
    verifySignedProof,
  };
}

export const defaultOtpService = createOtpService();
