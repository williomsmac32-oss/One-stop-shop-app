import crypto from 'node:crypto';

export class PaystackServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'PAYSTACK_ERROR') {
    super(message);
    this.name = 'PaystackServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface InitializePaystackInput {
  email: string;
  amountNgn: number;
  productId?: string;
  productName?: string;
  displayCurrency?: string;
  displayFormattedPrice?: string;
  country?: string;
  callbackUrl?: string;
  buyerUid?: string;
}

export interface InitializePaystackResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
  amountKobo: number;
  amountNgn: number;
  currency: 'NGN';
  publicKey?: string;
}

export interface VerifyPaystackResult {
  verified: boolean;
  status: string;
  reference: string;
  amountKobo: number;
  amountNgn: number;
  currency: string;
  paidAt: string | null;
  gatewayResponse: string;
  metadata?: Record<string, unknown>;
}

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

function getPaystackSecretKey(): string {
  const key = String(process.env.PAYSTACK_SECRET_KEY || '').trim();
  if (!key) {
    throw new PaystackServiceError(
      'Paystack checkout is not configured yet. Add PAYSTACK_SECRET_KEY to your server environment secrets.',
      503,
      'PAYSTACK_NOT_CONFIGURED'
    );
  }
  return key;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function sanitizeCallbackUrl(rawUrl?: string): string | undefined {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export async function initializePaystackTransaction(
  input: InitializePaystackInput
): Promise<InitializePaystackResult> {
  const secretKey = getPaystackSecretKey();

  const email = String(input.email || '').trim();
  if (!isValidEmail(email)) {
    throw new PaystackServiceError(
      'A valid customer email address is required for Paystack checkout.',
      400,
      'INVALID_EMAIL'
    );
  }

  const amountNgn = Number(input.amountNgn);
  if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
    throw new PaystackServiceError(
      'A valid positive NGN amount is required for Paystack checkout.',
      400,
      'INVALID_AMOUNT'
    );
  }

  // Always charge Paystack in NGN kobo regardless of storefront display currency
  const amountKobo = Math.max(100, Math.round(amountNgn * 100));
  const reference = `OSS_${Date.now()}_${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const callbackUrl = sanitizeCallbackUrl(input.callbackUrl);

  const payload: Record<string, unknown> = {
    email,
    amount: amountKobo,
    currency: 'NGN',
    reference,
    metadata: {
      productId: String(input.productId || '').slice(0, 128),
      productName: String(input.productName || 'Storefront Order').slice(0, 180),
      displayCurrency: String(input.displayCurrency || 'NGN').slice(0, 10),
      displayFormattedPrice: String(input.displayFormattedPrice || '').slice(0, 80),
      country: String(input.country || '').slice(0, 100),
      buyerUid: String(input.buyerUid || '').slice(0, 128),
      chargedCurrency: 'NGN',
      chargedAmountNgn: amountKobo / 100,
    },
  };

  if (callbackUrl) {
    payload.callback_url = callbackUrl;
  }

  let response: globalThis.Response;
  try {
    response = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    throw new PaystackServiceError(
      err instanceof Error
        ? `Unable to reach Paystack: ${err.message}`
        : 'Unable to reach Paystack.',
      502,
      'PAYSTACK_NETWORK_ERROR'
    );
  }

  const body = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: {
      authorization_url?: string;
      access_code?: string;
      reference?: string;
    };
  } | null;

  if (!response.ok || !body?.status || !body.data?.authorization_url) {
    throw new PaystackServiceError(
      body?.message || 'Paystack rejected the payment initialization request.',
      response.status >= 400 && response.status < 500 ? response.status : 502,
      'PAYSTACK_INITIALIZE_FAILED'
    );
  }

  const publicKey = String(
    process.env.PAYSTACK_PUBLIC_KEY || process.env.VITE_PAYSTACK_PUBLIC_KEY || ''
  ).trim();

  return {
    authorizationUrl: body.data.authorization_url,
    accessCode: String(body.data.access_code || ''),
    reference: String(body.data.reference || reference),
    amountKobo,
    amountNgn: amountKobo / 100,
    currency: 'NGN',
    ...(publicKey ? { publicKey } : {}),
  };
}

export async function verifyPaystackTransaction(
  reference: string
): Promise<VerifyPaystackResult> {
  const secretKey = getPaystackSecretKey();
  const cleanRef = String(reference || '').trim();
  if (!cleanRef || !/^[a-zA-Z0-9_.\-]+$/.test(cleanRef)) {
    throw new PaystackServiceError(
      'Invalid Paystack transaction reference.',
      400,
      'INVALID_REFERENCE'
    );
  }

  let response: globalThis.Response;
  try {
    response = await fetch(
      `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(cleanRef)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${secretKey}`,
        },
      }
    );
  } catch (err) {
    throw new PaystackServiceError(
      err instanceof Error
        ? `Unable to verify Paystack transaction: ${err.message}`
        : 'Unable to verify Paystack transaction.',
      502,
      'PAYSTACK_NETWORK_ERROR'
    );
  }

  const body = (await response.json().catch(() => null)) as {
    status?: boolean;
    message?: string;
    data?: {
      status?: string;
      reference?: string;
      amount?: number;
      currency?: string;
      paid_at?: string | null;
      gateway_response?: string;
      metadata?: Record<string, unknown>;
    };
  } | null;

  if (!response.ok || !body?.status || !body.data) {
    throw new PaystackServiceError(
      body?.message || 'Unable to verify Paystack payment reference.',
      response.status >= 400 && response.status < 500 ? response.status : 502,
      'PAYSTACK_VERIFY_FAILED'
    );
  }

  const amountKobo = Number(body.data.amount || 0);
  const status = String(body.data.status || 'unknown');

  return {
    verified: status === 'success',
    status,
    reference: String(body.data.reference || cleanRef),
    amountKobo,
    amountNgn: amountKobo / 100,
    currency: String(body.data.currency || 'NGN'),
    paidAt: body.data.paid_at || null,
    gatewayResponse: String(body.data.gateway_response || ''),
    metadata: body.data.metadata,
  };
}
