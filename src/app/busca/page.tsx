import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import DealCard from '@/components/DealCard';
import Navbar from '@/components/Navbar';
import SearchAlertButton from '@/components/SearchAlertButton';
import { Filter, LayoutGrid, List as ListIcon, Star, Clock, TrendingDown, ToggleLeft, ToggleRight, HeartCrack, Sparkles, ChevronLeft, ChevronRight } from 'lucide-react';
import { getRecentOffers, type OfertaSerializada } from '@/lib/offers-server';
import { getSiteUrl } from '@/lib/site';

const PAGE_SIZE = 24;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}): Promise<Metadata> {
  const resolvedParams = await searchParams;
  const termo = resolvedParams.q ? `Resultados para "${resolvedParams.q}"` : 'Busca de Ofertas';

  return {
    title: `${termo}`,
    description: 'Encontre as melhores pechinchas, cupons e descontos das maiores lojas do Brasil em tempo real no Baratinho.',
    alternates: { canonical: `${getSiteUrl()}/busca` },
  };
}

function normalizeText(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export default async function BuscaPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; view?: string; sort?: string; ocultar_encerradas?: string; page?: string }>;
}) {
  const resolvedParams = await searchParams;
  const termoBusca = (resolvedParams.q || '').toString().slice(0, 100);
  const termosFormatados = normalizeText(termoBusca).split(/\s+/).filter((t) => t.length > 0);

  const viewMode = resolvedParams.view === 'list' ? 'list' : 'grid';
  const defaultSort = termoBusca ? 'relevancia' : 'recentes';
  const allowedSorts = ['relevancia', 'recentes', 'menor_preco', 'destaques'];
  const sortBy = resolvedParams.sort && allowedSorts.includes(resolvedParams.sort) ? resolvedParams.sort : defaultSort;
  const ocultarEncerradas = resolvedParams.ocultar_encerradas !== 'false';

  const buildUrl = (
    updates: { view?: string; sort?: string; ocultar_encerradas?: string; page?: number }
  ) => {
    const params = new URLSearchParams();
    if (termoBusca) params.set('q', termoBusca);
    params.set('view', updates.view !== undefined ? updates.view : viewMode);
    params.set('sort', updates.sort !== undefined ? updates.sort : sortBy);
    params.set('ocultar_encerradas', updates.ocultar_encerradas !== undefined ? updates.ocultar_encerradas : String(ocultarEncerradas));
    const page = updates.page !== undefined ? updates.page : 1;
    if (page > 1) params.set('page', String(page));
    return `/busca?${params.toString()}`;
  };

  let todasOfertas: OfertaSerializada[] = [];
  let erroCarregamento = false;
  try {
    todasOfertas = await getRecentOffers(500);
  } catch (error) {
    console.error('Erro ao buscar ofertas:', error);
    erroCarregamento = true;
  }

  let resultados = ocultarEncerradas ? todasOfertas.filter((oferta) => oferta.ativa !== false) : [...todasOfertas];

  if (termosFormatados.length > 0) {
    resultados = resultados.filter((oferta) => {
      const textoCompleto = normalizeText(`${oferta.titulo || ''} ${oferta.loja || ''} ${oferta.categoria || ''}`);
      return termosFormatados.every((termo) => textoCompleto.includes(termo));
    });
  }

  const calcularRelevancia = (oferta: OfertaSerializada, termos: string[]) => {
    let score = 0;
    const tituloNormalizado = normalizeText(oferta.titulo || '');
    const categoriaNormalizada = normalizeText(oferta.categoria || '');

    termos.forEach((termo) => {
      if (categoriaNormalizada === termo || categoriaNormalizada.includes(termo)) score += 50;

      try {
        const regexPalavraExata = new RegExp(`\\b${escapeRegExp(termo)}\\b`, 'i');
        if (regexPalavraExata.test(tituloNormalizado)) score += 30;
        else if (tituloNormalizado.includes(termo)) score += 10;
      } catch {
        if (tituloNormalizado.includes(termo)) score += 10;
      }
    });

    if (oferta.hot) score += 5;
    score += (oferta.comentarios || 0) * 2 + (oferta.likesCount || 0);

    return score;
  };

  resultados.sort((a, b) => {
    if (sortBy === 'relevancia') {
      const relA = calcularRelevancia(a, termosFormatados);
      const relB = calcularRelevancia(b, termosFormatados);
      if (relA !== relB) return relB - relA;
      return b.dataCriacao - a.dataCriacao;
    }
    if (sortBy === 'menor_preco') return a.preco - b.preco;
    if (sortBy === 'destaques') {
      const notaDiff = (b.nota || 0) - (a.nota || 0);
      if (notaDiff !== 0) return notaDiff;
      return b.dataCriacao - a.dataCriacao;
    }
    return b.dataCriacao - a.dataCriacao;
  });

  const totalResultados = resultados.length;
  const totalPages = Math.max(1, Math.ceil(totalResultados / PAGE_SIZE));
  const currentPage = Math.min(Math.max(1, parseInt(resolvedParams.page || '1', 10) || 1), totalPages);
  const pageItems = resultados.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12 flex flex-col md:flex-row gap-8">
        <aside className="w-full md:w-72 flex-shrink-0">
          <div className="bg-white p-6 rounded-[2.5rem] border border-slate-100 shadow-sm md:sticky md:top-28">
            <div className="flex items-center gap-3 mb-8 border-b border-slate-100 pb-5">
              <Filter size={24} className="text-orange-500" strokeWidth={2.5} />
              <h2 className="font-black text-xl text-slate-800 tracking-tight">Filtros da Busca</h2>
            </div>

            <div className="mb-8">
              <h3 className="font-bold text-slate-400 mb-4 text-xs uppercase tracking-widest">Estilo de Visualização</h3>
              <div className="flex bg-slate-50 p-1.5 rounded-2xl border border-slate-100">
                <Link
                  href={buildUrl({ view: 'grid', page: 1 })}
                  scroll={false}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all ${
                    viewMode === 'grid' ? 'bg-white shadow-sm text-orange-500 border border-slate-100' : 'text-slate-400 hover:text-slate-600 hover:bg-white/50'
                  }`}
                >
                  <LayoutGrid size={18} /> Grade
                </Link>
                <Link
                  href={buildUrl({ view: 'list', page: 1 })}
                  scroll={false}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all ${
                    viewMode === 'list' ? 'bg-white shadow-sm text-orange-500 border border-slate-100' : 'text-slate-400 hover:text-slate-600 hover:bg-white/50'
                  }`}
                >
                  <ListIcon size={18} /> Lista
                </Link>
              </div>
            </div>

            <div>
              <h3 className="font-bold text-slate-400 mb-4 text-xs uppercase tracking-widest">Disponibilidade</h3>
              <Link
                href={buildUrl({ ocultar_encerradas: ocultarEncerradas ? 'false' : 'true', page: 1 })}
                scroll={false}
                className="flex items-center justify-between cursor-pointer group p-4 bg-slate-50 rounded-2xl border border-slate-100 hover:border-orange-200 transition-all shadow-sm"
              >
                <span className="text-sm font-bold text-slate-700 group-hover:text-slate-900 transition-colors">Ocultar Encerradas</span>
                {ocultarEncerradas ? <ToggleRight size={32} className="text-orange-500 transition-colors" /> : <ToggleLeft size={32} className="text-slate-300 transition-colors" />}
              </Link>
            </div>
          </div>
        </aside>

        <div className="flex-1 min-w-0">
          <header className="mb-10">
            <div className="mb-6">
              <h1 className="text-3xl md:text-5xl font-black text-slate-900 tracking-tighter leading-tight">
                {totalResultados > 0 ? 'Resultados para' : 'Buscando por'} <span className="text-orange-500">&quot;{termoBusca || 'Tudo'}&quot;</span>
              </h1>
              <p className="text-slate-500 font-medium mt-3 flex items-center gap-2">
                Exibindo <strong className="text-slate-800">{totalResultados}</strong> oferta{totalResultados !== 1 && 's'} encontradas.
              </p>
            </div>

            {totalResultados > 0 && (
              <div className="flex flex-wrap items-center gap-2 sm:gap-3 bg-white p-2 rounded-2xl border border-slate-100 shadow-sm w-fit">
                {termoBusca && (
                  <Link
                    href={buildUrl({ sort: 'relevancia', page: 1 })}
                    scroll={false}
                    className={`flex items-center gap-2 px-4 sm:px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                      sortBy === 'relevancia' ? 'bg-slate-900 text-white shadow-md' : 'bg-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                    }`}
                  >
                    <Sparkles size={18} className={sortBy === 'relevancia' ? 'fill-current' : ''} /> Relevância
                  </Link>
                )}

                <Link
                  href={buildUrl({ sort: 'recentes', page: 1 })}
                  scroll={false}
                  className={`flex items-center gap-2 px-4 sm:px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                    sortBy === 'recentes' ? 'bg-slate-900 text-white shadow-md' : 'bg-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                  }`}
                >
                  <Clock size={18} /> Recentes
                </Link>

                <Link
                  href={buildUrl({ sort: 'destaques', page: 1 })}
                  scroll={false}
                  className={`flex items-center gap-2 px-4 sm:px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                    sortBy === 'destaques' ? 'bg-slate-900 text-white shadow-md' : 'bg-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                  }`}
                >
                  <Star size={18} className={sortBy === 'destaques' ? 'fill-current' : ''} /> Destaques
                </Link>

                <Link
                  href={buildUrl({ sort: 'menor_preco', page: 1 })}
                  scroll={false}
                  className={`flex items-center gap-2 px-4 sm:px-6 py-3 rounded-xl text-sm font-bold transition-all ${
                    sortBy === 'menor_preco' ? 'bg-slate-900 text-white shadow-md' : 'bg-transparent text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                  }`}
                >
                  <TrendingDown size={18} /> Menor Preço
                </Link>
              </div>
            )}
            {termoBusca.trim().length >= 2 && (
              <div className="mb-8">
                <SearchAlertButton termo={termoBusca} />
              </div>
            )}
          </header>

          {erroCarregamento ? (
            <div className="flex flex-col items-center justify-center py-24 text-center bg-white rounded-[3rem] border border-slate-100 shadow-sm px-6">
              <h2 className="text-2xl font-black text-slate-800 mb-3">Não foi possível carregar as ofertas</h2>
              <p className="text-slate-500 font-medium max-w-md mb-6">Tente novamente em alguns instantes.</p>
              <Link href="/busca" className="bg-orange-500 text-white font-black py-3 px-8 rounded-2xl hover:bg-orange-600 transition-all">
                Tentar novamente
              </Link>
            </div>
          ) : pageItems.length > 0 ? (
            <>
              <div className={viewMode === 'list' ? 'flex flex-col gap-4' : 'grid gap-6 grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'}>
                {pageItems.map((deal) => (
                  <DealCard key={deal.id} deal={deal} viewMode={viewMode} />
                ))}
              </div>

              {totalPages > 1 && (
                <nav className="flex items-center justify-center gap-3 mt-10" aria-label="Paginação">
                  {currentPage > 1 ? (
                    <Link href={buildUrl({ page: currentPage - 1 })} scroll={false} className="flex items-center gap-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-600 hover:border-orange-300">
                      <ChevronLeft size={16} /> Anterior
                    </Link>
                  ) : (
                    <span className="flex items-center gap-1 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-100 text-sm font-bold text-slate-300">
                      <ChevronLeft size={16} /> Anterior
                    </span>
                  )}
                  <span className="text-sm font-bold text-slate-500">
                    Página {currentPage} de {totalPages}
                  </span>
                  {currentPage < totalPages ? (
                    <Link href={buildUrl({ page: currentPage + 1 })} scroll={false} className="flex items-center gap-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-600 hover:border-orange-300">
                      Próxima <ChevronRight size={16} />
                    </Link>
                  ) : (
                    <span className="flex items-center gap-1 px-4 py-2.5 rounded-xl bg-slate-50 border border-slate-100 text-sm font-bold text-slate-300">
                      Próxima <ChevronRight size={16} />
                    </span>
                  )}
                </nav>
              )}
            </>
          ) : (
            <div className="flex flex-col items-center justify-center py-24 text-center bg-white rounded-[3rem] border border-slate-100 shadow-sm px-6">
              <div className="bg-slate-50 p-8 rounded-full mb-8 border border-slate-100">
                <HeartCrack size={56} className="text-slate-300" strokeWidth={1.5} />
              </div>
              <h2 className="text-3xl font-black text-slate-800 mb-3 tracking-tight">Poxa, não achamos nada!</h2>
              <p className="text-slate-500 font-medium max-w-md text-lg leading-relaxed mb-8">
                Não encontramos nenhuma oferta para &quot;{termoBusca}&quot;. Tente ajustar os filtros ou usar palavras mais curtas.
              </p>
              <Link href="/" className="bg-orange-500 text-white font-black py-4 px-10 rounded-2xl hover:bg-orange-600 transition-all shadow-xl shadow-orange-200 active:scale-95">
                Voltar para a Home
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
