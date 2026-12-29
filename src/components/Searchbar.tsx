"use client";

import React, { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';

export default function Searchbar() {
  const searchParams = useSearchParams();
  const urlQuery = searchParams?.get('q') || '';
  // A key remonta o input quando a URL muda (ex.: busca feita pela página /busca)
  return <SearchbarInput key={urlQuery} initialQuery={urlQuery} />;
}

function SearchbarInput({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery);
  const router = useRouter();

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const term = query.trim();
    if (term.length > 0) {
      router.push(`/busca?q=${encodeURIComponent(term)}`);
    } else {
      router.push('/busca');
    }
  };

  return (
    <form onSubmit={handleSearch} role="search" className="relative w-full group flex-1">
      <div className="absolute inset-y-0 left-3 sm:left-4 flex items-center pointer-events-none">
        <Search size={18} className="text-slate-400 group-focus-within:text-orange-500 transition-colors" strokeWidth={2.5} />
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Buscar ofertas"
        placeholder="Buscar pechinchas..."
        className="w-full bg-slate-100 text-slate-800 font-bold placeholder:text-slate-400 placeholder:font-medium rounded-full py-2.5 sm:py-3.5 pl-10 sm:pl-12 pr-9 outline-none border-2 border-transparent focus:bg-white focus:border-orange-500 focus:shadow-lg focus:shadow-orange-100 transition-all text-sm sm:text-base"
      />

      {query && (
        <button
          type="button"
          onClick={() => setQuery('')}
          aria-label="Limpar busca"
          className="absolute inset-y-0 right-3 flex items-center text-slate-400 hover:text-slate-600"
        >
          <X size={16} />
        </button>
      )}

      <button type="submit" className="hidden">Buscar</button>
    </form>
  );
}
