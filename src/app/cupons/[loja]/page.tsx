import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import StoreLogo from '@/components/StoreLogo';
import { ChevronRight, Ticket, ArrowLeft } from 'lucide-react';
import { getActiveCoupons, type OfertaSerializada } from '@/lib/offers-server';
import { slugLoja } from '@/lib/coupons';
import { getSiteUrl } from '@/lib/site';

type PageProps = { params: Promise<{ loja: string }> };

export const dynamic = 'force-dynamic';

async function getCuponsDaLoja(slugParam: string): Promise<{
  slug: string;
  loja: string;
  deals: OfertaSerializada[];
}> {
  let slug = '';
  try {
    slug = decodeURIComponent(slugParam || '').toLowerCase();
  } catch {
    slug = String(slugParam || '').toLowerCase();
  }
  const coupons = await getActiveCoupons(1000).catch(() => []);
  const deals = coupons.filter((deal) => slugLoja(deal.loja || 'loja') === slug);
  return { slug, loja: deals[0]?.loja || slug, deals };
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { loja } = await params;
  const { slug, loja: nome, deals } = await getCuponsDaLoja(loja);
  const base = getSiteUrl();
  if (deals.length === 0) {
    return {
      title: 'Cupons não encontrados',
      description: 'Não encontramos cupons ativos para esta loja no momento.',
      alternates: { canonical: `${base}/cupons` },
    };
  }
  const quantidade = deals.length;
  return {
    title: `Cupons ${nome} — Códigos de desconto ativos`,
    description: `Cupons de desconto ${nome} ativos e votados pela comunidade Baratinho. ${quantidade} cupom${quantidade !== 1 ? 's' : ''} disponível${quantidade !== 1 ? 'is' : ''}.`,
    alternates: { canonical: `${base}/cupons/${slug}` },
    openGraph: {
      title: `Cupons ${nome}`,
      description: `Cupons de desconto ${nome} ativos no Baratinho.`,
      url: `${base}/cupons/${slug}`,
      locale: 'pt_BR',
      type: 'website',
    },
  };
}

export default async function CuponsDaLojaPage({ params }: PageProps) {
  const { loja } = await params;
  const { deals, loja: nome } = await getCuponsDaLoja(loja);
  if (deals.length === 0) notFound();

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <nav className="flex items-center gap-2 text-sm font-medium text-slate-400 mb-6 overflow-x-auto whitespace-nowrap pb-2" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-orange-500 transition-colors">Home</Link>
          <ChevronRight size={14} />
          <Link href="/cupons" className="hover:text-orange-500 transition-colors">Cupons</Link>
          <ChevronRight size={14} />
          <span className="text-slate-600 truncate max-w-[200px] md:max-w-md">{nome}</span>
        </nav>

        <header className="mb-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6 border-b border-slate-200 pb-6">
          <div className="flex items-center gap-4">
            <div className="bg-white p-2 rounded-[1.25rem] border border-slate-200 shadow-sm">
              <StoreLogo deal={deals[0]} size="lg" />
            </div>
            <div>
              <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tight">
                Cupons {nome}
              </h1>
              <p className="text-slate-500 font-medium mt-1 flex items-center gap-2">
                <Ticket size={16} className="text-red-500" />
                {deals.length} cupom{deals.length !== 1 && 's'} ativo{deals.length !== 1 && 's'} · votado{deals.length !== 1 && 's'} pela comunidade
              </p>
            </div>
          </div>
          <Link
            href="/cupons"
            className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 bg-white border border-slate-200 px-4 py-2.5 rounded-2xl hover:border-orange-300 hover:text-orange-600 transition-colors w-fit"
          >
            <ArrowLeft size={16} /> Todos os cupons
          </Link>
        </header>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {deals.map((deal) => (
            <DealCard key={deal.id} deal={deal} />
          ))}
        </div>
      </main>
    </div>
  );
}
