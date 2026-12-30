"use client";

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { ShoppingBag, Heart, MessageCircle, X, UserCircle, Clock, Tag, ShieldCheck, TrendingDown, Star, Timer } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch, notifyFavoritesChanged } from '@/lib/api-client';
import StoreLogo from '@/components/StoreLogo';
import { avaliarTrust, type DescontoInfo, type NotaOferta } from '@/lib/price-trust';
import { badgeValidade, cupomEstaValido, temCupom } from '@/lib/coupons';
import { badgeExpiracao, expiraEmBreve, formatarExpiracao } from '@/lib/offer-validity';

// ENGRENAGEM DE TEMPO
const formatTimeAgo = (dateInput: any) => {
  if (!dateInput) return '';
  const date =
    typeof dateInput === 'number'
      ? new Date(dateInput)
      : dateInput._seconds
      ? new Date(dateInput._seconds * 1000)
      : dateInput.toMillis
      ? new Date(dateInput.toMillis())
      : new Date(dateInput);
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return 'Agora mesmo';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `Há ${diffInMinutes} min`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `Há ${diffInHours} h`;
  if (diffInHours < 48) return 'Ontem';
  const diffInDays = Math.floor(diffInHours / 24);
  return `Há ${diffInDays} dias`;
};

export default function DealCard({ deal, viewMode = 'grid' }: { deal: any; viewMode?: 'grid' | 'list' }) {
  const { user, signInWithGoogle } = useAuth();
  const isUserLoggedIn = !!user;

  const [imgError, setImgError] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [likesCount, setLikesCount] = useState<number>(
    typeof deal.likesCount === 'number' ? deal.likesCount : deal.likes?.length || 0
  );
  const [isUpdating, setIsUpdating] = useState(false);

  useEffect(() => {
    if (user && deal.likes) {
      setIsFavorite(deal.likes.includes(user.uid));
    } else {
      setIsFavorite(false);
    }
  }, [user, deal.likes]);

  useEffect(() => {
    setLikesCount(typeof deal.likesCount === 'number' ? deal.likesCount : deal.likes?.length || 0);
  }, [deal.likesCount, deal.likes]);

  const precoAntigoFormatado = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(deal.precoAntigo || 0);
  const linkDestino = deal.slug ? `/p/${deal.slug}` : '#';

  const imagemFinal = imgError
    ? 'https://placehold.co/400x400/f8fafc/f97316?text=Indispon%C3%ADvel'
    : deal.imagemUrl || 'https://placehold.co/400x400/f8fafc/f97316?text=Baratinho';

  const tempoAtras = formatTimeAgo(deal.dataCriacao);

  const trust = useMemo(() => {
    if (deal?.descontoInfo && typeof deal?.nota === 'number') {
      return {
        desconto: deal.descontoInfo as DescontoInfo,
        nota: { nota: deal.nota as number, partes: (deal.notaPartes || []) as NotaOferta['partes'] },
      };
    }
    return avaliarTrust(deal);
  }, [deal]);
  const desconto = trust.desconto;

  const temDesconto = (deal.precoAntigo || 0) > deal.preco;
  const porcentagemDesconto = temDesconto
    ? Math.round(((deal.precoAntigo - deal.preco) / deal.precoAntigo) * 100)
    : 0;
  const pctConferido = Math.round(desconto.descontoPct || 0);
  const badgeConferido = desconto.status === 'conferido' && pctConferido > 0;
  const motivoDesconto = desconto.motivos?.join(' ') || '';
  const cupomAtivo = temCupom(deal) && cupomEstaValido(deal);
  const cupomBadge = cupomAtivo ? badgeValidade(deal) : null;
  const expiraBadge = badgeExpiracao(deal);
  const expiraUrgente = expiraEmBreve(deal);
  const expiraTitulo = formatarExpiracao(deal);

  const handleFavoriteClick = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isUserLoggedIn || !user) {
      setShowLoginModal(true);
      return;
    }
    if (isUpdating) return;

    const estadoAnterior = isFavorite;
    const contagemAnterior = likesCount;
    setIsFavorite(!estadoAnterior);
    setLikesCount(Math.max(0, contagemAnterior + (estadoAnterior ? -1 : 1)));
    setIsUpdating(true);

    try {
      const response = estadoAnterior
        ? await authFetch(`/api/favoritos?dealId=${encodeURIComponent(deal.id)}`, { method: 'DELETE' })
        : await authFetch('/api/favoritos', {
            method: 'POST',
            body: JSON.stringify({ dealId: deal.id }),
          });

      if (!response.ok) throw new Error('Falha ao atualizar favorito');
      const data = await response.json().catch(() => ({}));
      if (typeof data.likesCount === 'number') setLikesCount(data.likesCount);
      notifyFavoritesChanged();
    } catch (error) {
      console.error('Erro ao favoritar:', error);
      setIsFavorite(estadoAnterior);
      setLikesCount(contagemAnterior);
    } finally {
      setIsUpdating(false);
    }
  };

  const handleLoginNoModal = async () => {
    const ok = await signInWithGoogle();
    if (ok) setShowLoginModal(false);
  };

  const isList = viewMode === 'list';

  return (
    <>
      <div
        className={`group bg-white rounded-[1.5rem] flex overflow-hidden border border-slate-100 shadow-sm hover:shadow-xl hover:border-orange-100 transition-all duration-300 relative ${
          isList ? 'flex-row' : 'flex-col h-full'
        }`}
      >
        {/* IMAGEM + FAVORITO */}
        <div className={`relative bg-white flex-shrink-0 ${isList ? 'w-36 sm:w-48' : 'aspect-square border-b border-slate-50'}`}>
          <Link
            href={linkDestino}
            className="flex items-center justify-center w-full h-full overflow-hidden"
            aria-label={`Ver detalhes de ${deal.titulo || 'oferta'}`}
          >
            <img
              src={imagemFinal}
              alt={deal.titulo || 'Oferta'}
              loading="lazy"
              decoding="async"
              onError={() => setImgError(true)}
              className="max-h-full max-w-full object-contain p-4 mix-blend-multiply transition-transform duration-500 group-hover:scale-105"
            />
            {badgeConferido ? (
              <div
                title={motivoDesconto || 'Desconto conferido pelo histórico de preços do Baratinho'}
                className="absolute top-3 left-3 bg-emerald-500 text-white font-black px-2 py-1 rounded-lg text-[10px] shadow-sm flex items-center gap-1"
              >
                <ShieldCheck size={12} strokeWidth={3} /> -{pctConferido}% conferido
              </div>
            ) : desconto.status === 'preco_de_sempre' ? (
              <div
                title={motivoDesconto || 'O preço não caiu em relação ao histórico acompanhado'}
                className="absolute top-3 left-3 bg-slate-700/90 text-white font-black px-2 py-1 rounded-lg text-[10px] shadow-sm flex items-center gap-1"
              >
                Preço de sempre
              </div>
            ) : temDesconto ? (
              <div
                title="Desconto informado pela loja — ainda sem histórico suficiente para conferir"
                className="absolute top-3 left-3 bg-red-500 text-white font-black px-2 py-1 rounded-lg text-[10px] shadow-sm flex items-center gap-1"
              >
                <TrendingDown size={12} /> -{porcentagemDesconto}%
              </div>
            ) : null}
          </Link>

          {expiraBadge && (
            <div
              title={expiraTitulo ? `Oferta válida até ${expiraTitulo}` : 'Tempo restante desta oferta'}
              className={`absolute top-3 right-3 max-w-[calc(100%-1.5rem)] text-white font-black px-2 py-1 rounded-lg text-[10px] shadow-sm flex items-center gap-1 ${
                expiraUrgente ? 'bg-red-600' : 'bg-amber-500'
              }`}
            >
              <Timer size={11} strokeWidth={3} className="flex-shrink-0" />
              <span className="truncate">{expiraBadge}</span>
            </div>
          )}

          <div className="absolute bottom-3 right-3 flex items-center gap-1">
            {deal.usuarioPostadorPhoto && (
              <img src={deal.usuarioPostadorPhoto} alt="Postador" className="w-7 h-7 rounded-full border border-slate-200 bg-white" />
            )}
            <button
              type="button"
              onClick={handleFavoriteClick}
              disabled={isUpdating}
              aria-label={isFavorite ? 'Remover dos salvos' : 'Salvar oferta'}
              aria-pressed={isFavorite}
              className="p-1.5 bg-white/80 backdrop-blur-sm rounded-full text-slate-300 hover:text-red-500 transition active:scale-90 border border-slate-100 shadow-sm disabled:opacity-60"
            >
              <Heart size={16} strokeWidth={2.5} className={isFavorite ? 'fill-red-500 text-red-500' : ''} />
            </button>
          </div>
        </div>

        <div className={`flex flex-col flex-grow p-4 min-w-0 ${isList ? 'justify-between' : ''}`}>
          <Link href={linkDestino} className="block flex-grow">
            <div className="flex items-center gap-2.5 mb-2">
              <StoreLogo deal={deal} size="sm" className="shadow-sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1">
                  <span className="text-[10px] font-bold text-slate-700 truncate block leading-none">{deal.loja || 'Loja Parceira'}</span>
                  {deal.lojaVerificada && <ShieldCheck size={12} className="text-emerald-500 flex-shrink-0" strokeWidth={2.5} />}
                </div>
                {tempoAtras && (
                  <span className="text-[9px] font-medium text-slate-400 flex items-center gap-0.5 mt-0.5 leading-none">
                    <Clock size={10} strokeWidth={2.5} /> {tempoAtras}
                  </span>
                )}
              </div>
            </div>

            <h3
              className={`text-xs sm:text-[13px] font-bold text-slate-800 leading-snug group-hover:text-orange-500 transition-colors mb-2 ${
                isList ? 'line-clamp-2' : 'line-clamp-2 min-h-[2.25rem]'
              }`}
            >
              {deal.titulo || 'Produto sem título'}
            </h3>

            {cupomAtivo && (
              <div className="flex flex-wrap items-center gap-1 mb-2">
                <div className="inline-flex items-center gap-1 bg-red-50 text-red-600 px-2 py-1 rounded-md border border-red-100 font-bold uppercase text-[9px] tracking-wider max-w-full truncate">
                  <Tag size={10} strokeWidth={2.5} className="flex-shrink-0" />
                  <span className="truncate">{deal.cupom}</span>
                </div>
                {cupomBadge && (
                  <span className="inline-flex items-center gap-1 text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-100 px-1.5 py-1 rounded-md whitespace-nowrap">
                    <Clock size={9} strokeWidth={3} /> {cupomBadge}
                  </span>
                )}
              </div>
            )}
          </Link>

          <div>
            <div className="pt-3 border-t border-slate-50 flex items-end justify-between gap-1.5 min-w-0">
              <div className="min-w-0 flex-1 truncate">
                {temDesconto && (
                  <span className="text-[10px] font-medium text-slate-400 line-through mb-0.5 block truncate">
                    {precoAntigoFormatado}
                  </span>
                )}

                <div className="flex items-end gap-0.5 text-red-600">
                  <span className="text-xs font-bold mb-0.5 leading-none">R$</span>
                  <span className="text-xl sm:text-2xl font-black tracking-tight leading-none block">
                    {deal.preco?.toFixed(2).split('.')[0]}
                  </span>
                  <span className="text-xs font-bold mb-0.5 leading-none">
                    ,{deal.preco?.toFixed(2).split('.')[1]}
                  </span>
                </div>
                {deal.precoUnidade?.rotulo && (
                  <span className="text-[10px] font-semibold text-slate-400 block truncate mt-0.5">
                    {deal.precoUnidade.rotulo}
                  </span>
                )}
              </div>

              <a
                href={deal.urlAfiliado || linkDestino}
                target="_blank"
                rel="noopener noreferrer nofollow sponsored"
                aria-label={`Ir para a loja e aproveitar ${deal.titulo || 'oferta'}`}
                className="bg-slate-900 text-white p-2.5 sm:p-3 rounded-xl hover:bg-slate-800 transition active:scale-95 flex-shrink-0 shadow-sm shadow-slate-900/10"
              >
                <ShoppingBag size={18} strokeWidth={2.5} />
              </a>
            </div>

            <div className="mt-3 pt-3 border-t border-slate-50 flex items-center justify-between text-slate-400 text-[10px] font-bold">
              <Link href={`${linkDestino}#comentarios`} className="flex items-center gap-1 hover:text-slate-600 transition">
                <MessageCircle size={12} strokeWidth={2.5} /> {deal.comentarios || 0} opiniões
              </Link>
              <div className="flex items-center gap-2">
                <span
                  className="flex items-center gap-1"
                  title={`Nota Baratinho: ${trust.nota.nota}/100`}
                >
                  <Star size={12} strokeWidth={2.5} className="fill-amber-400 text-amber-400" /> {trust.nota.nota}
                </span>
                <div className="flex items-center gap-1" title={`${likesCount} pessoas salvaram`}>
                  {likesCount} <Heart size={12} strokeWidth={2.5} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showLoginModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm animate-in fade-in duration-200"
          role="dialog"
          aria-modal="true"
          aria-label="Entrar para salvar oferta"
          onClick={() => setShowLoginModal(false)}
        >
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl relative animate-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
            <button
              onClick={() => setShowLoginModal(false)}
              aria-label="Fechar"
              className="absolute top-5 right-5 p-2 text-slate-400 hover:text-slate-800 bg-slate-50 rounded-full transition-colors active:scale-95"
            >
              <X size={20} strokeWidth={2.5} />
            </button>
            <div className="text-center mb-6 mt-2">
              <div className="bg-orange-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-5 text-orange-500 border border-orange-100">
                <Heart size={36} className="fill-orange-500" />
              </div>
              <h2 className="text-2xl font-black text-slate-900 mb-2">Quase lá!</h2>
              <p className="text-sm text-slate-500 font-medium leading-relaxed">
                Faça login rapidinho para salvar as melhores pechinchas no seu perfil e não perder mais nenhuma oferta.
              </p>
            </div>

            <button
              onClick={handleLoginNoModal}
              className="w-full bg-slate-900 text-white font-bold py-4 rounded-2xl hover:bg-slate-800 transition-colors mb-3 flex items-center justify-center gap-2.5 text-base active:scale-95 shadow-md shadow-slate-900/10"
            >
              <UserCircle size={22} /> Entrar com Google
            </button>

            <button
              onClick={() => setShowLoginModal(false)}
              className="w-full bg-slate-50 text-slate-600 font-bold py-4 rounded-2xl hover:bg-slate-100 transition-colors active:scale-95 text-sm"
            >
              Agora não, obrigado
            </button>
          </div>
        </div>
      )}
    </>
  );
}
