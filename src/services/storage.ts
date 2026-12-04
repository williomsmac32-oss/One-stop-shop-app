const IMGBB_UPLOAD_ENDPOINT = 'https://api.imgbb.com/1/upload';

export const uploadProductImage = async (imageFile: File): Promise<string> => {
  if (!imageFile || imageFile.size === 0) {
    const msg = 'Selected image file is empty or invalid.';
    console.error('[ImgBB Upload Error]', msg);
    throw new Error(msg);
  }

  const rawApiKey = import.meta.env.VITE_IMGBB_API_KEY;
  const apiKey = typeof rawApiKey === 'string' ? rawApiKey.trim() : '';

  if (!apiKey) {
    const msg =
      'ImgBB API key (VITE_IMGBB_API_KEY) is missing in environment variables. Ensure it is set in AI Studio Secrets and restart/rebuild the app.';
    console.error('[ImgBB Upload Error]', msg);
    throw new Error(msg);
  }

  const formData = new FormData();
  formData.append('image', imageFile);

  let response: Response;
  try {
    response = await fetch(
      `${IMGBB_UPLOAD_ENDPOINT}?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        body: formData,
      }
    );
  } catch (err) {
    const msg =
      err instanceof Error
        ? `Network error connecting to ImgBB: ${err.message}`
        : `Network error connecting to ImgBB: ${String(err)}`;
    console.error('[ImgBB Upload Error]', msg, err);
    throw new Error(msg);
  }

  const rawBody = await response.text();
  let data: {
    success?: boolean;
    data?: { url?: string; display_url?: string };
    error?: { message?: string; code?: number };
    status_txt?: string;
  } | null = null;

  try {
    data = rawBody ? JSON.parse(rawBody) : null;
  } catch (parseErr) {
    console.error('[ImgBB Upload Error] Failed to parse ImgBB response as JSON:', {
      status: response.status,
      statusText: response.statusText,
      rawBody,
      parseErr,
    });
  }

  if (!response.ok || !data?.success) {
    const exactError =
      data?.error?.message ||
      data?.status_txt ||
      (rawBody ? rawBody.slice(0, 300) : '') ||
      `ImgBB upload failed with HTTP ${response.status} ${response.statusText}`.trim();

    console.error('[ImgBB Upload Error]', exactError, {
      status: response.status,
      statusText: response.statusText,
      response: data ?? rawBody,
    });
    throw new Error(exactError);
  }

  const imageUrl = data.data?.url || data.data?.display_url;
  if (!imageUrl) {
    const msg = 'ImgBB upload succeeded but returned no image URL.';
    console.error('[ImgBB Upload Error]', msg, data);
    throw new Error(msg);
  }

  return imageUrl;
};
