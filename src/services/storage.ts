import imageCompression from 'browser-image-compression';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../lib/firebase';

const COMPRESSION_TIMEOUT_MS = 5000;
const UPLOAD_TIMEOUT_MS = 15000;

const STORAGE_COMPRESSION_OPTIONS = {
  maxSizeMB: 1,
  maxWidthOrHeight: 1080,
  useWebWorker: false,
};

const INLINE_FALLBACK_COMPRESSION_OPTIONS = {
  maxSizeMB: 0.14,
  maxWidthOrHeight: 1080,
  useWebWorker: false,
  fileType: 'image/jpeg',
};

export async function compressProductImageFile(
  file: File,
  options: { maxSizeMB?: number; maxWidthOrHeight?: number; fileType?: string } = {}
): Promise<File> {
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const compressionPromise = imageCompression(file, {
      ...STORAGE_COMPRESSION_OPTIONS,
      ...options,
      useWebWorker: false,
      signal: controller.signal,
    });

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(new Error(`Image compression timed out after 5 seconds for "${file.name}".`));
      }, COMPRESSION_TIMEOUT_MS);
    });

    return await Promise.race([compressionPromise, timeoutPromise]);
  } catch (error) {
    console.error(
      `Image compression failed or timed out for "${file.name}", using original file:`,
      error
    );
    return file;
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

export async function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const reader = new FileReader();

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        reader.abort();
      } catch {
        // Ignore abort error
      }
      reject(new Error(`Timed out reading image "${file.name}".`));
    }, COMPRESSION_TIMEOUT_MS);

    reader.onerror = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      reject(new Error(`Unable to read image "${file.name}".`));
    };

    reader.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        reject(new Error(`Unable to encode image "${file.name}".`));
        return;
      }
      resolve(result);
    };

    reader.readAsDataURL(file);
  });
}

export async function compressProductImageToDataUrl(file: File): Promise<string> {
  const compressedOrOriginal = await compressProductImageFile(
    file,
    INLINE_FALLBACK_COMPRESSION_OPTIONS
  );
  return readFileAsDataUrl(compressedOrOriginal);
}

export async function uploadFileToFirebaseStorage(
  fileToUpload: File,
  sellerId: string,
  onProgress?: (progressPercent: number) => void,
  timeoutMs = UPLOAD_TIMEOUT_MS
): Promise<string> {
  if (fileToUpload.size > 15 * 1024 * 1024) {
    throw new Error(`"${fileToUpload.name}" exceeds the 15MB upload limit.`);
  }

  const safeBaseName =
    fileToUpload.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'product';
  const ext =
    fileToUpload.type === 'image/png'
      ? 'png'
      : fileToUpload.type === 'image/webp'
      ? 'webp'
      : 'jpg';
  const storagePath = `products/${sellerId}/${Date.now()}_${safeBaseName}.${ext}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    let settled = false;
    const uploadTask = uploadBytesResumable(storageRef, fileToUpload, {
      contentType: fileToUpload.type || 'image/jpeg',
    });

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        uploadTask.cancel();
      } catch {
        // Ignore cancel failure
      }
      const timeoutError = new Error('Upload timed out. Please try again.') as Error & {
        code?: string;
      };
      timeoutError.code = 'storage/timeout';
      reject(timeoutError);
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timeoutId);
    };

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
          onProgress(pct);
        }
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        console.error('Firebase Storage upload error:', error);
        const wrappedError = new Error(
          error.code === 'storage/unauthorized'
            ? 'Storage upload permission denied.'
            : error.message || 'Upload failed. Please try again.'
        ) as Error & { code?: string };
        wrappedError.code = error.code;
        reject(wrappedError);
      },
      async () => {
        if (settled) return;
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          settled = true;
          cleanup();
          resolve(downloadUrl);
        } catch (err) {
          settled = true;
          cleanup();
          console.error('Failed to get download URL:', err);
          reject(err instanceof Error ? err : new Error('Upload failed. Please try again.'));
        }
      }
    );
  });
}

export async function uploadProductImage(
  file: File,
  sellerId: string,
  onProgress?: (progressPercent: number) => void
): Promise<string> {
  const compressedOrOriginal = await compressProductImageFile(file);
  return uploadFileToFirebaseStorage(compressedOrOriginal, sellerId, onProgress);
}
