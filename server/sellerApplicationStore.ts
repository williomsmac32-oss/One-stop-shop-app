import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface StoredSellerApplication {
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
  sellerApplicationStatus:
    | 'awaiting_email_verification'
    | 'awaiting_payment'
    | 'pending_verification'
    | 'approved'
    | 'rejected';
  paymentStatus: 'unpaid' | 'pending' | 'verified' | 'rejected';
  paymentReference?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export class SellerApplicationStoreError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = 'SellerApplicationStoreError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function normalizeIdKey(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function isValidProtectedStudentIdCardRef(
  ref: string,
  sellerUid: string
): boolean {
  if (!ref || !sellerUid) return false;
  if (ref.startsWith(`/api/seller-id-cards/${sellerUid}`)) {
    return true;
  }
  // Authenticated Firebase Storage SDK reference (never a public download token URL)
  if (ref.startsWith(`fbstorage://sellerStudentIdCards/${sellerUid}/`)) {
    return !ref.includes('..');
  }
  return false;
}

export function isValidProfilePhotoRef(ref: string, sellerUid: string): boolean {
  if (!ref || !sellerUid) return false;
  if (ref.startsWith(`/api/seller-photos/${sellerUid}`)) {
    return true;
  }
  if (ref.startsWith(`fbstorage://sellerProfilePhotos/${sellerUid}/`)) {
    return !ref.includes('..');
  }
  return (
    ref.startsWith('https://firebasestorage.googleapis.com/') &&
    (ref.includes(`sellerProfilePhotos/${sellerUid}/`) ||
      ref.includes(`sellerProfilePhotos%2F${sellerUid}%2F`))
  );
}

export function createSellerApplicationStore(dataDir?: string) {
  const dir = dataDir || path.resolve(__dirname, '../.data');
  const filePath = path.join(dir, 'seller-applications.json');

  function ensureDir(): void {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
  }

  function loadAll(): Record<string, StoredSellerApplication> {
    ensureDir();
    if (!fs.existsSync(filePath)) {
      return {};
    }
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, StoredSellerApplication>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function saveAll(records: Record<string, StoredSellerApplication>): void {
    ensureDir();
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(records, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
  }

  function saveApplication(params: {
    sellerUid: string;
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
    emailVerified: boolean;
    emailVerifiedAtMs: number | null;
    paymentReference?: string;
    sellerApplicationStatus?: StoredSellerApplication['sellerApplicationStatus'];
    paymentStatus?: StoredSellerApplication['paymentStatus'];
  }): StoredSellerApplication {
    const uid = params.sellerUid.trim();
    if (!uid) {
      throw new SellerApplicationStoreError('Authenticated seller UID is required.', 401, 'UNAUTHENTICATED');
    }

    const fullName = normalizeText(params.fullName || '').slice(0, 120);
    const email = (params.email || '').trim().toLowerCase().slice(0, 254);
    const phoneNumber = normalizeText(params.phoneNumber || '').slice(0, 24);
    const studentId = normalizeText(params.studentId || '').slice(0, 64);
    const studentIdCardUrl = (params.studentIdCardUrl || '').trim().slice(0, 1000);
    const profilePhotoUrl = (params.profilePhotoUrl || '').trim().slice(0, 1000);
    const description = (params.description || '').trim().slice(0, 800);
    const storeName = normalizeText(params.storeName || '').slice(0, 100);
    const location = normalizeText(params.location || '').slice(0, 120);
    const whatsappNumber = (params.whatsappNumber || '').replace(/[^0-9]/g, '').slice(0, 20);

    if (fullName.length < 2) {
      throw new SellerApplicationStoreError('Full name must be at least 2 characters.', 400, 'INVALID_FULL_NAME');
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new SellerApplicationStoreError('A valid email address is required.', 400, 'INVALID_EMAIL');
    }
    if (!params.emailVerified) {
      throw new SellerApplicationStoreError(
        'Please verify your email address before saving your seller registration.',
        403,
        'EMAIL_NOT_VERIFIED'
      );
    }
    if (phoneNumber.length < 7) {
      throw new SellerApplicationStoreError('Please enter a valid phone number.', 400, 'INVALID_PHONE');
    }

    if (!isValidProtectedStudentIdCardRef(studentIdCardUrl, uid)) {
      throw new SellerApplicationStoreError(
        'Please upload a clear University Student ID card photograph (JPG, JPEG, or PNG) before continuing.',
        400,
        'MISSING_STUDENT_ID_CARD'
      );
    }

    if (!isValidProfilePhotoRef(profilePhotoUrl, uid)) {
      throw new SellerApplicationStoreError(
        'Please upload a clear profile photograph before continuing.',
        400,
        'MISSING_PROFILE_PHOTO'
      );
    }
    if (storeName.length < 2) {
      throw new SellerApplicationStoreError('Store name must be at least 2 characters.', 400, 'INVALID_STORE_NAME');
    }
    if (!/^[0-9]{7,15}$/.test(whatsappNumber)) {
      throw new SellerApplicationStoreError(
        'Please enter a valid WhatsApp number (7 to 15 digits).',
        400,
        'INVALID_WHATSAPP'
      );
    }
    if (location.length < 2) {
      throw new SellerApplicationStoreError('Please enter your campus axis or pickup location.', 400, 'INVALID_LOCATION');
    }

    const records = loadAll();
    const existing = records[uid];

    if (
      existing &&
      (existing.sellerApplicationStatus === 'approved' ||
        existing.sellerApplicationStatus === 'pending_verification')
    ) {
      throw new SellerApplicationStoreError(
        'Your seller application has already been submitted or approved and cannot be recreated.',
        409,
        'DUPLICATE_APPLICATION'
      );
    }

    // Prevent duplicate seller accounts across distinct UIDs using same Store Name or Email
    const targetStoreKey = normalizeIdKey(storeName);

    for (const [otherUid, other] of Object.entries(records)) {
      if (otherUid === uid) continue;
      if (other.sellerApplicationStatus === 'rejected') continue;

      if (targetStoreKey && normalizeIdKey(other.storeName) === targetStoreKey) {
        throw new SellerApplicationStoreError(
          'This store name is already registered by another seller. Please choose a unique store name.',
          409,
          'DUPLICATE_STORE_NAME'
        );
      }
      if (other.email.toLowerCase() === email) {
        throw new SellerApplicationStoreError(
          'A seller account with this email address already exists.',
          409,
          'DUPLICATE_EMAIL'
        );
      }
    }

    const nowMs = Date.now();
    const nextRecord: StoredSellerApplication = {
      sellerUid: uid,
      fullName,
      email,
      phoneNumber,
      ...(studentId ? { studentId } : {}),
      studentIdCardUrl,
      profilePhotoUrl,
      description,
      storeName,
      universityId: (params.universityId || 'fuo').trim().slice(0, 64),
      universityCode: (params.universityCode || 'FUO').trim().slice(0, 20),
      universityName: (params.universityName || 'Federal University Otuoke').trim().slice(0, 140),
      whatsappNumber,
      location,
      emailVerified: true,
      emailVerifiedAtMs: params.emailVerifiedAtMs || nowMs,
      sellerApplicationStatus: params.sellerApplicationStatus || 'awaiting_payment',
      paymentStatus: params.paymentStatus || 'unpaid',
      paymentReference: params.paymentReference || existing?.paymentReference || '',
      createdAtMs: existing?.createdAtMs || nowMs,
      updatedAtMs: nowMs,
    };

    records[uid] = nextRecord;
    saveAll(records);
    return nextRecord;
  }

  function updateApplicationStatus(params: {
    sellerUid: string;
    sellerApplicationStatus: StoredSellerApplication['sellerApplicationStatus'];
    paymentStatus: StoredSellerApplication['paymentStatus'];
    paymentReference?: string;
  }): StoredSellerApplication | null {
    const records = loadAll();
    const existing = records[params.sellerUid];
    if (!existing) return null;
    if (existing.sellerApplicationStatus === 'approved') {
      return existing;
    }

    const updated: StoredSellerApplication = {
      ...existing,
      sellerApplicationStatus: params.sellerApplicationStatus,
      paymentStatus: params.paymentStatus,
      paymentReference: params.paymentReference || existing.paymentReference,
      updatedAtMs: Date.now(),
    };
    records[params.sellerUid] = updated;
    saveAll(records);
    return updated;
  }

  function getApplication(sellerUid: string): StoredSellerApplication | null {
    const records = loadAll();
    return records[sellerUid] || null;
  }

  function listApplications(): StoredSellerApplication[] {
    const records = loadAll();
    return Object.values(records).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }

  return {
    saveApplication,
    updateApplicationStatus,
    getApplication,
    listApplications,
  };
}

export const defaultSellerApplicationStore = createSellerApplicationStore();
