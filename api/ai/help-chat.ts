import {
  GeminiServiceError,
  generateHelpChatReplyWithGemini,
} from '../../server/geminiService.ts';
import {
  readJsonBody,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../_utils.ts';

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const result = await generateHelpChatReplyWithGemini({
      message: typeof body.message === 'string' ? body.message : '',
      history: Array.isArray(body.history) ? body.history : [],
    });
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      sendJson(res, err.statusCode, { error: err.message, code: err.code });
      return;
    }
    sendJson(res, 500, {
      error: 'Unable to reach Help Center AI. Please try again.',
      code: 'AI_CHAT_FAILED',
    });
  }
}
