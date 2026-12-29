"use client";

import { useState } from 'react';
import { getStoreInitial, getStoreLogoUrl, type StoreLike } from '@/lib/stores';

const SIZE_CLASSES = {
  sm: 'w-6 h-6 text-[11px]',
  md: 'w-8 h-8 text-sm',
  lg: 'w-10 h-10 text-base',
} as const;

export default function StoreLogo({
  deal,
  size = 'sm',
  className = '',
}: {
  deal: StoreLike;
  size?: keyof typeof SIZE_CLASSES;
  className?: string;
}) {
  const logoUrl = getStoreLogoUrl(deal);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(logoUrl) && failedUrl !== logoUrl;

  return (
    <span
      className={`rounded-full overflow-hidden flex-shrink-0 border border-slate-100 bg-white flex items-center justify-center ${SIZE_CLASSES[size]} ${className}`}
      aria-hidden={showImage ? undefined : true}
    >
      {showImage ? (
        <img
          src={logoUrl}
          alt={`Logo ${deal.loja || 'Loja Parceira'}`}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(logoUrl)}
          className="w-full h-full object-contain p-0.5"
        />
      ) : (
        <span className="font-black text-orange-500 leading-none select-none">{getStoreInitial(deal.loja)}</span>
      )}
    </span>
  );
}
