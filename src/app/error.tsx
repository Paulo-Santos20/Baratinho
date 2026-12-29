"use client";

import React, { useEffect } from 'react';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('Erro inesperado na página:', error);
  }, [error]);

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col items-center justify-center px-4 text-center">
      <AlertCircle size={64} className="text-red-300 mb-6" strokeWidth={1.5} />
      <h1 className="text-3xl font-black text-slate-800 mb-2">Ops, algo saiu do esperado</h1>
      <p className="text-slate-500 mb-8 max-w-md">
        Ocorreu um erro ao carregar esta página. Tente novamente em alguns instantes.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          onClick={reset}
          className="flex items-center gap-2 bg-slate-900 text-white font-bold py-3.5 px-6 rounded-2xl hover:bg-slate-800 transition-colors"
        >
          <RefreshCw size={18} /> Tentar novamente
        </button>
        <Link
          href="/"
          className="bg-orange-500 text-white font-bold py-3.5 px-6 rounded-2xl hover:bg-orange-600 transition-all"
        >
          Voltar para o Início
        </Link>
      </div>
    </div>
  );
}
