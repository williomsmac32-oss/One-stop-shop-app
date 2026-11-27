import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const configPath = path.resolve(__dirname, '../firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId?: string;
};

export const PRIMARY_ADMIN_EMAIL = 'williomsmac17@gmail.com';

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  isCustomAdmin?: boolean;
  roleClaim?: string;
  isFirestoreAdmin?: boolean;
}

export type TokenVerifierFn = (
  authorizationHeader: string | undefined
) => Promise<VerifiedFirebaseUser>;

interface CachedTokenEntry {
  user: VerifiedFirebaseUser;
  cachedUntilMs: number;
}

const tokenCache = new Map<string, CachedTokenEntry>();

export function extractBearerToken(authorizationHeader: string | undefined): string {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') {
    throw new Error('Missing Authorization header.');
  }
  const match = authorizationHeader.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) {
    throw new Error('Invalid Authorization header format. Expected Bearer token.');
  }
  return match[1].trim();
}

function parseCustomClaims(rawCustomAttributes?: string): {
  isCustomAdmin: boolean;
  roleClaim?: string;
} {
  if (!rawCustomAttributes || typeof rawCustomAttributes !== 'string') {
    return { isCustomAdmin: false };
  }
  try {
    const parsed = JSON.parse(rawCustomAttributes) as Record<string, unknown>;
    const roleClaim =
      typeof parsed.role === 'string' ? parsed.role.trim().toLowerCase() : undefined;
    const isCustomAdmin =
      parsed.admin === true ||
      parsed.isAdmin === true ||
      roleClaim === 'admin';
    return { isCustomAdmin, roleClaim };
  } catch {
    return { isCustomAdmin: false };
  }
}

async function checkFirestoreAdminRegistry(
  uid: string,
  idToken: string
): Promise<boolean> {
  if (!firebaseConfig.projectId || !uid || !idToken) {
    return false;
  }
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(
    databaseId
  )}/documents/admins/${encodeURIComponent(uid)}`;

  try {
    const res = await fetch(docUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function verifyFirebaseIdToken(
  authorizationHeader: string | undefined
): Promise<VerifiedFirebaseUser> {
  const idToken = extractBearerToken(authorizationHeader);
  const nowMs = Date.now();
  const cached = tokenCache.get(idToken);
  if (cached && cached.cachedUntilMs > nowMs) {
    return cached.user;
  }

  const endpoint = `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
    firebaseConfig.apiKey
  )}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken }),
  });

  if (!response.ok) {
    tokenCache.delete(idToken);
    throw new Error('Firebase Authentication verification failed or token expired.');
  }

  const data = (await response.json()) as {
    users?: Array<{
      localId?: string;
      email?: string;
      emailVerified?: boolean;
      displayName?: string;
      customAttributes?: string;
    }>;
  };

  const user = data.users?.[0];
  if (!user?.localId) {
    throw new Error('Authenticated Firebase user record not found.');
  }

  const email = (user.email || '').trim();
  const emailVerified = Boolean(user.emailVerified);
  const claims = parseCustomClaims(user.customAttributes);
  const isPrimaryEmail =
    emailVerified && email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase();

  let isFirestoreAdmin = false;
  if (emailVerified && !isPrimaryEmail && !claims.isCustomAdmin) {
    isFirestoreAdmin = await checkFirestoreAdminRegistry(user.localId, idToken);
  }

  const verified: VerifiedFirebaseUser = {
    uid: user.localId,
    email,
    emailVerified,
    displayName: (user.displayName || '').trim(),
    isCustomAdmin: claims.isCustomAdmin,
    roleClaim: claims.roleClaim,
    isFirestoreAdmin,
  };

  // Cache briefly (30s) to avoid repeated lookup bursts while preserving quick revocation
  tokenCache.set(idToken, {
    user: verified,
    cachedUntilMs: nowMs + 30_000,
  });

  return verified;
}

export function isAuthorizedAdminUser(user: VerifiedFirebaseUser): boolean {
  if (!user.emailVerified) return false;
  if (user.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  return Boolean(
    user.isCustomAdmin ||
      user.roleClaim === 'admin' ||
      user.isFirestoreAdmin
  );
}
