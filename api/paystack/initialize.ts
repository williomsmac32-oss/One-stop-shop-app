import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

interface VercelLikeRequest extends IncomingMessage {
  body?: unknown;
}

const PAYSTACK_BASE_URL = 'https://api.paystack.co';
const MAX_BODY_BYTES = 1024 * 1024; // 1MB

function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(
  req: VercelLikeRequest
): Promise<Record<string, unknown>> {
  if (Buffer.isBuffer(req.body)) {
    try {
      const parsed = JSON.parse(req.body.toString('utf8'));
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }

  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        reject(new Error('Request payload too large.'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        resolve(
          parsed && typeof parsed === 'object'
            ? (parsed as Record<string, unknown>)
            : {}
        );
      } catch {
        resolve({});
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function cleanEnvValue(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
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

export default async function handler(
  req: VercelLikeRequest,
  res: ServerResponse
) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'POST, OPTIONS');
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, {
      error: 'Method not allowed.',
      code: 'METHOD_NOT_ALLOWED',
    });
    return;
  }

  try {
    const secretKey = cleanEnvValue(process.env.PAYSTACK_SECRET_KEY);
    if (!secretKey) {
      sendJson(res, 503, {
        error:
          'Paystack checkout is not configured yet. Add PAYSTACK_SECRET_KEY to your Vercel Environment Variables and redeploy.',
        code: 'PAYSTACK_NOT_CONFIGURED',
      });
      return;
    }

    const body = await readJsonBody(req);
    const email = String(body.email || '').trim();
    if (!isValidEmail(email)) {
      sendJson(res, 400, {
        error: 'A valid customer email address is required for Paystack checkout.',
        code: 'INVALID_EMAIL',
      });
      return;
    }

    const rawAmountNgn = Number(body.amountNgn);
    const rawAmountKobo = Number(body.amount);
    const amountNgn =
      Number.isFinite(rawAmountNgn) && rawAmountNgn > 0
        ? rawAmountNgn
        : Number.isFinite(rawAmountKobo) && rawAmountKobo > 0
        ? rawAmountKobo / 100
        : 0;

    if (!Number.isFinite(amountNgn) || amountNgn <= 0) {
      sendJson(res, 400, {
        error: 'A valid positive NGN amount is required for Paystack checkout.',
        code: 'INVALID_AMOUNT',
      });
      return;
    }

    const amountKobo = Math.max(100, Math.round(amountNgn * 100));
    const reference = `OSS_${Date.now()}_${crypto
      .randomBytes(4)
      .toString('hex')
      .toUpperCase()}`;
    const callbackUrl = sanitizeCallbackUrl(
      typeof body.callbackUrl === 'string' ? body.callbackUrl : undefined
    );

    const payload: Record<string, unknown> = {
      email,
      amount: amountKobo,
      currency: 'NGN',
      reference,
      metadata: {
        productId:
          typeof body.productId === 'string'
            ? body.productId.slice(0, 128)
            : '',
        productName:
          typeof body.productName === 'string' && body.productName.trim()
            ? body.productName.slice(0, 180)
            : 'Storefront Order',
        displayCurrency:
          typeof body.displayCurrency === 'string' && body.displayCurrency.trim()
            ? body.displayCurrency.slice(0, 10)
            : 'NGN',
        displayFormattedPrice:
          typeof body.displayFormattedPrice === 'string'
            ? body.displayFormattedPrice.slice(0, 80)
            : '',
        country:
          typeof body.country === 'string' ? body.country.slice(0, 100) : '',
        buyerUid:
          typeof body.buyerUid === 'string' ? body.buyerUid.slice(0, 128) : '',
        chargedCurrency: 'NGN',
        chargedAmountNgn: amountKobo / 100,
      },
    };

    if (callbackUrl) {
      payload.callback_url = callbackUrl;
    }

    let paystackRes: globalThis.Response;
    try {
      paystackRes = await fetch(`${PAYSTACK_BASE_URL}/transaction/initialize`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
    } catch (networkErr) {
      console.error('Paystack initialize network error:', networkErr);
      sendJson(res, 502, {
        error:
          networkErr instanceof Error
            ? `Unable to reach Paystack: ${networkErr.message}`
            : 'Unable to reach Paystack.',
        code: 'PAYSTACK_NETWORK_ERROR',
      });
      return;
    }

    const paystackBody = (await paystackRes.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: {
        authorization_url?: string;
        access_code?: string;
        reference?: string;
      };
    } | null;

    if (
      !paystackRes.ok ||
      !paystackBody?.status ||
      !paystackBody.data?.authorization_url
    ) {
      sendJson(
        res,
        paystackRes.status >= 400 && paystackRes.status < 500
          ? paystackRes.status
          : 502,
        {
          error:
            paystackBody?.message ||
            'Paystack rejected the payment initialization request.',
          code: 'PAYSTACK_INITIALIZE_FAILED',
        }
      );
      return;
    }

    const publicKey = cleanEnvValue(
      process.env.PAYSTACK_PUBLIC_KEY || process.env.VITE_PAYSTACK_PUBLIC_KEY
    );

    sendJson(res, 200, {
      authorizationUrl: paystackBody.data.authorization_url,
      accessCode: String(paystackBody.data.access_code || ''),
      reference: String(paystackBody.data.reference || reference),
      amountKobo,
      amountNgn: amountKobo / 100,
      currency: 'NGN',
      ...(publicKey ? { publicKey } : {}),
    });
  } catch (err) {
    console.error('Unexpected /api/paystack/initialize error:', err);
    sendJson(res, 500, {
      error:
        err instanceof Error
          ? err.message
          : 'Unable to initialize Paystack checkout.',
      code: 'PAYSTACK_ERROR',
    });
  }
}
