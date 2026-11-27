import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { buildApiUrl } from '../lib/apiClient';
import { auth, storage } from '../lib/firebase';

export interface EmailOtpConfigStatus {
  configured: boolean;
  provider: string | null;
  missingVariables: string[];
}

export interface SendOtpResponse {
  sent: true;
  email: string;
  provider: string;
  expiresAtMs: number;
  expiresInSeconds: number;
  cooldownSeconds: number;
}

export interface VerifyOtpResponse {
  verified: true;
  email: string;
  verifiedAtMs: number;
  expiresAtMs: number;
  emailVerificationProof: string;
}

export interface OtpStatusResponse {
  email: string;
  emailVerified: boolean;
  verifiedAtMs: number | null;
  cooldownRemainingSeconds: number;
  pendingExpiresAtMs: number | null;
  remainingSendsInWindow: number;
}

export interface PreparePaymentResponse {
  paymentReference: string;
  email: string;
  verifiedAtMs: number;
  issuedAtMs: number;
}

export const MAX_STUDENT_ID_CARD_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export class ApiClientError extends Error {
  status: number;
  code: string;
  retryAfterSeconds?: number;
  attemptsRemaining?: number;
  missingVariables?: string[];

  constructor(
    message: string,
    status: number,
    code: string,
    extras?: {
      retryAfterSeconds?: number;
      attemptsRemaining?: number;
      missingVariables?: string[];
    }
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = extras?.retryAfterSeconds;
    this.attemptsRemaining = extras?.attemptsRemaining;
    this.missingVariables = extras?.missingVariables;
  }
}

async function getBearerHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError('Sign in to continue.', 401, 'UNAUTHENTICATED');
  }
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiClientError(
      String(body.error || `Request failed with status ${res.status}`),
      res.status,
      String(body.code || 'REQUEST_FAILED'),
      {
        retryAfterSeconds:
          typeof body.retryAfterSeconds === 'number'
            ? body.retryAfterSeconds
            : undefined,
        attemptsRemaining:
          typeof body.attemptsRemaining === 'number'
            ? body.attemptsRemaining
            : undefined,
        missingVariables: Array.isArray(body.missingVariables)
          ? (body.missingVariables as string[])
          : undefined,
      }
    );
  }
  return body as T;
}

export async function fetchEmailOtpConfig(): Promise<EmailOtpConfigStatus> {
  const res = await fetch(buildApiUrl('/api/seller-otp/config'), { cache: 'no-store' });
  return parseJsonResponse<EmailOtpConfigStatus>(res);
}

export async function fetchAuthorizedAdminStatus(): Promise<{
  authorized: boolean;
  isPrimaryAdmin?: boolean;
  isAllowlistedAdmin?: boolean;
  isCustomAdmin?: boolean;
  isFirestoreAdmin?: boolean;
  email?: string;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/admin/verify'), {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  return parseJsonResponse<{
    authorized: boolean;
    isPrimaryAdmin?: boolean;
    isAllowlistedAdmin?: boolean;
    isCustomAdmin?: boolean;
    isFirestoreAdmin?: boolean;
    email?: string;
  }>(res);
}

export async function syncAdminCustomClaims(): Promise<{
  authorized: boolean;
  claimsSynced: boolean;
}> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/admin/claims/sync'), {
    method: 'POST',
    headers,
    cache: 'no-store',
  });
  return parseJsonResponse<{
    authorized: boolean;
    claimsSynced: boolean;
  }>(res);
}

export async function fetchSellerOtpStatus(
  email: string
): Promise<OtpStatusResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(
    buildApiUrl(`/api/seller-otp/status?email=${encodeURIComponent(email.trim())}`),
    {
      method: 'GET',
      headers,
      cache: 'no-store',
    }
  );
  return parseJsonResponse<OtpStatusResponse>(res);
}

export async function sendSellerEmailOtp(params: {
  email: string;
  fullName: string;
}): Promise<SendOtpResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-otp/send'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<SendOtpResponse>(res);
}

export async function verifySellerEmailOtp(params: {
  email: string;
  code: string;
}): Promise<VerifyOtpResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-otp/verify'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VerifyOtpResponse>(res);
}

export async function verifySellerFirebaseEmail(params: {
  email: string;
}): Promise<VerifyOtpResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-otp/verify-firebase-email'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<VerifyOtpResponse>(res);
}

export async function prepareSellerPaymentReference(params: {
  email: string;
  emailVerificationProof: string;
  allowReuseForRetry?: boolean;
}): Promise<PreparePaymentResponse> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-payments/prepare'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<PreparePaymentResponse>(res);
}

async function compressProfilePhotoToBase64(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Only image files (JPG, PNG, WebP) are supported.');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Profile photograph must be smaller than 10MB.');
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 900;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Unable to process profile photograph.'));
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      resolve(dataUrl);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to read image "${file.name}".`));
    };

    img.src = objectUrl;
  });
}

function validateStudentIdCardFile(file: File): 'image/jpeg' | 'image/png' {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  const isJpgMime = mime === 'image/jpeg' || mime === 'image/jpg';
  const isPngMime = mime === 'image/png';
  const isJpgExt = /\.(jpg|jpeg)$/i.test(name);
  const isPngExt = /\.png$/i.test(name);

  if (mime && !isJpgMime && !isPngMime) {
    throw new Error(
      'Unsupported file format. Upload a clear Photo ID card in JPG, JPEG, or PNG format.'
    );
  }
  if (!mime && !isJpgExt && !isPngExt) {
    throw new Error(
      'Unsupported file format. Upload a clear Photo ID card in JPG, JPEG, or PNG format.'
    );
  }
  if (file.size <= 0) {
    throw new Error('Selected ID card image file is empty.');
  }
  if (file.size > MAX_STUDENT_ID_CARD_FILE_BYTES) {
    throw new Error(
      'Photo ID card photograph must be 5MB or smaller.'
    );
  }

  return isPngMime || (!mime && isPngExt) ? 'image/png' : 'image/jpeg';
}

async function processStudentIdCardToBase64(
  file: File
): Promise<{ dataUrl: string; outputMime: 'image/jpeg' | 'image/png'; ext: 'jpg' | 'png' }> {
  const targetMime = validateStudentIdCardFile(file);

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1400;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Unable to process ID card image.'));
        return;
      }
      if (targetMime === 'image/jpeg') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(img, 0, 0, width, height);

      let dataUrl =
        targetMime === 'image/png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.88);
      let outputMime: 'image/jpeg' | 'image/png' = targetMime;
      let ext: 'jpg' | 'png' = targetMime === 'image/png' ? 'png' : 'jpg';

      // If PNG conversion is overly large (> 4MB raw base64), convert cleanly to high-quality JPEG
      if (dataUrl.length > 5_200_000) {
        const bgCanvas = document.createElement('canvas');
        bgCanvas.width = width;
        bgCanvas.height = height;
        const bgCtx = bgCanvas.getContext('2d');
        if (bgCtx) {
          bgCtx.fillStyle = '#ffffff';
          bgCtx.fillRect(0, 0, width, height);
          bgCtx.drawImage(canvas, 0, 0);
          dataUrl = bgCanvas.toDataURL('image/jpeg', 0.86);
          outputMime = 'image/jpeg';
          ext = 'jpg';
        }
      }

      resolve({ dataUrl, outputMime, ext });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Unable to read image "${file.name}". Please choose a valid JPG or PNG file.`));
    };

    img.src = objectUrl;
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/);
  const mime = mimeMatch?.[1] || 'image/jpeg';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function uploadProtectedSellerPhoto(file: File): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError('Sign in to continue.', 401, 'UNAUTHENTICATED');
  }

  const base64DataUrl = await compressProfilePhotoToBase64(file);

  // Attempt direct upload to Firebase Storage first; fall back seamlessly to
  // authenticated /api/seller-photos if Storage rules/CORS block client writes.
  try {
    const photoBlob = dataUrlToBlob(base64DataUrl);
    const storagePath = `sellerProfilePhotos/${user.uid}/profile_${Date.now()}.jpg`;
    const storageRef = ref(storage, storagePath);
    const uploadPromise = (async () => {
      await uploadBytes(storageRef, photoBlob, { contentType: 'image/jpeg' });
      return getDownloadURL(storageRef);
    })();
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Storage upload timed out')), 7000)
    );
    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    if (downloadUrl && downloadUrl.startsWith('https://')) {
      return downloadUrl;
    }
  } catch {
    // Graceful fallback to authenticated server-hosted photo storage
  }

  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-photos'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ imageBase64: base64DataUrl }),
  });
  const result = await parseJsonResponse<{ photoUrl: string }>(res);
  return result.photoUrl;
}

export async function uploadProtectedStudentIdCard(file: File): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiClientError('Sign in to continue.', 401, 'UNAUTHENTICATED');
  }

  const { dataUrl, outputMime, ext } = await processStudentIdCardToBase64(file);

  // Save authenticated backend copy first so authorized admins always have
  // RBAC-verified preview access even if bucket CORS/rules on transferred projects lag.
  const headers = await getBearerHeaders();
  const serverRes = await fetch(buildApiUrl('/api/seller-id-cards'), {
    method: 'POST',
    headers,
    body: JSON.stringify({ imageBase64: dataUrl }),
  });
  const serverSaved = await parseJsonResponse<{
    studentIdCardUrl: string;
    uploadedAtMs: number;
  }>(serverRes);

  // Also upload directly to private Firebase Storage path `sellerStudentIdCards/{uid}/...`
  // NEVER call getDownloadURL() so no public URL/token is created!
  try {
    const cardBlob = dataUrlToBlob(dataUrl);
    const ts = serverSaved.uploadedAtMs || Date.now();
    const storagePath = `sellerStudentIdCards/${user.uid}/student_id_${ts}.${ext}`;
    const storageRef = ref(storage, storagePath);
    const uploadPromise = uploadBytes(storageRef, cardBlob, {
      contentType: outputMime,
    });
    const timeoutPromise = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Storage upload timed out')), 7000)
    );
    await Promise.race([uploadPromise, timeoutPromise]);
    return `fbstorage://${storagePath}?fallbackUid=${encodeURIComponent(
      user.uid
    )}&v=${ts}`;
  } catch {
    // Seamless fallback to authenticated /api/seller-id-cards/{uid}
    return serverSaved.studentIdCardUrl;
  }
}

export interface ServerSellerApplicationRecord {
  sellerUid: string;
  fullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl: string;
  profilePhotoUrl: string;
  description: string;
  storeName: string;
  universityId: string;
  universityCode: string;
  universityName: string;
  whatsappNumber: string;
  location: string;
  emailVerified: boolean;
  emailVerifiedAtMs: number | null;
  sellerApplicationStatus: string;
  paymentStatus: string;
  paymentReference?: string;
}

export async function saveSellerApplicationMetadata(params: {
  fullName: string;
  email: string;
  phoneNumber: string;
  studentId?: string;
  studentIdCardUrl: string;
  profilePhotoUrl: string;
  description?: string;
  storeName: string;
  universityId: string;
  universityCode: string;
  universityName: string;
  whatsappNumber: string;
  location: string;
  emailVerificationProof: string;
}): Promise<ServerSellerApplicationRecord> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-applications'), {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  return parseJsonResponse<ServerSellerApplicationRecord>(res);
}

export async function notifySellerApplicationPaymentSubmitted(
  paymentReference: string
): Promise<void> {
  try {
    const headers = await getBearerHeaders();
    await fetch(buildApiUrl('/api/seller-applications/payment-submitted'), {
      method: 'POST',
      headers,
      body: JSON.stringify({ paymentReference }),
    });
  } catch {
    // Non-fatal metadata sync
  }
}

export async function fetchMySellerApplicationMetadata(): Promise<ServerSellerApplicationRecord | null> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-applications/me'), {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = await parseJsonResponse<{
    application: ServerSellerApplicationRecord | null;
  }>(res);
  return data.application || null;
}

export async function fetchAllSellerApplicationsAdmin(): Promise<
  ServerSellerApplicationRecord[]
> {
  const headers = await getBearerHeaders();
  const res = await fetch(buildApiUrl('/api/seller-applications'), {
    method: 'GET',
    headers,
    cache: 'no-store',
  });
  const data = await parseJsonResponse<{
    applications: ServerSellerApplicationRecord[];
  }>(res);
  return data.applications || [];
}
