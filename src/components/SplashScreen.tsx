import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import {
  DEFAULT_SPLASH_SCREENS,
  subscribeSplashScreens,
} from '../services/marketplaceService';
import type { SplashScreenItem } from '../types/marketplace';
import { sanitizeSafeImageUrl } from '../utils/formatters';

interface SplashScreenProps {
  onComplete: () => void;
  initialScreens?: SplashScreenItem[];
}

const STEP_DESCRIPTIONS = [
  'Curated products ready for you every day.',
  'Instant product enquiries and direct ordering.',
  'Trusted store pricing with seamless checkout.',
];

export const SplashScreen: React.FC<SplashScreenProps> = ({
  onComplete,
  initialScreens,
}) => {
  const [screens, setScreens] = useState<SplashScreenItem[]>(() =>
    Array.isArray(initialScreens) && initialScreens.length === 3
      ? initialScreens
      : DEFAULT_SPLASH_SCREENS
  );
  const [step, setStep] = useState<number>(0);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (Array.isArray(initialScreens) && initialScreens.length === 3) {
      setScreens(initialScreens);
    }
  }, [initialScreens]);

  useEffect(() => {
    const unsub = subscribeSplashScreens((nextScreens) => {
      if (Array.isArray(nextScreens) && nextScreens.length > 0) {
        setScreens(nextScreens);
        setFailedImages({});
      }
    });
    return () => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  const safeScreens =
    Array.isArray(screens) && screens.length > 0
      ? screens
      : DEFAULT_SPLASH_SCREENS;
  const safeStep = Math.min(Math.max(0, step), safeScreens.length - 1);
  const activeScreen = safeScreens[safeStep] || DEFAULT_SPLASH_SCREENS[0];
  const isLastStep = safeStep >= safeScreens.length - 1;
  const safeImageUrl = sanitizeSafeImageUrl(activeScreen?.imageUrl);
  const hasValidImage =
    Boolean(safeImageUrl) && !failedImages[activeScreen.id];

  const handleNext = () => {
    if (isLastStep) {
      onComplete();
      return;
    }
    setStep((prev) => Math.min(prev + 1, safeScreens.length - 1));
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 48) return;
    if (delta < 0) {
      handleNext();
    } else if (delta > 0 && safeStep > 0) {
      setStep((prev) => Math.max(0, prev - 1));
    }
  };

  return (
    <div
      className="relative min-h-dvh w-full overflow-hidden flex flex-col justify-between bg-[#0F172A] select-none"
      role="region"
      aria-label="Store onboarding splash"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Full-Screen Dynamic Background Image */}
      <div className="absolute inset-0 z-0">
        {hasValidImage ? (
          <img
            key={activeScreen.id}
            src={safeImageUrl}
            alt={activeScreen.text || 'Store showcase'}
            referrerPolicy="no-referrer"
            onError={() =>
              setFailedImages((prev) => ({
                ...prev,
                [activeScreen.id]: true,
              }))
            }
            className="w-full h-full object-cover transition-opacity duration-300"
          />
        ) : (
          <div className="w-full h-full relative bg-gradient-to-br from-[#1E3A8A] via-[#2563EB] to-[#0F172A]">
            <div
              aria-hidden="true"
              className="absolute -top-28 -right-24 w-96 h-96 rounded-full bg-[#60A5FA]/25 blur-3xl"
            />
            <div
              aria-hidden="true"
              className="absolute bottom-16 -left-24 w-80 h-80 rounded-full bg-[#1E3A8A]/50 blur-3xl"
            />
          </div>
        )}

        {/* Measured Gradient Scrim for 4.5:1+ Text Contrast */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#0F172A]/40 via-[#0F172A]/45 to-[#0F172A]/90"
        />
      </div>

      {/* Top Bar: Step Count + Skip */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-6 pt-6 sm:pt-8 flex items-center justify-between">
        <span className="text-xs font-semibold tracking-wider uppercase text-[#DBEAFE] tabular-nums">
          Step {safeStep + 1} of {safeScreens.length}
        </span>

        <button
          type="button"
          onClick={onComplete}
          className="inline-flex items-center gap-1 min-h-[44px] px-3 text-xs sm:text-sm font-semibold text-white/85 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white rounded-xl"
        >
          <span>Skip</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Bottom Content Overlay: Overlaid Headline + Dots + Next Button */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-6 pb-8 sm:pb-12 pt-10 flex flex-col items-center text-center">
        <h1
          className="font-display font-extrabold tracking-tight text-white text-3xl sm:text-5xl leading-tight drop-shadow-md max-w-xl"
          style={{ textWrap: 'balance' }}
        >
          {activeScreen?.text || DEFAULT_SPLASH_SCREENS[safeStep]?.text}
        </h1>

        <p className="mt-3 text-sm sm:text-base text-[#DBEAFE] max-w-md leading-relaxed">
          {STEP_DESCRIPTIONS[safeStep] || STEP_DESCRIPTIONS[0]}
        </p>

        {/* Step Pagination Dots */}
        <div
          className="mt-7 mb-6 flex items-center justify-center gap-2"
          role="tablist"
          aria-label="Splash screen steps"
        >
          {safeScreens.map((item, idx) => {
            const isActive = idx === safeStep;
            return (
              <button
                key={item.id || idx}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-label={`Splash screen ${idx + 1}`}
                onClick={() => setStep(idx)}
                className={`h-2.5 rounded-full transition-all duration-200 cursor-pointer ${
                  isActive
                    ? 'w-7 bg-[#2563EB] ring-2 ring-white/80'
                    : 'w-2.5 bg-white/45 hover:bg-white/75'
                }`}
              />
            );
          })}
        </div>

        {/* Next / Get Started Action Button */}
        <button
          type="button"
          onClick={handleNext}
          className="w-full max-w-sm min-h-[52px] inline-flex items-center justify-center gap-2.5 px-8 py-3.5 rounded-2xl bg-[#2563EB] hover:bg-[#1E3A8A] active:scale-[0.99] text-white font-display font-semibold text-base shadow-xl ring-1 ring-white/25 transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <span>{isLastStep ? 'Get Started' : 'Next'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
