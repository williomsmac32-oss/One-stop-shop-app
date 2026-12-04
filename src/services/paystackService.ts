import { auth } from '../lib/firebase';
import type { CurrencyCode } from '../types/marketplace';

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

export async function initializePaystackPayment(
  input: PaystackInitializeRequest
): Promise<PaystackInitializeResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  try {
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
    }),
  });

  const data = (await response.json().catch(() => null)) as
    | (PaystackInitializeResponse & { error?: string })
    | null;

  if (!response.ok || !data?.authorizationUrl) {
    throw new Error(
      data?.error || 'Unable to start Paystack checkout right now. Please try again.'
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
