import {
  GeminiServiceError,
  generateProductDescriptionWithGemini,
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
    const result = await generateProductDescriptionWithGemini({
      title: typeof body.title === 'string' ? body.title : '',
      currentDescription:
        typeof body.currentDescription === 'string' ? body.currentDescription : '',
      imageUrl: typeof body.imageUrl === 'string' ? body.imageUrl : '',
      categoryName: typeof body.categoryName === 'string' ? body.categoryName : '',
      condition: typeof body.condition === 'string' ? body.condition : '',
    });
    sendJson(res, 200, result);
  } catch (err) {
    if (err instanceof GeminiServiceError) {
      sendJson(res, err.statusCode, { error: err.message, code: err.code });
      return;
    }
    sendJson(res, 500, {
      error: 'Unable to generate product description. Please try again.',
      code: 'AI_GENERATION_FAILED',
    });
  }
}
