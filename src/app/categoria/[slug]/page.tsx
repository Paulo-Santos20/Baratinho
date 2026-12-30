import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { getAdminDb } from '@/lib/firebase-admin';
import { serializeOffer, getRecentOffers, type OfertaSerializada } from '@/lib/offers-server';
import { normalizeCategory, categoryNameFromSlug } from '@/lib/categories';
import { estaExpirada } from '@/lib/offer-validity';
import { slugify } from '@/lib/slug';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import { LayoutGrid, Frown } from 'lucide-react';
import { getSiteUrl } from '@/lib/site';

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const categoryName = categoryNameFromSlug(slug);
  return {
    title: `${categoryName}`,
    description: `As melhores ofertas e cupons da categoria ${categoryName}, atualizados todos os dias no Baratinho.`,
    alternates: { canonical: `${getSiteUrl()}/categoria/${slugify(slug)}` },
  };
}

async function getDealsByCategory(slug: string): Promise<OfertaSerializada[]> {
  const normalizedSlug = slugify(slug);
  if (!normalizedSlug) return [];

  let deals: OfertaSerializada[] = [];
  try {
    const snapshot = await getAdminDb()
      .collection('ofertas')
      .where('categoriaSlug', '==', normalizedSlug)
      .limit(500)
      .get();
    deals = snapshot.docs.map((doc) => serializeOffer(doc.id, doc.data()));
  } catch (error) {
    console.error('Erro ao buscar ofertas por categoriaSlug:', error);
  }

  // Fallback para ofertas antigas que ainda não têm o campo categoriaSlug
  if (deals.length === 0) {
    const recent = await getRecentOffers(500).catch(() => []);
    deals = recent.filter((deal) => normalizeCategory(deal.categoria).slug === normalizedSlug);
  }

  const nowMs = Date.now();
  return deals
    .filter((deal) => deal.ativa !== false && deal.dataCriacao <= nowMs && !estaExpirada(deal, nowMs))
    .sort((a, b) => b.dataCriacao - a.dataCriacao);
}

export const revalidate = 120;

export default async function CategoryPage({ params }: PageProps) {
  const { slug } = await params;
  const categoryName = categoryNameFromSlug(slug);
  const deals = await getDealsByCategory(slug);

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <header className="mb-10 flex items-center gap-4 border-b border-slate-200 pb-6">
          <div className="bg-orange-500 p-4 rounded-[1.5rem] text-white shadow-lg shadow-orange-200">
            <LayoutGrid size={32} />
          </div>
          <div>
            <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tight">{categoryName}</h1>
            <p className="text-slate-500 font-medium mt-1">
              Encontramos {deals.length} pechincha{deals.length !== 1 && 's'} para você.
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
              <Frown size={48} className="text-slate-300" />
            </div>
            <h2 className="text-2xl font-black text-slate-800 mb-2">Poxa, nenhuma oferta ainda!</h2>
            <p className="text-slate-500 max-w-md mb-8">
              Nosso motor de ofertas ainda não encontrou promoções para a categoria{' '}
              <strong className="text-orange-500">{categoryName}</strong>. Volte mais tarde!
            </p>
            <Link
              href="/"
              className="bg-orange-500 text-white font-black py-3.5 px-8 rounded-2xl hover:bg-orange-600 transition-all shadow-lg shadow-orange-200"
            >
              Ver todas as ofertas
            </Link>
          </div>
        )}
      </main>
    </div>
  );
}
