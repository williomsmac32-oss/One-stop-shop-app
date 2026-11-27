import React from 'react';

interface BannerSkeletonProps {
  className?: string;
}

export const BannerSkeleton: React.FC<BannerSkeletonProps> = ({
  className = '',
}) => (
  <div
    aria-label="Loading banners"
    aria-busy="true"
    className={`w-full h-40 rounded-xl bg-slate-200 animate-pulse mb-4 ${className}`}
  />
);

interface ProductCardSkeletonProps {
  className?: string;
}

export const ProductCardSkeleton: React.FC<ProductCardSkeletonProps> = ({
  className = '',
}) => (
  <div
    className={`rounded-2xl border border-slate-200 bg-white overflow-hidden animate-pulse ${className}`}
  >
    <div className="aspect-[4/3] w-full bg-slate-200" />
    <div className="p-3 sm:p-4 space-y-2.5">
      <div className="h-3 bg-slate-200 rounded w-1/3" />
      <div className="h-4 bg-slate-200 rounded w-5/6" />
      <div className="h-3.5 bg-slate-200 rounded w-2/3" />
      <div className="h-5 bg-slate-200 rounded w-1/2 pt-1" />
    </div>
  </div>
);

interface ProductRowSkeletonProps {
  count?: number;
}

export const ProductRowSkeleton: React.FC<ProductRowSkeletonProps> = ({
  count = 6,
}) => (
  <div
    aria-label="Loading products"
    aria-busy="true"
    className="space-y-4"
  >
    <div className="flex items-end justify-between gap-4 border-b border-slate-200 pb-3 animate-pulse">
      <div className="space-y-2">
        <div className="h-3 w-28 bg-slate-200 rounded" />
        <div className="h-5 w-40 bg-slate-200 rounded" />
      </div>
      <div className="h-4 w-16 bg-slate-200 rounded" />
    </div>

    <div className="flex overflow-x-auto gap-3 sm:gap-4 no-scrollbar pb-1">
      {Array.from({ length: count }).map((_, idx) => (
        <ProductCardSkeleton
          key={idx}
          className="w-[46%] sm:w-[220px] md:w-[240px] shrink-0"
        />
      ))}
    </div>
  </div>
);

interface ProductGridSkeletonProps {
  count?: number;
}

export const ProductGridSkeleton: React.FC<ProductGridSkeletonProps> = ({
  count = 8,
}) => (
  <div
    aria-label="Loading products grid"
    aria-busy="true"
    className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <ProductCardSkeleton key={idx} />
    ))}
  </div>
);
