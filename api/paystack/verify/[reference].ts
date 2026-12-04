import type { IncomingMessage, ServerResponse } from 'node:http';

interface DynamicRouteRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

const PAYSTACK_BASE_URL = 'https://api.paystack.co';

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

function cleanEnvValue(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
}

export default async function handler(
  req: DynamicRouteRequest,
  res: ServerResponse
) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, OPTIONS');
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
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
          'Paystack checkout is not configured yet. Add PAYSTACK_SECRET_KEY to your Vercel Environment Variables.',
        code: 'PAYSTACK_NOT_CONFIGURED',
      });
      return;
    }

    const queryRef = req.query?.reference;
    let reference = Array.isArray(queryRef) ? queryRef[0] || '' : queryRef || '';
    if (!reference && req.url) {
      const pathPart = req.url.split('?')[0] || '';
      const segments = pathPart.split('/').filter(Boolean);
      reference = decodeURIComponent(segments[segments.length - 1] || '');
    }

    const cleanRef = String(reference || '').trim();
    if (!cleanRef || !/^[a-zA-Z0-9_.\-]+$/.test(cleanRef)) {
      sendJson(res, 400, {
        error: 'Invalid Paystack transaction reference.',
        code: 'INVALID_REFERENCE',
      });
      return;
    }

    let paystackRes: globalThis.Response;
    try {
      paystackRes = await fetch(
        `${PAYSTACK_BASE_URL}/transaction/verify/${encodeURIComponent(cleanRef)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${secretKey}`,
          },
        }
      );
    } catch (networkErr) {
      console.error('Paystack verify network error:', networkErr);
      sendJson(res, 502, {
        error:
          networkErr instanceof Error
            ? `Unable to verify Paystack transaction: ${networkErr.message}`
            : 'Unable to verify Paystack transaction.',
        code: 'PAYSTACK_NETWORK_ERROR',
      });
      return;
    }

    const paystackBody = (await paystackRes.json().catch(() => null)) as {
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

    if (!paystackRes.ok || !paystackBody?.status || !paystackBody.data) {
      sendJson(
        res,
        paystackRes.status >= 400 && paystackRes.status < 500
          ? paystackRes.status
          : 502,
        {
          error:
            paystackBody?.message ||
            'Unable to verify Paystack payment reference.',
          code: 'PAYSTACK_VERIFY_FAILED',
        }
      );
      return;
    }

    const amountKobo = Number(paystackBody.data.amount || 0);
    const status = String(paystackBody.data.status || 'unknown');

    sendJson(res, 200, {
      verified: status === 'success',
      status,
      reference: String(paystackBody.data.reference || cleanRef),
      amountKobo,
      amountNgn: amountKobo / 100,
      currency: String(paystackBody.data.currency || 'NGN'),
      paidAt: paystackBody.data.paid_at || null,
      gatewayResponse: String(paystackBody.data.gateway_response || ''),
      metadata: paystackBody.data.metadata,
    });
  } catch (err) {
    console.error('Unexpected /api/paystack/verify error:', err);
    sendJson(res, 500, {
      error:
        err instanceof Error
          ? err.message
          : 'Unable to verify Paystack transaction.',
      code: 'PAYSTACK_VERIFY_FAILED',
    });
  }
}
