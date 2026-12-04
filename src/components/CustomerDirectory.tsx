import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  ShieldAlert,
  Users,
  X,
} from 'lucide-react';
import { auth, db, type FirestoreErrorInfo, OperationType } from '../lib/firebase';
import type { CurrencyCode, UserRole } from '../types/marketplace';
import { sanitizeSafeImageUrl } from '../utils/formatters';
import { useToast } from './Toast';

const PAGE_SIZE = 25;

interface CustomerRow {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  country?: string;
  currency?: CurrencyCode;
  role: UserRole;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function toTimestampMs(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && value !== null) {
    if (
      'toMillis' in value &&
      typeof (value as { toMillis?: () => number }).toMillis === 'function'
    ) {
      return (value as { toMillis: () => number }).toMillis();
    }
    if (
      'seconds' in value &&
      typeof (value as { seconds?: unknown }).seconds === 'number'
    ) {
      return (value as { seconds: number }).seconds * 1000;
    }
  }
  return null;
}

function formatJoinDate(value: unknown): string {
  const ms = toTimestampMs(value);
  if (!ms) return '—';
  try {
    return new Date(ms).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

function formatJoinDateIso(value: unknown): string {
  const ms = toTimestampMs(value);
  if (!ms) return '';
  try {
    return new Date(ms).toISOString();
  } catch {
    return '';
  }
}

function getInitials(name?: string, email?: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function isPermissionDeniedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    const text = String(err || '').toLowerCase();
    return (
      text.includes('permission-denied') ||
      text.includes('missing or insufficient permissions')
    );
  }
  const code = String((err as { code?: unknown }).code || '').toLowerCase();
  const message = String((err as { message?: unknown }).message || '').toLowerCase();
  return (
    code.includes('permission-denied') ||
    message.includes('permission-denied') ||
    message.includes('missing or insufficient permissions')
  );
}

function logStructuredFirestoreError(
  error: unknown,
  path: string
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType: OperationType.LIST,
    path,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

function escapeCsvCell(raw: string): string {
  const value = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function mapDocToCustomer(docSnap: QueryDocumentSnapshot<DocumentData>): CustomerRow {
  const raw = (docSnap.data() || {}) as Record<string, unknown>;
  const rawRole = String(raw.role || 'buyer');
  const role: UserRole =
    rawRole === 'admin' || rawRole === 'seller' ? rawRole : 'buyer';
  const rawCurrency = String(raw.currency || '').toUpperCase();
  const currency: CurrencyCode | undefined =
    rawCurrency === 'NGN' ||
    rawCurrency === 'USD' ||
    rawCurrency === 'GBP' ||
    rawCurrency === 'EUR' ||
    rawCurrency === 'CAD' ||
    rawCurrency === 'GHS'
      ? (rawCurrency as CurrencyCode)
      : undefined;

  return {
    uid: typeof raw.uid === 'string' && raw.uid ? raw.uid : docSnap.id,
    displayName:
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim()
        : 'Store Buyer',
    email: typeof raw.email === 'string' ? raw.email.trim() : '',
    photoURL: typeof raw.photoURL === 'string' ? raw.photoURL.trim() : '',
    country: typeof raw.country === 'string' && raw.country.trim() ? raw.country.trim() : undefined,
    currency,
    role,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export const CustomerDirectory: React.FC = () => {
  const { showToast } = useToast();

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [limitCount, setLimitCount] = useState<number>(PAGE_SIZE);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!authReady) return;

    if (!authUser) {
      setCustomers([]);
      setHasMore(false);
      setLoading(false);
      setLoadingMore(false);
      setAccessDenied(true);
      setErrorMessage(
        'Please sign in with an authorized admin Firebase account to view the Customer Directory.'
      );
      return;
    }

    let unsubscribe: (() => void) | undefined;
    let cancelled = false;

    setAccessDenied(false);
    setErrorMessage(null);
    if (limitCount === PAGE_SIZE) {
      setLoading(true);
    }

    try {
      const usersRef = collection(db, 'users');
      const usersQuery = query(
        usersRef,
        orderBy('createdAt', 'desc'),
        limit(limitCount + 1)
      );

      unsubscribe = onSnapshot(
        usersQuery,
        (snapshot) => {
          if (cancelled) return;
          const docs = snapshot.docs;
          const moreAvailable = docs.length > limitCount;
          const sliced = moreAvailable ? docs.slice(0, limitCount) : docs;
          setCustomers(sliced.map(mapDocToCustomer));
          setHasMore(moreAvailable);
          setLoading(false);
          setLoadingMore(false);
          setAccessDenied(false);
          setErrorMessage(null);
        },
        (error) => {
          if (cancelled) return;
          logStructuredFirestoreError(error, 'users');
          setCustomers([]);
          setHasMore(false);
          setLoading(false);
          setLoadingMore(false);
          if (isPermissionDeniedError(error)) {
            setAccessDenied(true);
            setErrorMessage(
              'Missing or insufficient permissions to list the users collection.'
            );
          } else {
            setAccessDenied(false);
            setErrorMessage(
              error instanceof Error
                ? error.message
                : 'Unable to load customers from Firestore.'
            );
          }
        }
      );
    } catch (error) {
      logStructuredFirestoreError(error, 'users');
      setCustomers([]);
      setHasMore(false);
      setLoading(false);
      setLoadingMore(false);
      if (isPermissionDeniedError(error)) {
        setAccessDenied(true);
        setErrorMessage(
          'Missing or insufficient permissions to list the users collection.'
        );
      } else {
        setAccessDenied(false);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'Failed to initialize Customer Directory listener.'
        );
      }
    }

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [authReady, authUser, limitCount, retryTick]);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (customer) =>
        customer.displayName.toLowerCase().includes(q) ||
        customer.email.toLowerCase().includes(q)
    );
  }, [customers, searchQuery]);

  const handleLoadMore = () => {
    if (loading || loadingMore || !hasMore) return;
    setLoadingMore(true);
    setLimitCount((prev) => prev + PAGE_SIZE);
  };

  const handleRetry = () => {
    setLoading(true);
    setAccessDenied(false);
    setErrorMessage(null);
    setRetryTick((prev) => prev + 1);
  };

  const handleCopyEmail = async (email: string, uid: string) => {
    if (!email) return;
    try {
      await navigator.clipboard.writeText(email);
      setCopiedUid(uid);
      window.setTimeout(() => setCopiedUid(null), 1600);
      showToast('Customer email copied.', 'info');
    } catch {
      showToast('Unable to copy email.', 'error');
    }
  };

  const handleDownloadCsv = () => {
    if (filteredCustomers.length === 0) {
      showToast('No loaded customers available to export.', 'info');
      return;
    }

    const headers = ['Name', 'Email', 'Join Date', 'Country', 'Currency', 'UID'];
    const rows = filteredCustomers.map((customer) => [
      customer.displayName,
      customer.email,
      formatJoinDateIso(customer.createdAt) || formatJoinDate(customer.createdAt),
      customer.country || '',
      customer.currency || '',
      customer.uid,
    ]);

    const csvContent = [headers, ...rows]
      .map((cols) => cols.map(escapeCsvCell).join(','))
      .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `customer-directory-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      `Downloaded CSV for ${filteredCustomers.length} customer${
        filteredCustomers.length === 1 ? '' : 's'
      }.`,
      'success'
    );
  };

  if (accessDenied) {
    return (
      <section
        aria-label="Access Denied"
        className="w-full rounded-2xl border border-rose-200 bg-white p-8 sm:p-10 shadow-2xs"
      >
        <div className="max-w-lg mx-auto text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display font-bold text-xl text-[#0F172A]">
              Access Denied
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {errorMessage ||
                'Your account does not have permission to read the Firestore users directory.'}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-left text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">How to resolve:</p>
            <p>
              1. Sign in to the storefront with your verified admin email (
              <span className="font-mono text-slate-800">
                {authUser?.email || 'not signed in'}
              </span>
              ).
            </p>
            <p>
              2. Ensure your deployed Firestore security rules set{' '}
              <span className="font-mono text-slate-800">
                allow list: if isAdmin();
              </span>{' '}
              on <span className="font-mono text-slate-800">/users/{'{userId}'}</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRetry}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] text-white text-sm font-semibold transition-colors cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Retry Connection</span>
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="w-full space-y-5">
      {/* Top Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#2563EB] flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display font-bold text-lg sm:text-xl text-[#0F172A]">
                Customer Directory
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Live registered buyers from Firestore ({customers.length} loaded, synced in batches of {PAGE_SIZE}).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleRetry}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={filteredCustomers.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span>Download CSV</span>
            </button>
          </div>
        </div>

        {/* Search Input */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 max-w-xl">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search loaded customers by name or email..."
              aria-label="Search customers by name or email"
              className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 bg-[#F8FAFC] focus:bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="text-xs font-medium text-slate-500">
            Showing{' '}
            <span className="font-mono font-bold text-[#0F172A]">
              {filteredCustomers.length}
            </span>{' '}
            of{' '}
            <span className="font-mono font-bold text-[#0F172A]">
              {customers.length}
            </span>{' '}
            loaded users
          </div>
        </div>
      </div>

      {errorMessage && !accessDenied && (
        <div
          role="alert"
          className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex items-start gap-3 text-sm text-amber-900"
        >
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-semibold">Unable to sync Customer Directory</p>
            <p className="text-xs text-amber-800">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Wide Desktop Admin Table */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left border-collapse">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th scope="col" className="py-3.5 px-5">
                  Name
                </th>
                <th scope="col" className="py-3.5 px-5">
                  Email
                </th>
                <th scope="col" className="py-3.5 px-5">
                  Join Date
                </th>
                <th scope="col" className="py-3.5 px-5">
                  Region / Currency
                </th>
                <th scope="col" className="py-3.5 px-5 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && (
                <tr>
                  <td colSpan={5} className="py-16 px-6 text-center text-slate-500">
                    <div className="inline-flex items-center gap-2.5 text-sm font-medium">
                      <Loader2 className="w-5 h-5 animate-spin text-[#2563EB]" />
                      <span>Loading customers from Firestore...</span>
                    </div>
                  </td>
                </tr>
              )}

              {!loading && filteredCustomers.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-16 px-6 text-center">
                    <div className="max-w-sm mx-auto space-y-2">
                      <Users className="w-8 h-8 text-slate-300 mx-auto" />
                      <p className="font-semibold text-slate-700">
                        {searchQuery
                          ? 'No loaded customers match your search'
                          : 'No customers found yet'}
                      </p>
                      <p className="text-xs text-slate-500">
                        {searchQuery
                          ? 'Try a different name or email, or clear the search filter.'
                          : 'New customer signups will appear here in real time.'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}

              {!loading &&
                filteredCustomers.map((customer) => {
                  const safeAvatar = sanitizeSafeImageUrl(customer.photoURL || '');
                  const initials = getInitials(customer.displayName, customer.email);

                  return (
                    <tr
                      key={customer.uid}
                      className="hover:bg-[#F8FAFC]/80 transition-colors"
                    >
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-3 min-w-0">
                          {safeAvatar ? (
                            <img
                              src={safeAvatar}
                              alt={customer.displayName}
                              className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] text-xs font-bold flex items-center justify-center shrink-0">
                              {initials}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0F172A] truncate">
                              {customer.displayName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400 truncate">
                              {customer.uid}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-5">
                        {customer.email ? (
                          <div className="inline-flex items-center gap-1.5 text-slate-700">
                            <span>{customer.email}</span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyEmail(customer.email, customer.uid)
                              }
                              aria-label={`Copy ${customer.email}`}
                              title="Copy email"
                              className="p-1 rounded-md text-slate-400 hover:text-[#2563EB] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                            >
                              {copiedUid === customer.uid ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 whitespace-nowrap text-slate-600">
                        {formatJoinDate(customer.createdAt)}
                      </td>

                      <td className="py-3.5 px-5 whitespace-nowrap text-xs text-slate-600">
                        {customer.country || customer.currency ? (
                          <span>
                            {customer.country || '—'}
                            {customer.currency ? ` (${customer.currency})` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>

                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {customer.email ? (
                          <a
                            href={`mailto:${customer.email}`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-[#2563EB] hover:bg-[#EFF6FF] text-xs font-semibold text-slate-700 hover:text-[#1E3A8A] transition-colors"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>Email</span>
                          </a>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {!loading && customers.length > 0 && (
          <div className="border-t border-slate-200 bg-[#F8FAFC] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Real-time updates active for{' '}
              <span className="font-mono font-semibold text-slate-700">
                {customers.length}
              </span>{' '}
              loaded customer{customers.length === 1 ? '' : 's'}.
            </p>

            {hasMore ? (
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs sm:text-sm font-semibold text-[#1E3A8A] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading Next {PAGE_SIZE}...</span>
                  </>
                ) : (
                  <span>Load More ({PAGE_SIZE})</span>
                )}
              </button>
            ) : (
              <span className="text-xs font-medium text-slate-400">
                All matching customers loaded
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
