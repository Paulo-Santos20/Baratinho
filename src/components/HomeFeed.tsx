"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { getFirebaseDb } from '@/lib/firebase';
import { collection, query, orderBy, onSnapshot, limit } from 'firebase/firestore';
import { Flame, Clock, TrendingDown, Heart, Grid, User, Ticket, Star, HeartCrack, ChevronLeft, ChevronRight } from 'lucide-react';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch, FAVORITES_CHANGED_EVENT } from '@/lib/api-client';
import { getWhatsappUrl } from '@/lib/site';
import { COMMON_CATEGORIES, normalizeCategory } from '@/lib/categories';
import { avaliarTrust } from '@/lib/price-trust';
import { estaExpirada } from '@/lib/offer-validity';
import type { OfertaSerializada } from '@/lib/offers-server';

const HOME_CATEGORIES = COMMON_CATEGORIES.filter((cat) => cat !== 'Ofertas' && cat !== 'Geral');
const FEED_LIMIT = 240;
// Escuta um pouco além do limite exibido para incluir ofertas agendadas (drip) que
// ainda serão publicadas nas próximas horas; o filtro por data é feito no cliente.
const CLIENT_FEED_LIMIT = 600;
const PAGE_SIZE = 20;
const PUBLISH_TICK_MS = 30_000;

function getPageNumbers(current: number, total: number): (number | 'ellipsis')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | 'ellipsis')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push('ellipsis');
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

const STORIES = [
  { label: 'Destaques', icon: '⭐', color: 'bg-amber-400', href: '/busca?sort=destaques' },
  { label: 'Cupons', icon: '🎟️', color: 'bg-red-500', href: '/cupons' },
  { label: 'Recentes', icon: '🕒', color: 'bg-emerald-500', href: '/busca?sort=recentes' },
  { label: 'FAQ', icon: '❓', color: 'bg-blue-500', href: '/faq' },
  { label: 'WhatsApp', icon: '📱', color: 'bg-purple-500', href: getWhatsappUrl() },
];

export default function HomeFeed({ initialDeals }: { initialDeals: OfertaSerializada[] }) {
  const { user, signInWithGoogle } = useAuth();

  const [allDeals, setAllDeals] = useState<any[]>(initialDeals);
  const [displayDeals, setDisplayDeals] = useState<any[]>([]);
  const [savedDeals, setSavedDeals] = useState<any[]>([]);
  const [loading, setLoading] = useState(initialDeals.length === 0);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [activeFilter, setActiveFilter] = useState('recentes');
  const [feedError, setFeedError] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  // Relógio para liberar ofertas agendadas assim que a data de publicação chega.
  const [nowTick, setNowTick] = useState(() => Date.now());
  const feedTopRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), PUBLISH_TICK_MS);
    return () => window.clearInterval(timer);
  }, []);

  const changeFilter = (filter: string) => {
    setActiveFilter(filter);
    setCurrentPage(1);
  };

  // Atualiza em tempo real quando o banco muda (usa os dados do SSR como base)
  useEffect(() => {
    let unsubscribe = () => {};
    try {
      const q = query(
        collection(getFirebaseDb(), 'ofertas'),
        orderBy('dataCriacao', 'desc'),
        limit(CLIENT_FEED_LIMIT)
      );

      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
        const dealsArray = snapshot.docs.map((doc) => {
          const data = doc.data();
          let dataCriacaoFormatada = Date.now();
          if (data.dataCriacao) {
            if (typeof data.dataCriacao.toMillis === 'function') {
              dataCriacaoFormatada = data.dataCriacao.toMillis();
            } else if (data.dataCriacao._seconds) {
              dataCriacaoFormatada = data.dataCriacao._seconds * 1000;
            } else {
              dataCriacaoFormatada = new Date(data.dataCriacao).getTime();
            }
          }
          const expiraEm = data.expiraEm
            ? typeof data.expiraEm.toMillis === 'function'
              ? data.expiraEm.toMillis()
              : data.expiraEm._seconds
                ? data.expiraEm._seconds * 1000
                : Number(new Date(data.expiraEm).getTime()) || 0
            : 0;
          const mapped = {
            id: doc.id,
            ...data,
            dataCriacao: dataCriacaoFormatada,
            expiraEm,
            likesCount: typeof data.likesCount === 'number' ? data.likesCount : data.likes?.length || 0,
            precoHistorico: Array.isArray(data.precoHistorico)
              ? data.precoHistorico.map((h: any) => ({
                  preco: h.preco,
                  data: h.data?.toMillis ? h.data.toMillis() : new Date(h.data).getTime(),
                }))
              : [],
          };
          // Recalcula nota e veredito a partir dos fatos, sem depender do cache do Firestore.
          const trust = avaliarTrust(mapped as any, Date.now());
          return {
            ...mapped,
            nota: trust.nota.nota,
            notaPartes: trust.nota.partes,
            descontoInfo: trust.desconto,
            precoComum: trust.desconto.comum,
          };
        });
        setAllDeals(dealsArray);
        setLoading(false);
        setFeedError('');
      },
        (error) => {
          console.error('Erro no feed em tempo real:', error);
          setLoading(false);
          if (initialDeals.length === 0) {
            setFeedError('Não foi possível carregar as ofertas agora. Tente recarregar a página.');
          }
        }
      );
    } catch (error) {
      console.error('Feed em tempo real indisponível:', error);
      setLoading(false);
      if (initialDeals.length === 0) {
        setFeedError('Não foi possível carregar as ofertas agora. Tente recarregar a página.');
      }
    }

    return () => unsubscribe();
  }, [initialDeals.length]);

  // Busca os salvos completos do usuário via API (não se limita aos 60 últimos)
  const loadSavedDeals = useCallback(async () => {
    if (!user) {
      setSavedDeals([]);
      return;
    }
    setLoadingSaved(true);
    try {
      const response = await authFetch('/api/favoritos');
      if (!response.ok) throw new Error('Falha ao carregar salvos');
      const data = await response.json();
      setSavedDeals(data.ofertas || []);
    } catch (error) {
      console.error('Erro ao carregar salvos:', error);
      setSavedDeals([]);
    } finally {
      setLoadingSaved(false);
    }
  }, [user]);

  useEffect(() => {
    if (activeFilter === 'salvos') loadSavedDeals();
  }, [activeFilter, loadSavedDeals]);

  useEffect(() => {
    const handler = () => {
      if (activeFilter === 'salvos') loadSavedDeals();
    };
    window.addEventListener(FAVORITES_CHANGED_EVENT, handler);
    return () => window.removeEventListener(FAVORITES_CHANGED_EVENT, handler);
  }, [activeFilter, loadSavedDeals]);

  // Motor de curadoria
  useEffect(() => {
    if (activeFilter === 'salvos') {
      const agora = Date.now();
      setDisplayDeals(user ? savedDeals.filter((deal: any) => deal.ativa !== false && !estaExpirada(deal, agora)) : []);
      return;
    }

    if (allDeals.length === 0) {
      setDisplayDeals([]);
      return;
    }

    // Ofertas com dataCriacao futura estão agendadas (drip) e só entram quando chegar a hora.
    // Ofertas com expiraEm já passado saem sozinhas assim que o relógio (tick de 30s) avança.
    const result = allDeals.filter(
      (deal: any) =>
        deal.ativa !== false &&
        (Number(deal.dataCriacao) || 0) <= nowTick &&
        !estaExpirada(deal, nowTick)
    );
    if (activeFilter === 'destaques') {
      result.sort((a, b) => {
        const notaA = typeof a.nota === 'number' ? a.nota : 0;
        const notaB = typeof b.nota === 'number' ? b.nota : 0;
        if (notaB !== notaA) return notaB - notaA;
        return (b.dataCriacao || 0) - (a.dataCriacao || 0);
      });
    } else if (activeFilter === 'recentes') {
      result.sort((a, b) => b.dataCriacao - a.dataCriacao);
    } else if (activeFilter === 'menor') {
      result.sort((a, b) => (a.preco || 0) - (b.preco || 0));
    }

    setDisplayDeals(result.slice(0, FEED_LIMIT));
  }, [allDeals, activeFilter, user, savedDeals, nowTick]);

  const totalPages = Math.max(1, Math.ceil(displayDeals.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageDeals = useMemo(
    () => displayDeals.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [displayDeals, safePage]
  );

  const goToPage = (page: number) => {
    setCurrentPage(Math.min(Math.max(1, page), totalPages));
    requestAnimationFrame(() => {
      feedTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const hoteis = [...allDeals]
    .filter(
      (d) =>
        d.ativa !== false &&
        (Number(d.dataCriacao) || 0) <= nowTick &&
        !estaExpirada(d, nowTick)
    )
    .sort((a, b) => {
      const notaA = typeof a.nota === 'number' ? a.nota : 0;
      const notaB = typeof b.nota === 'number' ? b.nota : 0;
      if (notaB !== notaA) return notaB - notaA;
      return (b.dataCriacao || 0) - (a.dataCriacao || 0);
    })
    .slice(0, 4);

  const whatsappUrl = getWhatsappUrl();

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 pb-24 md:pb-12">
        {/* STORIES */}
        <div className="flex gap-4 overflow-x-auto pb-6 no-scrollbar mb-4">
          {STORIES.map((story) => (
            <Link key={story.label} href={story.href} className="flex flex-col items-center gap-2 min-w-[70px]">
              <div className="w-16 h-16 rounded-full p-1 border-2 border-orange-500 flex items-center justify-center bg-white shadow-sm cursor-pointer hover:scale-105 transition">
                <div className={`${story.color} w-full h-full rounded-full flex items-center justify-center text-2xl`}>
                  {story.icon}
                </div>
              </div>
              <span className="text-[10px] font-bold text-slate-600 uppercase tracking-tight">{story.label}</span>
            </Link>
          ))}
        </div>

        {/* CATEGORIAS */}
        <div className="flex gap-2 overflow-x-auto pb-4 no-scrollbar mb-2" aria-label="Categorias de ofertas">
          {HOME_CATEGORIES.map((cat) => (
            <Link
              key={cat}
              href={`/categoria/${normalizeCategory(cat).slug}`}
              className="whitespace-nowrap text-xs font-bold text-slate-600 bg-white border border-slate-100 rounded-full px-4 py-2 shadow-sm hover:border-orange-200 hover:text-orange-600 transition-colors"
            >
              {cat}
            </Link>
          ))}
        </div>

        {/* ABAS */}
        <div className="flex gap-3 overflow-x-auto pb-4 no-scrollbar mb-6 items-center border-b border-slate-200">
          <FilterBtn
            icon={<Clock size={16} />}
            label="Recentes"
            active={activeFilter === 'recentes'}
            onClick={() => changeFilter('recentes')}
          />
          <FilterBtn
            icon={<Star size={16} className={activeFilter === 'destaques' ? 'fill-current' : ''} />}
            label="Destaques"
            active={activeFilter === 'destaques'}
            onClick={() => changeFilter('destaques')}
          />
          <FilterBtn
            icon={<TrendingDown size={16} />}
            label="Menor Preço"
            active={activeFilter === 'menor'}
            onClick={() => changeFilter('menor')}
          />
          <FilterBtn
            icon={<Heart size={16} className={activeFilter === 'salvos' ? 'fill-current' : ''} />}
            label="Salvos"
            active={activeFilter === 'salvos'}
            onClick={() => changeFilter('salvos')}
          />
        </div>

        <div className="flex flex-col lg:flex-row gap-8">
          <div className="flex-grow" ref={feedTopRef}>
            {loading || (activeFilter === 'salvos' && loadingSaved) ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <div key={n} className="h-96 bg-slate-200/60 animate-pulse rounded-[2rem]" />
                ))}
              </div>
            ) : feedError && activeFilter !== 'salvos' ? (
              <div className="bg-white rounded-[2.5rem] p-12 text-center flex flex-col items-center justify-center border border-slate-100 shadow-sm min-h-[400px]">
                <HeartCrack size={64} className="text-slate-200 mb-6" strokeWidth={1.5} />
                <h2 className="text-2xl font-black text-slate-800 mb-3">Ops, algo deu errado</h2>
                <p className="text-slate-500 font-medium max-w-sm">{feedError}</p>
              </div>
            ) : displayDeals.length === 0 ? (
              <div className="bg-white rounded-[2.5rem] p-12 text-center flex flex-col items-center justify-center border border-slate-100 shadow-sm min-h-[400px]">
                {activeFilter === 'salvos' && !user ? (
                  <>
                    <User size={64} className="text-slate-200 mb-6" strokeWidth={1.5} />
                    <h2 className="text-2xl font-black text-slate-800 mb-3">Conecte-se para salvar</h2>
                    <p className="text-slate-500 font-medium max-w-sm mb-6">
                      Faça login para criar a sua pasta privada com as melhores ofertas do dia.
                    </p>
                    <button
                      onClick={() => signInWithGoogle()}
                      className="bg-slate-900 text-white font-bold py-3.5 px-8 rounded-2xl hover:bg-slate-800 transition-colors"
                    >
                      Entrar com Google
                    </button>
                  </>
                ) : (
                  <>
                    <HeartCrack size={64} className="text-slate-200 mb-6" strokeWidth={1.5} />
                    <h2 className="text-2xl font-black text-slate-800 mb-3">Nenhuma oferta por aqui</h2>
                    <p className="text-slate-500 font-medium max-w-sm">
                      Tente mudar de aba ou volte mais tarde para ver novidades fresquinhas.
                    </p>
                  </>
                )}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  {pageDeals.map((deal: any) => (
                    <DealCard key={deal.id} deal={deal} />
                  ))}
                </div>

                {totalPages > 1 && (
                  <nav
                    className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 mt-10"
                    aria-label="Paginação das ofertas"
                  >
                    <button
                      type="button"
                      onClick={() => goToPage(safePage - 1)}
                      disabled={safePage <= 1}
                      aria-label="Página anterior"
                      className="flex items-center gap-1 px-3 sm:px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-600 hover:border-orange-300 hover:text-orange-600 transition-colors disabled:bg-slate-50 disabled:border-slate-100 disabled:text-slate-300 disabled:cursor-not-allowed disabled:hover:border-slate-100 disabled:hover:text-slate-300"
                    >
                      <ChevronLeft size={16} />
                      <span className="hidden sm:inline">Anterior</span>
                    </button>

                    {getPageNumbers(safePage, totalPages).map((page, index) =>
                      page === 'ellipsis' ? (
                        <span key={`ellipsis-${index}`} className="px-1 text-sm font-bold text-slate-400">
                          …
                        </span>
                      ) : (
                        <button
                          key={page}
                          type="button"
                          onClick={() => goToPage(page)}
                          aria-label={`Ir para a página ${page}`}
                          aria-current={page === safePage ? 'page' : undefined}
                          className={`min-w-[40px] h-[40px] px-2 rounded-xl text-sm font-black transition-colors ${
                            page === safePage
                              ? 'bg-orange-500 text-white shadow-md shadow-orange-500/25'
                              : 'bg-white border border-slate-200 text-slate-600 hover:border-orange-300 hover:text-orange-600'
                          }`}
                        >
                          {page}
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={() => goToPage(safePage + 1)}
                      disabled={safePage >= totalPages}
                      aria-label="Próxima página"
                      className="flex items-center gap-1 px-3 sm:px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-sm font-bold text-slate-600 hover:border-orange-300 hover:text-orange-600 transition-colors disabled:bg-slate-50 disabled:border-slate-100 disabled:text-slate-300 disabled:cursor-not-allowed disabled:hover:border-slate-100 disabled:hover:text-slate-300"
                    >
                      <span className="hidden sm:inline">Próxima</span>
                      <ChevronRight size={16} />
                    </button>
                  </nav>
                )}

                {totalPages > 1 && (
                  <p className="text-center text-xs font-bold text-slate-400 mt-3">
                    Página {safePage} de {totalPages} · {displayDeals.length} ofertas
                  </p>
                )}
              </>
            )}
          </div>

          {/* SIDEBAR DESKTOP */}
          <aside className="hidden lg:block w-80 flex-shrink-0 space-y-6">
            <div className="bg-white rounded-[2rem] p-6 shadow-sm border border-slate-100">
              <h3 className="font-bold text-slate-800 mb-5 flex items-center gap-2">
                <Flame size={18} className="text-orange-500" /> Mais Quentes
              </h3>
              <div className="space-y-4">
                {hoteis.length === 0 && <p className="text-xs text-slate-400 font-medium">Nenhuma oferta ainda.</p>}
                {hoteis.map((deal: any) => (
                  <Link
                    key={deal.id}
                    href={deal.slug ? `/p/${deal.slug}` : '#'}
                    className="flex gap-4 group cursor-pointer border-b border-slate-50 pb-4 last:border-0 last:pb-0"
                  >
                    <div className="w-16 h-16 rounded-2xl overflow-hidden bg-slate-50 flex-shrink-0 border border-slate-100 p-1.5">
                      <img
                        src={deal.imagemUrl || 'https://placehold.co/100x100?text=Oferta'}
                        alt={deal.titulo || 'Oferta'}
                        loading="lazy"
                        className="w-full h-full object-contain mix-blend-multiply group-hover:scale-110 transition-transform"
                      />
                    </div>
                    <div className="flex flex-col justify-center min-w-0">
                      <h4 className="text-xs font-bold line-clamp-2 text-slate-600 group-hover:text-orange-600 transition leading-tight">
                        {deal.titulo}
                      </h4>
                      <p className="text-red-600 font-black text-sm mt-1.5 leading-none">
                        R$ {deal.preco?.toFixed(2).replace('.', ',')}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>

            <div className="bg-gradient-to-br from-orange-500 to-red-500 rounded-[2rem] p-8 text-white shadow-xl shadow-orange-500/20 relative overflow-hidden">
              <div className="absolute -right-8 -top-8 text-white/10 rotate-12">
                <Flame size={140} />
              </div>
              <h3 className="font-black text-2xl mb-2 relative z-10 leading-tight">
                Receba no
                <br />
                WhatsApp
              </h3>
              <p className="text-sm text-orange-50 mb-6 relative z-10 font-medium">
                As melhores pechinchas apitam no seu celular primeiro.
              </p>
              <a
                href={whatsappUrl}
                target={whatsappUrl !== '#' ? '_blank' : undefined}
                rel="noopener noreferrer"
                className="block text-center w-full bg-white text-orange-600 font-black py-4 rounded-2xl hover:scale-[1.02] transition-transform shadow-lg relative z-10"
              >
                ENTRAR NO GRUPO
              </a>
            </div>
          </aside>
        </div>
      </main>

      {/* MENU INFERIOR MOBILE */}
      <div className="md:hidden fixed bottom-0 w-full bg-white border-t border-slate-100 px-4 py-3 flex justify-between items-center z-50 shadow-[0_-10px_40px_rgba(0,0,0,0.05)]">
        <Link href="/" className="flex flex-col items-center gap-1.5 text-slate-400 hover:text-orange-500 transition-colors">
          <Grid size={24} />
          <span className="text-[10px] font-black uppercase tracking-wider">Início</span>
        </Link>
        <Link href="/cupons" className="flex flex-col items-center gap-1.5 text-slate-400 hover:text-orange-500 transition-colors">
          <Ticket size={24} />
          <span className="text-[10px] font-black uppercase tracking-wider">Cupons</span>
        </Link>
        <Link
          href="/busca?sort=recentes"
          aria-label="Ver recentes"
          className="bg-orange-500 p-4 rounded-full -mt-10 border-4 border-[#F8FAFC] shadow-xl text-white transform hover:scale-105 transition"
        >
          <Clock size={28} />
        </Link>
        <button
          onClick={() => changeFilter('salvos')}
          className="flex flex-col items-center gap-1.5 text-slate-400 hover:text-orange-500 transition-colors"
        >
          <Heart size={24} />
          <span className="text-[10px] font-black uppercase tracking-wider">Salvos</span>
        </button>
        <Link href="/perfil" className="flex flex-col items-center gap-1.5 text-slate-400 hover:text-orange-500 transition-colors">
          <User size={24} />
          <span className="text-[10px] font-black uppercase tracking-wider">Perfil</span>
        </Link>
      </div>
    </div>
  );
}

function FilterBtn({ icon, label, active = false, onClick }: any) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-sm whitespace-nowrap transition-all duration-300 ${
        active ? 'bg-slate-900 text-white shadow-md' : 'bg-transparent text-slate-500 hover:bg-slate-100 hover:text-slate-800'
      }`}
    >
      {icon} {label}
    </button>
  );
}
