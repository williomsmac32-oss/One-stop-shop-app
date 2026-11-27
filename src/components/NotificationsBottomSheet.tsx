import React, { useEffect, useState } from 'react';
import { Bell, ChevronRight, Megaphone, X } from 'lucide-react';
import type { PlatformSettings, Product } from '../types/marketplace';

interface NotificationsBottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  platformSettings: PlatformSettings;
  featuredProducts: Product[];
  onSelectProduct: (product: Product) => void;
}

export const NotificationsBottomSheet: React.FC<NotificationsBottomSheetProps> = ({
  isOpen,
  onClose,
  platformSettings,
  featuredProducts,
  onSelectProduct,
}) => {
  const [rendered, setRendered] = useState(isOpen);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      const frame = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setVisible(true);
        });
      });
      return () => window.cancelAnimationFrame(frame);
    }

    setVisible(false);
    const timer = window.setTimeout(() => {
      setRendered(false);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!rendered) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [rendered, onClose]);

  useEffect(() => {
    if (!rendered) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [rendered]);

  if (!rendered) return null;

  const safeFeatured = Array.isArray(featuredProducts) ? featuredProducts : [];
  const hasAnnouncement = Boolean(
    platformSettings?.promoBannerActive && platformSettings?.promoBannerText?.trim()
  );
  const hasNotifications = hasAnnouncement || safeFeatured.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notifications-sheet-title"
    >
      {/* Semi-transparent dark backdrop overlay */}
      <div
        aria-hidden="true"
        onClick={onClose}
        className={`fixed inset-0 bg-[#0F172A]/50 backdrop-blur-[2px] transition-opacity duration-300 ${
          visible ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Sliding Bottom Sheet (covers lower half of viewport, Blue Theme) */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative z-10 w-full max-w-2xl h-[50dvh] min-h-[280px] max-h-[65dvh] bg-white rounded-t-3xl border-t border-slate-200 shadow-[0_-16px_44px_rgba(15,23,42,0.2)] flex flex-col transition-transform duration-300 ease-out ${
          visible ? 'translate-y-0' : 'translate-y-full'
        }`}
      >
        {/* Top Sheet Handle */}
        <div className="pt-3 pb-1 flex justify-center shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-300" aria-hidden="true" />
        </div>

        {/* Sheet Header */}
        <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="notifications-sheet-title"
                className="font-display font-bold text-base text-[#0F172A] truncate"
              >
                Notifications
              </h3>
              <p className="text-xs text-slate-500 truncate">
                ONE STOP SHOP updates &amp; highlights
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="w-9 h-9 rounded-xl border border-slate-200 bg-white hover:bg-[#EFF6FF] hover:border-[#BFDBFE] text-slate-500 hover:text-[#2563EB] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sheet Content */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-2.5">
          {hasAnnouncement && (
            <div className="p-3.5 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#2563EB] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Megaphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="font-display font-bold text-xs text-[#1E3A8A] uppercase tracking-wider mb-0.5">
                  Store Announcement
                </p>
                <p className="text-sm text-[#0F172A] leading-relaxed">
                  {platformSettings.promoBannerText}
                </p>
              </div>
            </div>
          )}

          {safeFeatured.slice(0, 5).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onClose();
                onSelectProduct(item);
              }}
              className="w-full text-left p-3 rounded-2xl border border-slate-200 bg-white hover:border-[#BFDBFE] hover:bg-[#EFF6FF]/60 transition-colors flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="font-display font-semibold text-sm text-[#0F172A] truncate">
                  Featured: {item?.name || 'Product'}
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {item?.categoryName || 'ONE STOP SHOP'}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#2563EB] shrink-0">
                <span>View</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </span>
            </button>
          ))}

          {!hasNotifications && (
            <div className="h-full min-h-[150px] flex flex-col items-center justify-center text-center py-6 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#DBEAFE] text-[#2563EB] flex items-center justify-center">
                <Bell className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <p className="font-display font-semibold text-sm text-[#0F172A]">
                  No notifications yet
                </p>
                <p className="text-xs text-slate-500 max-w-xs">
                  Store announcements and featured arrivals will appear here.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
