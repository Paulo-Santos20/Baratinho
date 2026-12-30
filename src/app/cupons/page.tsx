import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import StoreLogo from '@/components/StoreLogo';
import { Ticket, HeartCrack, Search } from 'lucide-react';
import { getActiveCoupons, type OfertaSerializada } from '@/lib/offers-server';
import { slugLoja } from '@/lib/coupons';
import { getSiteUrl } from '@/lib/site';

export const metadata: Metadata = {
  title: `Cupons de Desconto`,
  description: 'Cupons de desconto ativos das melhores lojas do Brasil, verificados pela equipe Baratinho.',
  alternates: { canonical: `${getSiteUrl()}/cupons` },
};

export const dynamic = 'force-dynamic';

function normalizar(valor: string): string {
  return (valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export default async function CuponsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const resolved = await searchParams;
  const termo = (resolved.q || '').toString().trim().slice(0, 80);

  let deals = await getActiveCoupons(1000).catch(() => []);
  if (termo) {
    const alvo = normalizar(termo);
    deals = deals.filter((deal) => normalizar(`${deal.loja || ''} ${deal.cupom || ''} ${deal.titulo || ''}`).includes(alvo));
  }

  const gruposMap = new Map<string, { slug: string; loja: string; logoDeal: OfertaSerializada; count: number }>();
  for (const deal of deals) {
    const slug = slugLoja(deal.loja || 'loja');
    if (!slug) continue;
    const existente = gruposMap.get(slug);
    if (existente) {
      existente.count += 1;
    } else {
      gruposMap.set(slug, { slug, loja: deal.loja || 'Loja', logoDeal: deal, count: 1 });
    }
  }
  const grupos = Array.from(gruposMap.values()).sort(
    (a, b) => b.count - a.count || a.loja.localeCompare(b.loja, 'pt-BR')
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <header className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6 border-b border-slate-200 pb-6">
          <div className="flex items-center gap-4">
            <div className="bg-red-500 p-4 rounded-[1.5rem] text-white shadow-lg shadow-red-200 flex-shrink-0">
              <Ticket size={32} />
            </div>
            <div>
              <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tight">Cupons de Desconto</h1>
              <p className="text-slate-500 font-medium mt-1">
                {deals.length} cupom{deals.length !== 1 && 's'} ativo{deals.length !== 1 && 's'} encontrado{deals.length !== 1 && 's'}
                {termo ? ` para "${termo}"` : ''}.
              </p>
            </div>
          </div>

          <form action="/cupons" method="get" className="flex gap-2 w-full md:w-96">
            <div className="relative flex-1">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                name="q"
                defaultValue={termo}
                placeholder="Buscar loja, cupom ou produto..."
                aria-label="Buscar cupons"
                className="w-full pl-9 pr-3 py-3 rounded-2xl border border-slate-200 bg-white text-sm font-medium outline-none focus:ring-2 focus:ring-orange-400"
              />
            </div>
            <button
              type="submit"
              className="bg-slate-900 text-white font-bold px-5 py-3 rounded-2xl hover:bg-slate-800 transition-colors text-sm"
            >
              Buscar
            </button>
          </form>
        </header>

        {grupos.length > 0 && (
          <section className="mb-10" aria-label="Lojas com cupom ativo">
            <h2 className="text-xs font-black uppercase tracking-widest text-slate-400 mb-3">Lojas com cupom ativo</h2>
            <div className="flex flex-wrap gap-2">
              {grupos.map((grupo) => (
                <Link
                  key={grupo.slug}
                  href={`/cupons/${grupo.slug}`}
                  className="flex items-center gap-2 bg-white border border-slate-200 rounded-2xl pl-2 pr-3 py-2 shadow-sm hover:border-orange-300 transition-colors"
                >
                  <StoreLogo deal={grupo.logoDeal} size="sm" />
                  <span className="text-sm font-bold text-slate-700">{grupo.loja}</span>
                  <span className="text-[10px] font-black bg-red-50 text-red-600 px-1.5 py-0.5 rounded-full">
                    {grupo.count}
                  </span>
                </Link>
              ))}
            </div>
          </section>
        )}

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
            <h2 className="text-2xl font-black text-slate-800 mb-2">
              {termo ? 'Nenhum cupom encontrado' : 'Nenhum cupom ativo agora'}
            </h2>
            <p className="text-slate-500 max-w-md mb-8">
              {termo
                ? 'Tente buscar por outro nome de loja, código de cupom ou produto.'
                : 'Assim que novos cupons forem publicados eles aparecerão aqui automaticamente.'}
            </p>
            <Link href={termo ? '/cupons' : '/'} className="bg-orange-500 text-white font-black py-3.5 px-8 rounded-2xl hover:bg-orange-600 transition-all shadow-lg shadow-orange-200">
              {termo ? 'Ver todos os cupons' : 'Ver ofertas'}
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
