export type BannerContrastClass = 'text-white' | 'text-black';

/**
 * Loads a banner image into an offscreen canvas, computes its average RGB
 * perceived luminance, and returns `text-white` for dark images or
 * `text-black` for light images. Falls back safely to `text-white` on CORS
 * or image load errors.
 */
export function getContrastColor(imageUrl: string): Promise<BannerContrastClass> {
  if (typeof window === 'undefined' || !imageUrl || typeof imageUrl !== 'string') {
    return Promise.resolve('text-white');
  }

  return new Promise((resolve) => {
    const img = new Image();
    if (!imageUrl.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const sampleSize = 48;
        canvas.width = sampleSize;
        canvas.height = sampleSize;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('text-white');
          return;
        }

        ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
        const { data } = ctx.getImageData(0, 0, sampleSize, sampleSize);

        let totalR = 0;
        let totalG = 0;
        let totalB = 0;
        let count = 0;

        for (let i = 0; i < data.length; i += 4) {
          const alpha = data[i + 3];
          if (alpha > 10) {
            totalR += data[i];
            totalG += data[i + 1];
            totalB += data[i + 2];
            count += 1;
          }
        }

        if (count === 0) {
          resolve('text-white');
          return;
        }

        const avgR = totalR / count;
        const avgG = totalG / count;
        const avgB = totalB / count;
        const luminance = 0.299 * avgR + 0.587 * avgG + 0.114 * avgB;

        resolve(luminance >= 140 ? 'text-black' : 'text-white');
      } catch {
        resolve('text-white');
      }
    };

    img.onerror = () => {
      resolve('text-white');
    };

    img.src = imageUrl;
  });
}
