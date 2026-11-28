import React, { useEffect, useState } from 'react';
import { Loader2, Lock, X } from 'lucide-react';
import {
  DEFAULT_ADMIN_PASSWORD,
  fetchAdminPassword,
} from '../services/marketplaceService';
import { CampusMarketLogo } from './CampusMarketLogo';

export const ADMIN_PASSWORD =
  import.meta.env.VITE_ADMIN_PASSWORD || DEFAULT_ADMIN_PASSWORD;
export const ADMIN_SESSION_STORAGE_KEY = 'admin_auth';

interface AdminPasswordModalProps {
  onUnlock: () => void;
  onCancel?: () => void;
}

export const AdminPasswordModal: React.FC<AdminPasswordModalProps> = ({
  onUnlock,
  onCancel,
}) => {
  const [password, setPassword] = useState('');
  const [expectedPassword, setExpectedPassword] = useState<string>(ADMIN_PASSWORD);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchAdminPassword()
      .then((resolved) => {
        if (active && resolved) {
          setExpectedPassword(resolved);
        }
      })
      .catch(() => {
        // Safe fallback to DEFAULT_ADMIN_PASSWORD
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!onCancel) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !checking) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel, checking]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checking) return;
    setError(null);
    setChecking(true);

    try {
      let currentAdminPassword = expectedPassword;
      try {
        currentAdminPassword = await fetchAdminPassword();
        setExpectedPassword(currentAdminPassword);
      } catch {
        // Fallback to cached expectedPassword or DEFAULT_ADMIN_PASSWORD
      }

      if (password === (currentAdminPassword || ADMIN_PASSWORD)) {
        try {
          sessionStorage.setItem(ADMIN_SESSION_STORAGE_KEY, 'true');
        } catch {
          // Ignore storage restrictions in sandboxed iframes
        }
        setPassword('');
        onUnlock();
        return;
      }

      setError('Incorrect password');
      setPassword('');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-password-title"
      className="fixed inset-0 z-50 bg-[#0F172A]/60 backdrop-blur-xs flex items-center justify-center p-5"
    >
      <div className="relative max-w-md w-full rounded-2xl border border-slate-200 bg-white p-7 sm:p-8 space-y-6 shadow-xl">
        {onCancel && (
          <button
            type="button"
            disabled={checking}
            onClick={onCancel}
            aria-label="Close admin access prompt"
            className="absolute top-4 right-4 p-2 rounded-xl text-slate-400 hover:text-[#0F172A] hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex flex-col items-center text-center space-y-3">
          <CampusMarketLogo size="md" />
          <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center">
            <Lock className="w-6 h-6" />
          </div>
          <h1
            id="admin-password-title"
            className="font-display font-bold text-xl text-[#0F172A]"
          >
            Admin Access
          </h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="admin-password-input" className="sr-only">
              Admin password
            </label>
            <input
              id="admin-password-input"
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              disabled={checking}
              placeholder="Enter admin password"
              autoFocus
              autoComplete="current-password"
              className="w-full px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#DBEAFE] disabled:bg-slate-50"
            />
          </div>

          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-600">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2.5">
            {onCancel && (
              <button
                type="button"
                disabled={checking}
                onClick={onCancel}
                className="flex-1 py-3 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              disabled={checking}
              className="flex-1 inline-flex items-center justify-center gap-2 py-3 px-5 rounded-xl bg-[#2563EB] hover:bg-[#1E3A8A] disabled:opacity-60 text-white text-sm font-semibold transition-colors cursor-pointer"
            >
              {checking && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{checking ? 'Verifying...' : 'Enter'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

