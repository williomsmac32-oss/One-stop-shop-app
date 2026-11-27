import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const MAX_SELLER_PHOTO_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_STUDENT_ID_CARD_BYTES = 5 * 1024 * 1024; // 5 MB

export class PhotoStorageError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'PhotoStorageError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

interface PhotoMeta {
  sellerUid: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  ext: 'jpg' | 'png' | 'webp';
  sizeBytes: number;
  uploadedAtMs: number;
}

function isValidUid(uid: string): boolean {
  return typeof uid === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(uid);
}

function detectImageTypeFromBuffer(
  buf: Buffer
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | null {
  if (buf.length < 12) return null;

  // JPEG magic: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimeType: 'image/jpeg', ext: 'jpg' };
  }

  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mimeType: 'image/png', ext: 'png' };
  }

  // WebP magic: "RIFF" .... "WEBP"
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', ext: 'webp' };
  }

  return null;
}

export function createPhotoStorage(baseDir?: string) {
  const photosDir =
    baseDir || path.resolve(__dirname, '../.data/seller-photos');
  const idCardsDir = baseDir
    ? path.join(baseDir, 'student-id-cards')
    : path.resolve(__dirname, '../.data/seller-id-cards');

  function ensureDir(dir: string): void {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  function decodeBase64Image(
    imageBase64: string,
    maxBytes: number,
    missingMsg: string,
    tooLargeMsg: string
  ): Buffer {
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      throw new PhotoStorageError(missingMsg, 400, 'MISSING_IMAGE');
    }

    const stripped = imageBase64.replace(
      /^data:image\/[a-zA-Z0-9.+-]+;base64,/,
      ''
    );
    const buffer = Buffer.from(stripped, 'base64');

    if (buffer.length === 0) {
      throw new PhotoStorageError('Uploaded image file is empty.', 400, 'EMPTY_IMAGE');
    }

    if (buffer.length > maxBytes) {
      throw new PhotoStorageError(tooLargeMsg, 413, 'IMAGE_TOO_LARGE');
    }

    return buffer;
  }

  function saveSellerPhoto(params: {
    sellerUid: string;
    imageBase64: string;
  }): {
    photoUrl: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAtMs: number;
  } {
    if (!isValidUid(params.sellerUid)) {
      throw new PhotoStorageError('Invalid seller UID.', 400, 'INVALID_UID');
    }

    const buffer = decodeBase64Image(
      params.imageBase64,
      MAX_SELLER_PHOTO_BYTES,
      'Profile photograph data is required.',
      'Profile photograph exceeds the 2MB maximum size limit.'
    );

    const detected = detectImageTypeFromBuffer(buffer);
    if (!detected) {
      throw new PhotoStorageError(
        'Unsupported image format. Upload a clear JPG, PNG, or WebP photograph.',
        400,
        'UNSUPPORTED_IMAGE_FORMAT'
      );
    }

    ensureDir(photosDir);

    // Remove previous extension variants for cleanliness
    for (const oldExt of ['jpg', 'png', 'webp']) {
      const oldFile = path.join(photosDir, `${params.sellerUid}.${oldExt}`);
      if (oldExt !== detected.ext && fs.existsSync(oldFile)) {
        fs.unlinkSync(oldFile);
      }
    }

    const uploadedAtMs = Date.now();
    const imagePath = path.join(photosDir, `${params.sellerUid}.${detected.ext}`);
    const metaPath = path.join(photosDir, `${params.sellerUid}.meta.json`);

    fs.writeFileSync(imagePath, buffer, { mode: 0o600 });
    const meta: PhotoMeta = {
      sellerUid: params.sellerUid,
      mimeType: detected.mimeType,
      ext: detected.ext,
      sizeBytes: buffer.length,
      uploadedAtMs,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta), { mode: 0o600 });

    return {
      photoUrl: `/api/seller-photos/${params.sellerUid}?v=${uploadedAtMs}`,
      mimeType: detected.mimeType,
      sizeBytes: buffer.length,
      uploadedAtMs,
    };
  }

  function readFromDir(dir: string, sellerUid: string): {
    buffer: Buffer;
    mimeType: string;
    sizeBytes: number;
  } | null {
    if (!isValidUid(sellerUid)) {
      throw new PhotoStorageError('Invalid seller UID.', 400, 'INVALID_UID');
    }

    const metaPath = path.join(dir, `${sellerUid}.meta.json`);
    if (!fs.existsSync(metaPath)) {
      return null;
    }

    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as PhotoMeta;
      const imagePath = path.join(dir, `${sellerUid}.${meta.ext}`);
      if (!fs.existsSync(imagePath)) {
        return null;
      }
      const buffer = fs.readFileSync(imagePath);
      return {
        buffer,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes,
      };
    } catch {
      return null;
    }
  }

  function readSellerPhoto(sellerUid: string) {
    return readFromDir(photosDir, sellerUid);
  }

  function saveSellerStudentIdCard(params: {
    sellerUid: string;
    imageBase64: string;
  }): {
    studentIdCardUrl: string;
    mimeType: string;
    sizeBytes: number;
    uploadedAtMs: number;
  } {
    if (!isValidUid(params.sellerUid)) {
      throw new PhotoStorageError('Invalid seller UID.', 400, 'INVALID_UID');
    }

    const buffer = decodeBase64Image(
      params.imageBase64,
      MAX_STUDENT_ID_CARD_BYTES,
      'University Student ID card photograph data is required.',
      'Student ID card photograph exceeds the 5MB maximum size limit.'
    );

    const detected = detectImageTypeFromBuffer(buffer);
    if (!detected || (detected.ext !== 'jpg' && detected.ext !== 'png')) {
      throw new PhotoStorageError(
        'Unsupported Student ID card format. Only JPG, JPEG, and PNG images are accepted.',
        400,
        'UNSUPPORTED_ID_CARD_FORMAT'
      );
    }

    ensureDir(idCardsDir);

    for (const oldExt of ['jpg', 'png']) {
      const oldFile = path.join(idCardsDir, `${params.sellerUid}.${oldExt}`);
      if (oldExt !== detected.ext && fs.existsSync(oldFile)) {
        fs.unlinkSync(oldFile);
      }
    }

    const uploadedAtMs = Date.now();
    const imagePath = path.join(idCardsDir, `${params.sellerUid}.${detected.ext}`);
    const metaPath = path.join(idCardsDir, `${params.sellerUid}.meta.json`);

    fs.writeFileSync(imagePath, buffer, { mode: 0o600 });
    const meta: PhotoMeta = {
      sellerUid: params.sellerUid,
      mimeType: detected.mimeType,
      ext: detected.ext,
      sizeBytes: buffer.length,
      uploadedAtMs,
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta), { mode: 0o600 });

    return {
      studentIdCardUrl: `/api/seller-id-cards/${params.sellerUid}?v=${uploadedAtMs}`,
      mimeType: detected.mimeType,
      sizeBytes: buffer.length,
      uploadedAtMs,
    };
  }

  function readSellerStudentIdCard(sellerUid: string) {
    return readFromDir(idCardsDir, sellerUid);
  }

  return {
    saveSellerPhoto,
    readSellerPhoto,
    saveSellerStudentIdCard,
    readSellerStudentIdCard,
  };
}

export const defaultPhotoStorage = createPhotoStorage();
