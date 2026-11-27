import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../lib/firebase';

export async function uploadProductImageDirect(
  file: File,
  sellerId: string = 'admin',
  onProgress?: (progressPercent: number) => void
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select a valid image file.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error(`"${file.name}" exceeds the 15MB upload limit.`);
  }

  const safeBaseName =
    file.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'product';
  const ext =
    file.type === 'image/png'
      ? 'png'
      : file.type === 'image/webp'
      ? 'webp'
      : 'jpg';
  const storagePath = `products/${sellerId}/${Date.now()}_${safeBaseName}.${ext}`;
  const storageRef = ref(storage, storagePath);

  return new Promise((resolve, reject) => {
    const uploadTask = uploadBytesResumable(storageRef, file, {
      contentType: file.type || 'image/jpeg',
    });

    uploadTask.on(
      'state_changed',
      (snapshot) => {
        if (onProgress && snapshot.totalBytes > 0) {
          const pct = Math.round(
            (snapshot.bytesTransferred / snapshot.totalBytes) * 100
          );
          onProgress(pct);
        }
      },
      (error) => {
        console.error('Firebase Storage upload error:', error);
        reject(
          new Error(
            error.message || 'Upload failed. Please try again.'
          )
        );
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(downloadUrl);
        } catch (err) {
          console.error('Failed to get download URL:', err);
          reject(
            err instanceof Error
              ? err
              : new Error('Upload failed. Please try again.')
          );
        }
      }
    );
  });
}
