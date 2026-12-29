import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import { Ticket, HeartCrack } from 'lucide-react';
import { getRecentOffers } from '@/lib/offers-server';
import { getSiteUrl } from '@/lib/site';

export const metadata: Metadata = {
  title: `Cupons de Desconto`,
  description: 'Cupons de desconto ativos das melhores lojas do Brasil, verificados pela equipe Baratinho.',
  alternates: { canonical: `${getSiteUrl()}/cupons` },
};

export const dynamic = 'force-dynamic';

export default async function CuponsPage() {
  let deals = await getRecentOffers(500).catch(() => []);
  deals = deals.filter((deal) => deal.ativa !== false && deal.cupom && deal.cupom.trim().length > 0);

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <header className="mb-10 flex items-center gap-4 border-b border-slate-200 pb-6">
          <div className="bg-red-500 p-4 rounded-[1.5rem] text-white shadow-lg shadow-red-200">
            <Ticket size={32} />
          </div>
          <div>
            <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tight">Cupons de Desconto</h1>
            <p className="text-slate-500 font-medium mt-1">
              {deals.length} cupom{deals.length !== 1 && 's'} ativo{deals.length !== 1 && 's'} encontrado{deals.length !== 1 && 's'}.
            </p>
          </div>
        </header>

        {deals.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {deals.map((deal) => (
              <DealCard key={deal.id} deal={deal} />
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center bg-white rounded-[3rem] border border-slate-100 shadow-sm px-6">
            <div className="bg-slate-50 p-6 rounded-full mb-6">
              <HeartCrack size={48} className="text-slate-300" />
            </div>
            <h2 className="text-2xl font-black text-slate-800 mb-2">Nenhum cupom ativo agora</h2>
            <p className="text-slate-500 max-w-md mb-8">
              Assim que novos cupons forem publicados eles aparecerão aqui automaticamente.
            </p>
            <Link href="/" className="bg-orange-500 text-white font-black py-3.5 px-8 rounded-2xl hover:bg-orange-600 transition-all shadow-lg shadow-orange-200">
              Ver ofertas
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
