import { auth } from '../lib/firebase';
import type { CurrencyCode } from '../types/marketplace';

export const PAYSTACK_INLINE_SCRIPT_URL = 'https://js.paystack.co/v1/inline.js';

export interface PaystackInlineSetupOptions {
  key: string;
  email: string;
  amount: number;
  currency: 'NGN';
  ref?: string;
  metadata?: Record<string, unknown>;
  callback: (response: { reference: string; status?: string; message?: string }) => void;
  onClose: () => void;
}

export interface PaystackPopHandler {
  openIframe: () => void;
}

export interface PaystackPopGlobal {
  setup: (options: PaystackInlineSetupOptions) => PaystackPopHandler;
}

declare global {
  interface Window {
    PaystackPop?: PaystackPopGlobal;
  }
}

export interface PaystackInitializeRequest {
  email: string;
  amountNgn: number;
  productId: string;
  productName: string;
  displayCurrency: CurrencyCode;
  displayFormattedPrice: string;
  country?: string;
  callbackUrl?: string;
}

export interface PaystackInitializeResponse {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
  amountKobo: number;
  amountNgn: number;
  currency: 'NGN';
  publicKey?: string;
}

export interface PaystackVerifyResponse {
  verified: boolean;
  status: string;
  reference: string;
  amountKobo: number;
  amountNgn: number;
  currency: string;
  paidAt: string | null;
  gatewayResponse: string;
}

let inlineScriptPromise: Promise<PaystackPopGlobal> | null = null;

export function ensurePaystackInlineScript(
  timeoutMs = 10000
): Promise<PaystackPopGlobal> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.reject(new Error('Paystack Inline requires a browser environment.'));
  }

  if (window.PaystackPop && typeof window.PaystackPop.setup === 'function') {
    return Promise.resolve(window.PaystackPop);
  }

  if (inlineScriptPromise) {
    return inlineScriptPromise;
  }

  inlineScriptPromise = new Promise<PaystackPopGlobal>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${PAYSTACK_INLINE_SCRIPT_URL}"]`
    );

    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      if (err) {
        inlineScriptPromise = null;
        reject(err);
      } else if (window.PaystackPop && typeof window.PaystackPop.setup === 'function') {
        resolve(window.PaystackPop);
      } else {
        inlineScriptPromise = null;
        reject(
          new Error(
            'Paystack script loaded, but PaystackPop is unavailable. Check browser extensions or security policies.'
          )
        );
      }
    };

    const timer = window.setTimeout(() => {
      finish(
        new Error(
          'Timed out loading Paystack checkout script. Please check your mobile connection and try again.'
        )
      );
    }, timeoutMs);

    if (existingScript) {
      if (window.PaystackPop && typeof window.PaystackPop.setup === 'function') {
        finish();
        return;
      }
      existingScript.addEventListener('load', () => finish(), { once: true });
      existingScript.addEventListener(
        'error',
        () =>
          finish(
            new Error(
              'Unable to load Paystack script (blocked by network or Content-Security-Policy).'
            )
          ),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = PAYSTACK_INLINE_SCRIPT_URL;
    script.async = true;
    script.onload = () => finish();
    script.onerror = () =>
      finish(
        new Error(
          'Unable to load Paystack script (blocked by network or Content-Security-Policy).'
        )
      );
    document.head.appendChild(script);
  });

  return inlineScriptPromise;
}

export async function openPaystackInlineModal(params: {
  publicKey: string;
  email: string;
  amountNgn: number;
  reference: string;
  productId: string;
  productName: string;
  displayCurrency: CurrencyCode;
  displayFormattedPrice: string;
  country?: string;
  onSuccess: (reference: string) => void;
  onCancel?: () => void;
}): Promise<void> {
  const paystackPop = await ensurePaystackInlineScript();
  const amountNgn = Math.max(1, Number(params.amountNgn) || 0);
  const amountKobo = Math.max(100, Math.round(amountNgn * 100));

  const handler = paystackPop.setup({
    key: params.publicKey.trim(),
    email: params.email.trim(),
    amount: amountKobo,
    currency: 'NGN',
    ref: params.reference,
    metadata: {
      custom_fields: [
        {
          display_name: 'Product',
          variable_name: 'product_name',
          value: params.productName,
        },
        {
          display_name: 'Display Price',
          variable_name: 'display_price',
          value: `${params.displayFormattedPrice} (${params.displayCurrency})`,
        },
      ],
      productId: params.productId,
      country: params.country || '',
    },
    callback: (response) => {
      params.onSuccess(response.reference || params.reference);
    },
    onClose: () => {
      params.onCancel?.();
    },
  });

  handler.openIframe();
}

export async function initializePaystackPayment(
  input: PaystackInitializeRequest
): Promise<PaystackInitializeResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  let buyerUid = '';
  try {
    buyerUid = auth.currentUser?.uid || '';
    const idToken = await auth.currentUser?.getIdToken();
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
  } catch {
    // Allow fallback when token lookup fails
  }

  const amountNgn = Math.max(1, Number(input.amountNgn) || 0);
  const amountKobo = Math.round(amountNgn * 100);

  const response = await fetch('/api/paystack/initialize', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      email: input.email,
      amountNgn,
      amount: amountKobo,
      currency: 'NGN',
      productId: input.productId,
      productName: input.productName,
      displayCurrency: input.displayCurrency,
      displayFormattedPrice: input.displayFormattedPrice,
      country: input.country || '',
      callbackUrl: input.callbackUrl || '',
      buyerUid,
    }),
  });

  const data = (await response.json().catch(() => null)) as
    | (PaystackInitializeResponse & { error?: string })
    | null;

  if (!response.ok || !data?.authorizationUrl) {
    throw new Error(
      data?.error ||
        `Unable to start Paystack checkout right now (HTTP ${response.status}).`
    );
  }

  return data;
}

export async function verifyPaystackPayment(
  reference: string
): Promise<PaystackVerifyResponse> {
  const response = await fetch(
    `/api/paystack/verify/${encodeURIComponent(reference)}`,
    {
      method: 'GET',
      cache: 'no-store',
    }
  );

  const data = (await response.json().catch(() => null)) as
    | (PaystackVerifyResponse & { error?: string })
    | null;

  if (!response.ok || !data) {
    throw new Error(data?.error || 'Unable to verify Paystack transaction.');
  }

  return data;
}
