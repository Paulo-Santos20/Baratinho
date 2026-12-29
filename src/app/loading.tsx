import React from 'react';
import { Loader2 } from 'lucide-react';

export default function Loading() {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center">
      <div className="flex flex-col items-center gap-3 text-slate-400">
        <Loader2 className="animate-spin text-orange-500" size={40} />
        <span className="text-sm font-bold">Carregando...</span>
      </div>
    </div>
  );
}
