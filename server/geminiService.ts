import dns from 'node:dns/promises';
import net from 'node:net';
import { GoogleGenAI } from '@google/genai';

export class GeminiServiceError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 500, code = 'GEMINI_ERROR') {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export interface GenerateProductDescriptionInput {
  title?: string;
  currentDescription?: string;
  imageUrl?: string;
  categoryName?: string;
  condition?: string;
}

const MAX_REMOTE_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_DATA_URL_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const REMOTE_FETCH_TIMEOUT_MS = 7000;

function isDisallowedIpAddress(ip: string): boolean {
  const cleaned = ip.trim().toLowerCase();
  if (!cleaned) return true;

  if (cleaned.startsWith('::ffff:')) {
    return isDisallowedIpAddress(cleaned.slice(7));
  }

  if (net.isIPv4(cleaned)) {
    const octets = cleaned.split('.').map((part) => Number(part));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = octets;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8 private
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  if (net.isIPv6(cleaned)) {
    if (cleaned === '::' || cleaned === '::1') return true;
    if (cleaned.startsWith('fc') || cleaned.startsWith('fd')) return true; // unique local fc00::/7
    if (
      cleaned.startsWith('fe8') ||
      cleaned.startsWith('fe9') ||
      cleaned.startsWith('fea') ||
      cleaned.startsWith('feb')
    ) {
      return true; // link-local fe80::/10
    }
    if (cleaned.startsWith('ff')) return true; // multicast
    return false;
  }

  return true;
}

async function assertSafeRemoteImageUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new GeminiServiceError('Invalid product image URL.', 400, 'INVALID_IMAGE_URL');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new GeminiServiceError(
      'Only http:// and https:// image URLs are allowed.',
      400,
      'INVALID_IMAGE_SCHEME'
    );
  }

  if (parsed.username || parsed.password) {
    throw new GeminiServiceError('Image URL cannot contain credentials.', 400, 'INVALID_IMAGE_URL');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new GeminiServiceError('Disallowed image host.', 400, 'DISALLOWED_IMAGE_HOST');
  }

  if (net.isIP(hostname)) {
    if (isDisallowedIpAddress(hostname)) {
      throw new GeminiServiceError('Disallowed image host IP.', 400, 'DISALLOWED_IMAGE_HOST');
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records || records.length === 0) {
      throw new GeminiServiceError('Could not resolve image host.', 400, 'IMAGE_HOST_UNRESOLVED');
    }
    for (const record of records) {
      if (isDisallowedIpAddress(record.address)) {
        throw new GeminiServiceError('Disallowed image host IP.', 400, 'DISALLOWED_IMAGE_HOST');
      }
    }
  } catch (err) {
    if (err instanceof GeminiServiceError) throw err;
    throw new GeminiServiceError('Unable to verify image host.', 400, 'IMAGE_HOST_CHECK_FAILED');
  }

  return parsed;
}

async function resolveImageInlinePart(
  rawImageUrl: string
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  const trimmed = rawImageUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
      trimmed
    );
    if (!match) {
      return null;
    }
    const rawMime = match[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const base64Data = match[2].replace(/\s+/g, '');
    const approxBytes = Math.floor((base64Data.length * 3) / 4);
    if (approxBytes === 0 || approxBytes > MAX_DATA_URL_IMAGE_BYTES) {
      return null;
    }
    return {
      inlineData: {
        mimeType,
        data: base64Data,
      },
    };
  }

  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    const safeUrl = await assertSafeRemoteImageUrl(trimmed);
    const response = await fetch(safeUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(REMOTE_FETCH_TIMEOUT_MS),
      headers: {
        Accept: 'image/*',
      },
    });

    if (!response.ok) {
      return null;
    }

    const contentType = (response.headers.get('content-type') || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (!contentType.startsWith('image/')) {
      return null;
    }

    const contentLengthHeader = response.headers.get('content-length');
    if (contentLengthHeader && Number(contentLengthHeader) > MAX_REMOTE_IMAGE_BYTES) {
      return null;
    }

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_REMOTE_IMAGE_BYTES) {
      return null;
    }

    const mimeType = contentType === 'image/jpg' ? 'image/jpeg' : contentType;
    return {
      inlineData: {
        mimeType,
        data: Buffer.from(arrayBuf).toString('base64'),
      },
    };
  }

  return null;
}

export async function generateProductDescriptionWithGemini(
  input: GenerateProductDescriptionInput
): Promise<{ description: string }> {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      'Gemini API key is not configured. Check Settings > Secrets.',
      500,
      'GEMINI_API_KEY_MISSING'
    );
  }

  const title = String(input.title ?? '').trim().slice(0, 160);
  const currentDescription = String(input.currentDescription ?? '').trim().slice(0, 2000);
  const categoryName = String(input.categoryName ?? '').trim().slice(0, 80);
  const condition = String(input.condition ?? '').trim().slice(0, 40);
  const imageUrl = String(input.imageUrl ?? '').trim().slice(0, 6_000_000);

  if (!title && !imageUrl) {
    throw new GeminiServiceError(
      'Please enter a product title or upload a product image first.',
      400,
      'MISSING_PRODUCT_CONTEXT'
    );
  }

  let imagePart: { inlineData: { mimeType: string; data: string } } | null = null;
  if (imageUrl) {
    try {
      imagePart = await resolveImageInlinePart(imageUrl);
    } catch (err) {
      if (err instanceof GeminiServiceError && !title) {
        throw err;
      }
      // If a remote image cannot be fetched (e.g. CDN block) and a title exists, proceed with text context
      imagePart = null;
    }
  }

  if (!title && !imagePart) {
    throw new GeminiServiceError(
      'Please enter a product title or upload a valid product image first.',
      400,
      'MISSING_PRODUCT_CONTEXT'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const instruction =
    'You are an expert e-commerce copywriter. Write a professional, enticing, and detailed product description (around 3-4 sentences) for this product based on the image, title, and current notes. Do not include quotes around the response.';

  const contextLines = [
    title ? `Product Title: ${title}` : '',
    categoryName ? `Category: ${categoryName}` : '',
    condition ? `Condition: ${condition}` : '',
    currentDescription ? `Current Notes: ${currentDescription}` : '',
  ].filter(Boolean);

  const promptText =
    contextLines.length > 0
      ? `${instruction}\n\n${contextLines.join('\n')}`
      : instruction;

  const parts: Array<
    { inlineData: { mimeType: string; data: string } } | { text: string }
  > = [];
  if (imagePart) {
    parts.push(imagePart);
  }
  parts.push({ text: promptText });

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
    });

    const rawText = String(response.text ?? '').trim();
    const cleaned = rawText.replace(/^["'“”]+|["'“”]+$/g, '').trim();

    if (!cleaned) {
      throw new GeminiServiceError(
        'AI could not generate a description for this product. Please try again.',
        502,
        'EMPTY_GEMINI_RESPONSE'
      );
    }

    return { description: cleaned };
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      throw err;
    }
    const rawMsg = err instanceof Error ? err.message : 'Failed to generate product description.';
    if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED')) {
      throw new GeminiServiceError(
        'Gemini API key error. Please verify your API key in Settings > Secrets.',
        403,
        'GEMINI_AUTH_ERROR'
      );
    }
    if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
      throw new GeminiServiceError(
        'AI rate limit reached. Please wait a moment and try again.',
        429,
        'GEMINI_RATE_LIMIT'
      );
    }
    throw new GeminiServiceError(
      'Unable to generate product description right now. Please try again.',
      502,
      'GEMINI_REQUEST_FAILED'
    );
  }
}
