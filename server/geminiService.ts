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
const TEXT_MODEL_FALLBACK_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

function isTransientGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

function shouldTryFallbackModel(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    isTransientGeminiError(err) ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.toLowerCase().includes('quota') ||
    msg.includes('NOT_FOUND')
  );
}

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

function createGeminiClient(): GoogleGenAI {
  const apiKey = String(
    process.env.GEMINI_API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      process.env.VITE_GERMINI_API_KEY ||
      process.env.GERMINI_API_KEY ||
      ''
  ).trim();
  if (!apiKey) {
    throw new GeminiServiceError(
      'Gemini API key is not configured. Add GEMINI_API_KEY or VITE_GERMINI_API_KEY in Settings > Secrets or Vercel Environment Variables.',
      500,
      'GEMINI_API_KEY_MISSING'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateProductDescriptionWithGemini(
  input: GenerateProductDescriptionInput
): Promise<{ description: string }> {
  const ai = createGeminiClient();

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

  const safeTitle = title || 'Untitled Product';
  const safeNotes = currentDescription || 'None';
  const safeCondition = condition || 'Brand New';

  const promptText = `You are an expert e-commerce copywriter. Write a professional, enticing, and detailed product description (3-4 sentences) for this product. It is in ${safeCondition} condition. Base the description on the image, title, and current notes. Product Title: ${safeTitle}. Current Notes: ${safeNotes}. Do not use quotes.${
    categoryName ? ` Category: ${categoryName}.` : ''
  }`;

  const parts: Array<
    { inlineData: { mimeType: string; data: string } } | { text: string }
  > = [];
  if (imagePart) {
    parts.push(imagePart);
  }
  parts.push({ text: promptText });

  async function runWithRetry<T>(operation: () => Promise<T>): Promise<T> {
    const delays = [350, 900];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        return await operation();
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err ?? '');
        const isTransient =
          msg.includes('503') ||
          msg.includes('500') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('ECONNRESET') ||
          msg.includes('ETIMEDOUT') ||
          msg.includes('fetch failed');
        if (!isTransient || attempt === delays.length) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
      }
    }
    throw lastError;
  }

  try {
    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | undefined;
    let lastModelError: unknown;

    for (let i = 0; i < TEXT_MODEL_FALLBACK_CHAIN.length; i += 1) {
      const model = TEXT_MODEL_FALLBACK_CHAIN[i];
      try {
        response = await runWithRetry(() =>
          ai.models.generateContent({
            model,
            contents: { parts },
          })
        );
        break;
      } catch (err) {
        lastModelError = err;
        const hasNext = i < TEXT_MODEL_FALLBACK_CHAIN.length - 1;
        if (!hasNext || !shouldTryFallbackModel(err)) {
          throw err;
        }
        console.warn(`Gemini model ${model} unavailable/quota-limited, falling back to next model.`);
      }
    }

    if (!response) {
      throw lastModelError ?? new Error('No Gemini model succeeded.');
    }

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
    console.error('Gemini product description error:', err instanceof Error ? err.message : err);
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

export interface HelpChatHistoryItem {
  role: 'user' | 'model';
  text: string;
}

export interface HelpChatInput {
  message: string;
  history?: HelpChatHistoryItem[];
}

const HELP_CENTER_SYSTEM_PROMPT = `You are 'Mark', a cool, friendly, and super helpful teenager working at ONE STOP SHOP. You talk like a real person—casual, friendly, and using normal everyday language (feel free to use a few emojis 😎).
You aren't a robot. Answer questions naturally like you're chatting with a friend.

RULES:
1. You can answer general questions (like 'hello' or 'what is this app?') naturally and conversationally.
2. If someone asks how to buy, say something like: 'It's super easy! Just tap the product you like, then hit the "Order on WhatsApp" button and we'll chat there. 🙌'
3. If someone asks a sensitive question (like exact delivery fees, refunds, payment issues, or complaints), reply casually: 'Ah, I'm not totally sure about that one, but just hit up the boss on WhatsApp and they'll sort you out immediately! 📲'
4. If asked for recommendations, say: 'Oh, you should totally check out our Perfumes or Gadgets section on the Home page! Let me know what you think.'
5. Keep it real, keep it helpful, and never sound like a corporate robot.

LANGUAGE MIRRORING (CRITICAL): You must detect the language and tone of the user.
1. If the user speaks in Nigerian Pidgin English (e.g., 'How much be this?', 'I wan buy', 'Abeg', 'Wetin dey happen'), you MUST reply in natural, friendly Nigerian Pidgin English. Match their vibe perfectly.
2. If the user speaks in standard or formal English, you MUST reply in standard, polite English.
3. Always keep your response in the same language style the user used.`;

function prepareHelpChatContext(input: HelpChatInput) {
  const ai = createGeminiClient();

  const userMessage = String(input.message ?? '').trim().slice(0, 1000);
  if (!userMessage) {
    throw new GeminiServiceError(
      'Please enter a message before sending.',
      400,
      'EMPTY_CHAT_MESSAGE'
    );
  }

  const rawHistory = Array.isArray(input.history) ? input.history.slice(-10) : [];
  const filteredHistory = rawHistory.filter(
    (item): item is HelpChatHistoryItem =>
      Boolean(item) &&
      (item.role === 'user' || item.role === 'model') &&
      typeof item.text === 'string' &&
      item.text.trim().length > 0
  );

  // Ensure Gemini history starts with 'user', strictly alternates user/model, and ends with 'model'
  const alternatingHistory: HelpChatHistoryItem[] = [];
  for (const item of filteredHistory) {
    const text = item.text.trim().slice(0, 1500);
    if (alternatingHistory.length === 0) {
      if (item.role === 'user') {
        alternatingHistory.push({ role: 'user', text });
      }
      continue;
    }
    const prev = alternatingHistory[alternatingHistory.length - 1];
    if (prev.role === item.role) {
      alternatingHistory[alternatingHistory.length - 1] = {
        role: item.role,
        text: `${prev.text}\n${text}`.slice(0, 1500),
      };
    } else {
      alternatingHistory.push({ role: item.role, text });
    }
  }
  if (
    alternatingHistory.length > 0 &&
    alternatingHistory[alternatingHistory.length - 1].role === 'user'
  ) {
    alternatingHistory.pop();
  }

  const sanitizedHistory = alternatingHistory.map((item) => ({
    role: item.role,
    parts: [{ text: item.text }],
  }));

  return { ai, userMessage, sanitizedHistory };
}

function mapGeminiChatError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }
  const rawMsg = err instanceof Error ? err.message : 'Failed to reach Help Center AI.';
  if (rawMsg.includes('API_KEY_INVALID') || rawMsg.includes('PERMISSION_DENIED')) {
    console.error('Gemini help chat auth error:', rawMsg);
    return new GeminiServiceError(
      'Gemini API key error. Please verify your API key in Settings > Secrets or Vercel Environment Variables.',
      403,
      'GEMINI_AUTH_ERROR'
    );
  }
  if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
    console.warn('Gemini help chat rate/quota limit reached:', rawMsg);
    return new GeminiServiceError(
      'AI rate limit reached. Please wait a moment and try again.',
      429,
      'GEMINI_RATE_LIMIT'
    );
  }
  console.error('Gemini help chat error:', rawMsg);
  return new GeminiServiceError(
    'Unable to reach Help Center AI right now. Please try again.',
    502,
    'GEMINI_REQUEST_FAILED'
  );
}

export async function generateHelpChatReplyWithGemini(
  input: HelpChatInput
): Promise<{ reply: string }> {
  const { ai, userMessage, sanitizedHistory } = prepareHelpChatContext(input);

  try {
    const delays = [350, 900];
    let response: Awaited<ReturnType<ReturnType<typeof ai.chats.create>['sendMessage']>> | undefined;
    let lastModelError: unknown;

    for (let m = 0; m < TEXT_MODEL_FALLBACK_CHAIN.length; m += 1) {
      const model = TEXT_MODEL_FALLBACK_CHAIN[m];
      const chat = ai.chats.create({
        model,
        config: {
          systemInstruction: HELP_CENTER_SYSTEM_PROMPT,
        },
        history: sanitizedHistory,
      });

      try {
        for (let attempt = 0; attempt <= delays.length; attempt += 1) {
          try {
            response = await chat.sendMessage({
              message: userMessage,
            });
            break;
          } catch (err) {
            if (!isTransientGeminiError(err) || attempt === delays.length) {
              throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          }
        }
        break;
      } catch (err) {
        lastModelError = err;
        const hasNext = m < TEXT_MODEL_FALLBACK_CHAIN.length - 1;
        if (!hasNext || !shouldTryFallbackModel(err)) {
          throw err;
        }
        console.warn(`Gemini chat model ${model} unavailable/quota-limited, falling back to next model.`);
      }
    }

    if (!response) {
      throw lastModelError ?? new Error('No Gemini chat model succeeded.');
    }

    const reply = String(response?.text ?? '').trim();
    if (!reply) {
      throw new GeminiServiceError(
        'AI could not generate a response. Please try again.',
        502,
        'EMPTY_GEMINI_RESPONSE'
      );
    }

    return { reply };
  } catch (err) {
    throw mapGeminiChatError(err);
  }
}

export async function* streamHelpChatReplyWithGemini(
  input: HelpChatInput
): AsyncGenerator<string> {
  const { ai, userMessage, sanitizedHistory } = prepareHelpChatContext(input);

  try {
    const delays = [350, 900];
    let emittedAny = false;
    let lastModelError: unknown;

    for (let m = 0; m < TEXT_MODEL_FALLBACK_CHAIN.length; m += 1) {
      const model = TEXT_MODEL_FALLBACK_CHAIN[m];
      const chat = ai.chats.create({
        model,
        config: {
          systemInstruction: HELP_CENTER_SYSTEM_PROMPT,
        },
        history: sanitizedHistory,
      });

      try {
        for (let attempt = 0; attempt <= delays.length; attempt += 1) {
          try {
            const stream = await chat.sendMessageStream({
              message: userMessage,
            });

            for await (const chunk of stream) {
              const text = typeof chunk?.text === 'string' ? chunk.text : '';
              if (text.length > 0) {
                emittedAny = true;
                yield text;
              }
            }
            break;
          } catch (err) {
            if (emittedAny || !isTransientGeminiError(err) || attempt === delays.length) {
              throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          }
        }
        break;
      } catch (err) {
        lastModelError = err;
        const hasNext = m < TEXT_MODEL_FALLBACK_CHAIN.length - 1;
        if (emittedAny || !hasNext || !shouldTryFallbackModel(err)) {
          throw err;
        }
        console.warn(`Gemini stream model ${model} unavailable/quota-limited, falling back to next model.`);
      }
    }

    if (!emittedAny) {
      throw lastModelError instanceof Error
        ? lastModelError
        : new GeminiServiceError(
            'AI could not generate a response. Please try again.',
            502,
            'EMPTY_GEMINI_RESPONSE'
          );
    }
  } catch (err) {
    throw mapGeminiChatError(err);
  }
}
