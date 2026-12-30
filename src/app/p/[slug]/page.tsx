import React from 'react';
import { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import Navbar from '@/components/Navbar';
import CommentBox from '@/components/CommentBox';
import DealCard from '@/components/DealCard';
import CouponCopy from '@/components/CouponCopy';
import ShareButtons from '@/components/ShareButtons';
import PriceChartLazy from '@/components/PriceChartLazy';
import StoreLogo from '@/components/StoreLogo';
import OfferScore from '@/components/OfferScore';
import PriceAlertButton from '@/components/PriceAlertButton';
import { ChevronRight, ShoppingBag, TrendingDown, MessageCircle, Star, Info, Tag, Truck, ShieldCheck, FileText, Clock, RefreshCw, Timer, ArrowLeftRight } from 'lucide-react';
import { getOfferBySlug, getOfertasMesmoProduto, getRelatedOffers } from '@/lib/offers-server';
import { normalizarTexto, type PrecoUnidade } from '@/lib/product-match';
import { avaliarTrust } from '@/lib/price-trust';
import { cupomEstaValido, cupomValidadeMs, statusCupom } from '@/lib/coupons';
import { badgeExpiracao, expiraEmBreve, formatarExpiracao } from '@/lib/offer-validity';
import { sanitizeHtml, stripHtml } from '@/lib/sanitize';
import { formatBRL, getSiteUrl, SITE_NAME } from '@/lib/site';
import { normalizeCategory } from '@/lib/categories';

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;

  let deal = null;
  try {
    deal = await getOfferBySlug(slug);
  } catch (error) {
    console.error('Erro ao gerar metadata:', error);
  }

  if (!deal) {
    return {
      title: `Oferta não encontrada`,
      description: 'A pechincha que você procurava expirou ou não existe mais.',
    };
  }

  const precoFormatado = formatBRL(deal.preco);
  const tituloOG = `🚨 ${precoFormatado} - ${deal.titulo}`;
  const descricaoLimpa = deal.descricao
    ? `${stripHtml(deal.descricao).slice(0, 157)}...`
    : `Confira essa super oferta no ${SITE_NAME} por apenas ${precoFormatado}! Corra antes que acabe.`;
  const siteUrl = getSiteUrl();
  const image = deal.imagemUrl || `${siteUrl}/og-image.png`;
  const url = `${siteUrl}/p/${deal.slug || slug}`;

  return {
    title: `${deal.titulo} por ${precoFormatado}`,
    description: descricaoLimpa,
    alternates: { canonical: url },
    openGraph: {
      title: tituloOG,
      description: descricaoLimpa,
      url,
      siteName: SITE_NAME,
      images: [{ url: image, width: 800, height: 800, alt: deal.titulo }],
      locale: 'pt_BR',
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title: tituloOG,
      description: descricaoLimpa,
      images: [image],
    },
  };
}

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diffInSeconds = Math.floor((Date.now() - timestamp) / 1000);
  if (diffInSeconds < 60) return 'Agora mesmo';
  const diffInMinutes = Math.floor(diffInSeconds / 60);
  if (diffInMinutes < 60) return `Há ${diffInMinutes} min`;
  const diffInHours = Math.floor(diffInMinutes / 60);
  if (diffInHours < 24) return `Há ${diffInHours} h`;
  if (diffInHours < 48) return 'Ontem';
  const diffInDays = Math.floor(diffInHours / 24);
  return `Há ${diffInDays} dias`;
}

export const revalidate = 1800;

export default async function ProductPage({ params }: PageProps) {
  const { slug } = await params;

  let deal = null;
  try {
    deal = await getOfferBySlug(slug);
  } catch (error) {
    console.error('Erro ao buscar oferta:', error);
  }

  if (!deal || deal.ativa === false || deal.expirada) {
    notFound();
  }

  const produtosRelacionados = await getRelatedOffers(deal.categoria || 'Ofertas', deal.id, 4).catch(() => []);
  const ofertasMesmoProduto = deal.chaveProduto
    ? await getOfertasMesmoProduto(deal.chaveProduto, deal, 12).catch(() => [])
    : [];

  type ItemComparacao = {
    id: string;
    loja: string;
    lojaLogoUrl?: string;
    lojaVerificada?: boolean;
    preco: number;
    urlAfiliado?: string;
    atual: boolean;
    precoUnidade?: PrecoUnidade | null;
  };
  const lojaAtual = normalizarTexto(deal.loja || '');
  const lojasVistas = new Set<string>();
  const alternativas: ItemComparacao[] = [];
  for (const oferta of ofertasMesmoProduto) {
    const loja = normalizarTexto(oferta.loja || '');
    if (!loja || loja === lojaAtual || lojasVistas.has(loja)) continue;
    lojasVistas.add(loja);
    alternativas.push({
      id: oferta.id,
      loja: oferta.loja || 'Loja Parceira',
      lojaLogoUrl: oferta.lojaLogoUrl,
      lojaVerificada: oferta.lojaVerificada,
      preco: oferta.preco,
      urlAfiliado: oferta.urlAfiliado,
      atual: false,
      precoUnidade: oferta.precoUnidade || null,
    });
    if (alternativas.length >= 6) break;
  }
  const comparacao: ItemComparacao[] = [
    {
      id: deal.id,
      loja: deal.loja || 'Loja Parceira',
      lojaLogoUrl: deal.lojaLogoUrl,
      lojaVerificada: deal.lojaVerificada,
      preco: deal.preco,
      urlAfiliado: deal.urlAfiliado,
      atual: true,
      precoUnidade: deal.precoUnidade || null,
    },
    ...alternativas,
  ].sort((a, b) => a.preco - b.preco);
  const menorPreco = comparacao[0];
  const maisBarata = alternativas.length > 0 && menorPreco && menorPreco.preco < deal.preco ? menorPreco : null;

  const preco = deal.preco || 0;
  const precoAntigo = deal.precoAntigo || 0;
  const temDesconto = precoAntigo > preco;
  const valorEconomia = temDesconto ? precoAntigo - preco : 0;
  const porcentagemDesconto = temDesconto ? Math.round((valorEconomia / precoAntigo) * 100) : 0;

  const trust = avaliarTrust(deal);
  const desconto = trust.desconto;
  const pctConferido = Math.round(desconto.descontoPct || 0);
  const badgeConferido = desconto.status === 'conferido' && pctConferido > 0;
  const motivoDesconto = desconto.motivos.join(' ');

  const cupomStatusEfetivo = statusCupom(deal);
  const cupomValido = cupomEstaValido(deal);
  const cupomValidade = cupomValidadeMs(deal) || null;

  const expiraBadge = badgeExpiracao(deal);
  const expiraUrgente = expiraEmBreve(deal);
  const expiraTexto = formatarExpiracao(deal);

  const precoFormatadoCompleto = formatBRL(preco);
  const tempoAtras = formatRelativeTime(deal.dataCriacao);
  const descricaoSanitizada = sanitizeHtml(deal.descricao || '');
  const siteUrl = getSiteUrl();
  const categoriaSlug = deal.categoriaSlug || normalizeCategory(deal.categoria).slug;

  // Histórico real de preços (sem dados fictícios)
  const historico = [...(deal.precoHistorico || [])]
    .filter((h) => h.preco > 0 && h.data > 0)
    .sort((a, b) => a.data - b.data);
  if (deal.dataCriacao > 0 && (historico.length === 0 || historico[historico.length - 1].preco !== preco)) {
    historico.push({ preco, data: deal.dataCriacao });
  }
  const precoMinimo = historico.reduce((min, h) => Math.min(min, h.preco), preco);
  const dataGrafico = historico.slice(-15).map((h, index, arr) => ({
    mes:
      index === arr.length - 1
        ? 'Hoje'
        : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(new Date(h.data)),
    valor: h.preco,
    isAtual: index === arr.length - 1,
  }));

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: deal.titulo,
    image: [deal.imagemUrl || 'https://placehold.co/800x800?text=Baratinho'],
    description: descricaoSanitizada ? stripHtml(descricaoSanitizada).slice(0, 500) : deal.titulo,
    offers: {
      '@type': 'Offer',
      url: deal.urlAfiliado || `${siteUrl}/p/${deal.slug || slug}`,
      priceCurrency: 'BRL',
      price: preco.toFixed(2),
      availability: 'https://schema.org/InStock',
      seller: { '@type': 'Organization', name: deal.loja || 'Loja Parceira' },
    },
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <nav className="flex items-center gap-2 text-sm font-medium text-slate-400 mb-6 overflow-x-auto whitespace-nowrap pb-2" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-orange-500 transition-colors">Home</Link>
          <ChevronRight size={14} />
          <Link href={`/categoria/${categoriaSlug}`} className="hover:text-orange-500 transition-colors">
            {deal.categoria || 'Ofertas'}
          </Link>
          <ChevronRight size={14} />
          <span className="text-slate-600 truncate max-w-[200px] md:max-w-md">{deal.titulo}</span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-8">
          <div className="lg:col-span-7 flex flex-col gap-8">
            <div className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm flex flex-col">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-2 bg-orange-100 text-orange-600 font-black text-xs uppercase tracking-widest pl-1.5 pr-3 py-1.5 rounded-xl">
                    <StoreLogo deal={deal} size="sm" className="border-white/60" />
                    {deal.loja || 'Loja Parceira'}
                  </span>
                  {tempoAtras && (
                    <span className="text-sm font-bold text-slate-400 flex items-center gap-1.5">
                      <Clock size={16} strokeWidth={2.5} /> {tempoAtras}
                    </span>
                  )}
                </div>
                {deal.hot && (
                  <div className="flex items-center gap-1 bg-amber-50 text-amber-600 px-3 py-1.5 rounded-lg">
                    <Star size={14} className="fill-amber-500" />
                    <span className="text-sm font-bold">Oferta em destaque</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col md:flex-row gap-8 mb-8">
                <div className="w-full md:w-1/2 bg-slate-50 rounded-[2rem] aspect-square flex items-center justify-center p-6 relative group border border-slate-100/50">
                  <img
                    src={deal.imagemUrl || 'https://placehold.co/800x800?text=Sem+Imagem'}
                    alt={deal.titulo}
                    className="max-h-full object-contain mix-blend-multiply transition-transform duration-500 group-hover:scale-110"
                  />
                  {badgeConferido ? (
                    <div
                      title={motivoDesconto}
                      className="absolute top-4 left-4 bg-emerald-500 text-white font-black px-3 py-1.5 rounded-xl text-xs shadow-md shadow-emerald-200 flex items-center gap-1"
                    >
                      <ShieldCheck size={14} strokeWidth={3} /> -{pctConferido}% conferido
                    </div>
                  ) : desconto.status === 'preco_de_sempre' ? (
                    <div
                      title={motivoDesconto}
                      className="absolute top-4 left-4 bg-slate-700/90 text-white font-black px-3 py-1.5 rounded-xl text-xs shadow-md flex items-center gap-1"
                    >
                      <Tag size={14} /> Preço de sempre
                    </div>
                  ) : temDesconto ? (
                    <div
                      title="Desconto informado pela loja — ainda sem histórico suficiente para conferir"
                      className="absolute top-4 left-4 bg-red-500 text-white font-black px-3 py-1.5 rounded-xl text-xs shadow-md shadow-red-200 flex items-center gap-1"
                    >
                      <TrendingDown size={14} /> -{porcentagemDesconto}%
                    </div>
                  ) : null}
                </div>

                <div className="w-full md:w-1/2 flex flex-col justify-center">
                  <h1 className="text-xl md:text-2xl font-black text-slate-900 leading-snug mb-4">{deal.titulo}</h1>

                  <div className="mb-6">
                    {temDesconto && (
                      <span className="text-slate-400 line-through font-bold text-base md:text-lg block mb-1">
                        {formatBRL(precoAntigo)}
                      </span>
                    )}
                    <div className="text-5xl md:text-6xl font-black text-red-600 tracking-tighter leading-none">
                      {precoFormatadoCompleto}
                    </div>
                    {deal.precoUnidade?.rotulo && (
                      <p className="text-xs font-bold text-slate-500 mt-1.5">{deal.precoUnidade.rotulo}</p>
                    )}
                    {temDesconto && desconto.status === 'preco_de_sempre' ? (
                      <p className="text-slate-500 text-xs font-bold mt-2">
                        A loja anuncia {porcentagemDesconto}% OFF, mas pelo nosso histórico esse é o preço de sempre.
                      </p>
                    ) : temDesconto ? (
                      <p className="text-emerald-600 text-sm font-bold mt-2">
                        Economize {formatBRL(valorEconomia)} ({porcentagemDesconto}% OFF)
                      </p>
                    ) : badgeConferido ? (
                      <p className="text-emerald-600 text-sm font-bold mt-2">{desconto.resumo}</p>
                    ) : null}
                    {expiraBadge && (
                      <div
                        title={expiraTexto ? `Oferta válida até ${expiraTexto}` : 'Tempo restante desta oferta'}
                        className={`inline-flex items-center gap-1.5 mt-3 px-3 py-1.5 rounded-xl text-xs font-black border ${
                          expiraUrgente
                            ? 'bg-red-50 text-red-600 border-red-100'
                            : 'bg-amber-50 text-amber-700 border-amber-100'
                        }`}
                      >
                        <Timer size={14} strokeWidth={3} />
                        {expiraBadge}
                        {expiraTexto && <span className="font-bold opacity-80">· até {expiraTexto}</span>}
                      </div>
                    )}
                  </div>

                  {deal.cupom && (
                    <CouponCopy
                      cupom={deal.cupom}
                      dealId={deal.id}
                      status={cupomStatusEfetivo}
                      validade={cupomValidade}
                      reportes={deal.cupomReportes || null}
                    />
                  )}

                  <div className="space-y-3 mt-auto">
                    {maisBarata && (
                      <a
                        href="#comparar-precos"
                        className="flex items-center justify-center gap-2 w-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-black text-sm py-3 px-4 rounded-2xl hover:bg-emerald-100 transition-colors"
                      >
                        <TrendingDown size={18} strokeWidth={2.5} />
                        Encontramos mais barato em {maisBarata.loja} ({formatBRL(maisBarata.preco)})
                      </a>
                    )}
                    <a
                      href={deal.urlAfiliado || '#'}
                      target="_blank"
                      rel="noopener noreferrer nofollow sponsored"
                      className="w-full bg-orange-500 text-white font-black text-lg py-4 rounded-[1.5rem] hover:bg-orange-600 transition-all shadow-xl shadow-orange-200 flex items-center justify-center gap-2 active:scale-[0.98]"
                    >
                      <ShoppingBag size={20} /> Pegar Promoção
                    </a>

                    <ShareButtons
                      dealId={deal.id}
                      titulo={deal.titulo}
                      precoFormatado={precoFormatadoCompleto}
                      urlProduto={`${siteUrl}/p/${deal.slug || slug}`}
                      initialLikes={deal.likes || []}
                    />

                    <PriceAlertButton dealId={deal.id} precoAtual={preco} />
                  </div>
                </div>
              </div>
            </div>

            <OfferScore nota={trust.nota.nota} partes={trust.nota.partes} desconto={desconto} />

            {alternativas.length > 0 && menorPreco && (
              <div
                id="comparar-precos"
                className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm scroll-mt-28"
              >
                <div className="flex items-center gap-3 mb-4 border-b border-slate-100 pb-4">
                  <ArrowLeftRight size={22} className="text-orange-500" strokeWidth={2.5} />
                  <h2 className="text-lg font-black text-slate-800">Comparar preços</h2>
                </div>
                <p className="text-sm text-slate-600 mb-4">
                  Menor preço: <strong className="text-slate-900">{menorPreco.loja}</strong> ({formatBRL(menorPreco.preco)})
                </p>
                <ul className="space-y-2">
                  {comparacao.map((item, index) => {
                    const ehMenor = index === 0;
                    return (
                      <li
                        key={item.id}
                        className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 ${
                          ehMenor ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-100 bg-white'
                        }`}
                      >
                        <StoreLogo deal={item} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-bold text-slate-800 truncate">{item.loja}</span>
                            {item.atual && (
                              <span className="text-[10px] font-black uppercase tracking-wide bg-orange-100 text-orange-600 px-1.5 py-0.5 rounded">
                                Você está vendo
                              </span>
                            )}
                            {ehMenor && (
                              <span className="text-[10px] font-black uppercase tracking-wide bg-emerald-500 text-white px-1.5 py-0.5 rounded">
                                Menor preço
                              </span>
                            )}
                          </div>
                          {item.precoUnidade?.rotulo && (
                            <span className="text-[11px] font-semibold text-slate-400">{item.precoUnidade.rotulo}</span>
                          )}
                        </div>
                        <div className="text-right flex-shrink-0">
                          <div className={`text-sm font-black ${ehMenor ? 'text-emerald-600' : 'text-slate-800'}`}>
                            {formatBRL(item.preco)}
                          </div>
                          {item.atual ? (
                            <span className="text-[10px] font-bold text-slate-400">Oferta atual</span>
                          ) : (
                            <a
                              href={item.urlAfiliado || '#'}
                              target="_blank"
                              rel="noopener noreferrer nofollow sponsored"
                              className="text-[11px] font-black text-orange-600 hover:text-orange-700"
                            >
                              Ver na loja
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {descricaoSanitizada && (
              <div className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm">
                <div className="flex items-center gap-3 mb-6 border-b border-slate-100 pb-4">
                  <FileText size={22} className="text-orange-500" strokeWidth={2.5} />
                  <h2 className="text-lg font-black text-slate-800">Sobre o Produto</h2>
                </div>

                <div
                  className="text-slate-600 text-sm md:text-base leading-relaxed space-y-4 [&>p]:mb-4 [&>ul]:list-disc [&>ul]:ml-6 [&>ul>li]:mb-2 [&>strong]:text-slate-800 break-words"
                  dangerouslySetInnerHTML={{ __html: descricaoSanitizada }}
                />
              </div>
            )}
          </div>

          <div
            id="comentarios"
            className="lg:col-span-5 bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm flex flex-col h-[600px] lg:h-auto overflow-hidden scroll-mt-28"
          >
            <div className="flex items-center gap-3 mb-6 border-b border-slate-100 pb-4 flex-shrink-0">
              <MessageCircle size={22} className="text-orange-500" strokeWidth={2.5} />
              <h2 className="text-lg font-black text-slate-800">Interaja com a Comunidade</h2>
            </div>

            <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
              <CommentBox dealId={deal.id} />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-12">
          <div className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm flex flex-col">
            <div className="flex items-center gap-3 mb-6 border-b border-slate-100 pb-4 flex-shrink-0">
              <TrendingDown size={22} className="text-orange-500" />
              <h2 className="text-lg font-black text-slate-800">Histórico de Preços</h2>
            </div>

            {historico.length >= 2 ? (
              <>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-sm text-slate-500 font-medium mb-3">
                  <span>
                    Menor preço registrado: <strong className="text-slate-800">{formatBRL(precoMinimo)}</strong>
                  </span>
                  {desconto.leituras >= 2 && desconto.comum > 0 && (
                    <span>
                      Preço comum (mediana): <strong className="text-slate-800">{formatBRL(desconto.comum)}</strong>
                    </span>
                  )}
                  {desconto.leituras >= 2 && desconto.abaixoDoComumPct > 0 && (
                    <span className="text-emerald-600 font-bold">{desconto.abaixoDoComumPct}% abaixo do comum</span>
                  )}
                </div>
                <div className="flex-1 min-h-[250px] w-full mt-2">
                  <PriceChartLazy dataGrafico={dataGrafico} />
                </div>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
                <RefreshCw size={36} className="text-slate-200 mb-4" />
                <p className="text-slate-500 font-medium text-sm max-w-xs">
                  Ainda não temos variações de preço registradas para esta oferta. O histórico é atualizado automaticamente
                  conforme acompanhamos o preço na loja.
                </p>
              </div>
            )}
          </div>

          <div className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm">
            <div className="flex items-center gap-3 mb-6 border-b border-slate-100 pb-4">
              <Info size={22} className="text-orange-500" />
              <h2 className="text-lg font-black text-slate-800">Detalhes da Oferta</h2>
            </div>

            <ul className="space-y-4">
              <li className="flex items-center gap-3 text-slate-600">
                <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center flex-shrink-0">
                  <Tag size={16} className="text-slate-400" />
                </div>
                <span className="text-sm font-medium">
                  {deal.cupom && cupomValido
                    ? `Use o cupom ${deal.cupom} na finalização da compra.`
                    : deal.cupom && cupomStatusEfetivo === 'invalido'
                      ? 'Este cupom foi marcado como inválido pela comunidade.'
                      : deal.cupom && cupomStatusEfetivo === 'expirado'
                        ? 'O cupom desta oferta expirou. Confira se há cupons ativos na loja.'
                        : 'Confira se há cupons disponíveis na loja.'}
                </span>
              </li>
              <li className="flex items-center gap-3 text-slate-600">
                <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center flex-shrink-0">
                  <Truck size={16} className="text-slate-400" />
                </div>
                <span className="text-sm font-medium">Verifique o frete para a sua região. Pode haver frete grátis.</span>
              </li>
              <li className="flex items-center gap-3 text-slate-600">
                <div className="w-8 h-8 rounded-full bg-slate-50 flex items-center justify-center flex-shrink-0">
                  <ShieldCheck size={16} className="text-slate-400" />
                </div>
                <span className="text-sm font-medium">
                  Preço e disponibilidade podem mudar na loja. Confira sempre antes de finalizar a compra.
                </span>
              </li>
            </ul>
          </div>
        </div>

        {produtosRelacionados.length > 0 && (
          <div>
            <div className="flex items-center gap-2 mb-6 mt-4">
              <h2 className="text-2xl font-black text-slate-800">Você também pode gostar</h2>
              <span className="text-2xl font-black text-orange-500">...</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {produtosRelacionados.map((relacionado) => (
                <DealCard key={relacionado.id} deal={relacionado} />
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
