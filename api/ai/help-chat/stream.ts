import {
  GeminiServiceError,
  streamHelpChatReplyWithGemini,
} from '../../../server/geminiService.ts';
import {
  readJsonBody,
  sendJson,
  type VercelLikeRequest,
  type VercelLikeResponse,
} from '../../_utils.ts';

export default async function handler(
  req: VercelLikeRequest,
  res: VercelLikeResponse
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    sendJson(res, 405, { error: 'Method not allowed.', code: 'METHOD_NOT_ALLOWED' });
    return;
  }

  let headersSent = false;
  try {
    const body = await readJsonBody(req);
    const input = {
      message: typeof body.message === 'string' ? body.message : '',
      history: Array.isArray(body.history) ? body.history : [],
    };

    const stream = streamHelpChatReplyWithGemini(input);
    for await (const delta of stream) {
      if (!headersSent) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        headersSent = true;
      }
      res.write(`data: ${JSON.stringify({ delta })}\n\n`);
    }

    if (!headersSent) {
      res.statusCode = 200;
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
      sendJson(res, statusCode, { error: message, code });
      return;
    }
    res.write(`data: ${JSON.stringify({ error: message, code })}\n\n`);
    res.end();
  }
}
