import 'server-only';
import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { getAdminDb } from './firebase-admin';
import type { Oferta } from '@/types/oferta';
import {
  avaliarTrust,
  toMillisSeguro,
  type DescontoInfo,
  type NotaParte,
} from './price-trust';
import { cupomEstaValido } from './coupons';
import { estaExpirada, expiraEmMs } from './offer-validity';
import { normalizeCategory } from './categories';
import {
  calcularPrecoUnidade,
  extrairGtin,
  gerarChaveProduto,
  precoDentroDaFaixa,
  type PrecoUnidade,
} from './product-match';
import { aiTitlesEnabled } from './ai';

export type OfertaSerializada = Omit<
  Oferta,
  | 'dataCriacao'
  | 'ultimaSincronizacao'
  | 'precoHistorico'
  | 'primeiraVistaEm'
  | 'nota'
  | 'precoComum'
  | 'descontoStatus'
  | 'descontoPct'
  | 'expiraEm'
> & {
  dataCriacao: number;
  primeiraVistaEm?: number;
  ultimaSincronizacao?: number;
  precoHistorico: { preco: number; data: number }[];
  precoComum: number;
  nota: number;
  notaPartes: NotaParte[];
  descontoInfo: DescontoInfo;
  expiraEm?: number;
  expirada: boolean;
};

export function toMillis(value: any): number {
  if (!value) return 0;
  if (typeof value === 'number') return value;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  if (value._seconds) return value._seconds * 1000;
  if (value instanceof Date) return value.getTime();
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizarPrecoUnidadeSalvo(valor: unknown): PrecoUnidade | null {
  if (!valor || typeof valor !== 'object') return null;
  const v = valor as any;
  if (typeof v.valor !== 'number' || !Number.isFinite(v.valor) || v.valor <= 0) return null;
  if (v.unidade !== 'kg' && v.unidade !== 'L' && v.unidade !== 'un') return null;
  if (typeof v.rotulo !== 'string' || !v.rotulo) return null;
  return { valor: v.valor, unidade: v.unidade, rotulo: v.rotulo };
}

export function serializeOffer(id: string, data: Record<string, any>): OfertaSerializada {
  const precoHistorico = Array.isArray(data.precoHistorico)
    ? data.precoHistorico
        .map((entry: any) => ({ preco: Number(entry?.preco) || 0, data: toMillis(entry?.data) }))
        .filter((entry: any) => entry.preco > 0 && entry.data > 0)
        .sort((a: any, b: any) => a.data - b.data)
    : [];

  const dataCriacao = toMillis(data.dataCriacao) || Date.now();
  const primeiraVistaEm =
    toMillisSeguro(data.primeiraVistaEm) || precoHistorico[0]?.data || dataCriacao;

  const tituloBase = data.titulo || 'Produto sem título';
  const tituloIA =
    typeof data.tituloIA === 'string' && data.tituloIA.trim() ? data.tituloIA.trim() : null;
  // Quando a IA de títulos está ligada, a UI exibe o título reescrito; os campos
  // derivados (chave, preço unitário) continuam calculados a partir do título limpo.
  const titulo = aiTitlesEnabled() && tituloIA ? tituloIA : tituloBase;
  const loja = data.loja || 'Loja Parceira';
  const preco = Number(data.preco) || 0;
  const gtin = extrairGtin(data.gtin) || extrairGtin(tituloBase) || null;
  const chaveProduto =
    (typeof data.chaveProduto === 'string' && data.chaveProduto.trim()) ||
    gerarChaveProduto(tituloBase, { gtin, loja }) ||
    null;
  const precoUnidade = normalizarPrecoUnidadeSalvo(data.precoUnidade) || calcularPrecoUnidade(tituloBase, preco);

  const base = {
    id,
    titulo,
    tituloOriginal:
      typeof data.tituloOriginal === 'string' && data.tituloOriginal.trim()
        ? data.tituloOriginal.trim()
        : undefined,
    tituloIA: tituloIA || undefined,
    descricao: data.descricao || '',
    preco,
    precoAntigo: data.precoAntigo ? Number(data.precoAntigo) : null,
    loja,
    lojaLogoUrl: data.lojaLogoUrl || undefined,
    lojaVerificada: Boolean(data.lojaVerificada),
    imagemUrl: data.imagemUrl || '',
    urlAfiliado: data.urlAfiliado || '',
    cupom: data.cupom || null,
    categoria: data.categoria || 'Ofertas',
    categoriaSlug: data.categoriaSlug || undefined,
    slug: data.slug || undefined,
    externalId: data.externalId || undefined,
    origem: data.origem || undefined,
    dataCriacao,
    primeiraVistaEm,
    ultimaSincronizacao: data.ultimaSincronizacao ? toMillis(data.ultimaSincronizacao) : undefined,
    precoHistorico,
    hot: Boolean(data.hot),
    ativa: data.ativa !== false,
    likes: Array.isArray(data.likes) ? data.likes : [],
    likesCount: typeof data.likesCount === 'number' ? data.likesCount : Array.isArray(data.likes) ? data.likes.length : 0,
    comentarios: Number(data.comentarios) || 0,
    usuarioPostadorPhoto: data.usuarioPostadorPhoto || undefined,
    cupomStatus: data.cupomStatus || undefined,
    cupomValidade: data.cupomValidade ? toMillis(data.cupomValidade) || undefined : undefined,
    cupomReportes: data.cupomReportes || undefined,
    expiraEm: expiraEmMs(data) || undefined,
    gtin,
    chaveProduto,
    precoUnidade,
  };

  const agora = Date.now();
  const expirada = estaExpirada(base, agora);

  // A análise é sempre recalculada a partir dos fatos (não confia só no cache do Firestore),
  // então ofertas antigas sem backfill já aparecem classificadas corretamente.
  const trust = avaliarTrust(
    {
      ...base,
      primeiraVistaEm,
      cupomStatus: base.cupomStatus,
      cupomValidade: base.cupomValidade,
      cupomReportes: base.cupomReportes,
    },
    agora
  );

  return {
    ...base,
    expirada,
    precoComum: trust.desconto.comum,
    nota: trust.nota.nota,
    notaPartes: trust.nota.partes,
    descontoInfo: trust.desconto,
  };
}

export const getOfferBySlug = cache(async (slug: string): Promise<OfertaSerializada | null> => {
  const snapshot = await getAdminDb().collection('ofertas').where('slug', '==', slug).limit(1).get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  const offer = serializeOffer(doc.id, doc.data());
  // Ofertas com dataCriacao futura estão agendadas (drip) e ainda não devem existir publicamente.
  if (offer.dataCriacao > Date.now()) return null;
  if (offer.expirada) return null;
  return offer;
});

export const getOfferById = cache(async (id: string): Promise<OfertaSerializada | null> => {
  const snap = await getAdminDb().collection('ofertas').doc(id).get();
  if (!snap.exists) return null;
  const offer = serializeOffer(snap.id, snap.data() as Record<string, any>);
  if (offer.dataCriacao > Date.now()) return null;
  if (offer.expirada) return null;
  return offer;
});

// Cota gratuita do Firestore: listas públicas ficam em um único cache de 30 min.
// Home, busca, cupons, categorias, relacionados e sitemap compartilham essa consulta.
const PUBLIC_FEED_LIMIT = 500;
const PUBLIC_FEED_REVALIDATE_SECONDS = 1800;

async function carregarOfertasPublicas(): Promise<OfertaSerializada[]> {
  const now = new Date();
  // Busca algumas a mais para compensar ofertas expiradas que ainda não foram desativadas pelo sync.
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .where('dataCriacao', '<=', now)
    .orderBy('dataCriacao', 'desc')
    .limit(PUBLIC_FEED_LIMIT + 20)
    .get();
  return (
    snapshot.docs
      .map((doc) => serializeOffer(doc.id, doc.data()))
      .filter((offer) => !offer.expirada)
      .slice(0, PUBLIC_FEED_LIMIT)
      // Cards públicos não usam descrição nem histórico; isso também mantém o cache leve.
      .map((offer) => ({ ...offer, descricao: '', precoHistorico: [] }))
  );
}

const getOfertasPublicasCache = unstable_cache(
  carregarOfertasPublicas,
  ['ofertas-publicas-v1'],
  { revalidate: PUBLIC_FEED_REVALIDATE_SECONDS, tags: ['ofertas-publicas'] }
);

/** Ofertas já publicadas (dataCriacao <= agora) e não expiradas, mais recentes primeiro. */
export async function getRecentOffers(limit = 60): Promise<OfertaSerializada[]> {
  const teto = Math.max(0, Math.min(Math.floor(limit) || 0, PUBLIC_FEED_LIMIT));
  if (teto === 0) return [];
  const ofertas = await getOfertasPublicasCache();
  return ofertas.slice(0, teto);
}

/** Ofertas agendadas para publicar no futuro (drip), em ordem de publicação. */
export async function getUpcomingOffers(limit = 240): Promise<OfertaSerializada[]> {
  const now = new Date();
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .where('dataCriacao', '>', now)
    .orderBy('dataCriacao', 'asc')
    .limit(limit + 20)
    .get();
  return snapshot.docs
    .map((doc) => serializeOffer(doc.id, doc.data()))
    .filter((offer) => !offer.expirada)
    .slice(0, limit);
}

/**
 * Cupons válidos (oferta publicada, ativa, cupom não invalidado/expirado e dentro da validade).
 * Usado pela página /cupons, /cupons/[loja] e pelo sitemap.
 */
export async function getActiveCoupons(limit = 1000): Promise<OfertaSerializada[]> {
  const offers = await getRecentOffers(limit);
  const agora = Date.now();
  return offers.filter((offer) => offer.ativa !== false && cupomEstaValido(offer, agora));
}

/**
 * Outras ofertas do mesmo produto (mesma chaveProduto, mesma categoria e preço
 * dentro de ±35% do preço atual), publicadas, ativas e não expiradas, ordenadas
 * do menor para o maior preço. Falhas de índice/consulta retornam lista vazia.
 */
export async function getOfertasMesmoProduto(
  chaveProduto: string | null | undefined,
  ofertaAtual: { id: string; preco: number; categoriaSlug?: string | null; categoria?: string | null },
  limit = 6
): Promise<OfertaSerializada[]> {
  const chave = typeof chaveProduto === 'string' ? chaveProduto.trim() : '';
  if (!chave || limit <= 0) return [];

  let snapshot: FirebaseFirestore.QuerySnapshot;
  try {
    snapshot = await getAdminDb().collection('ofertas').where('chaveProduto', '==', chave).limit(80).get();
  } catch (error) {
    console.error('Erro ao buscar ofertas do mesmo produto:', error);
    return [];
  }

  const nowMs = Date.now();
  const categoriaAtual =
    ofertaAtual.categoriaSlug ||
    (ofertaAtual.categoria ? normalizeCategory(ofertaAtual.categoria).slug : '');
  const resultados: OfertaSerializada[] = [];

  for (const doc of snapshot.docs) {
    if (doc.id === ofertaAtual.id) continue;
    const offer = serializeOffer(doc.id, doc.data());
    if (offer.ativa === false || offer.expirada || offer.dataCriacao > nowMs) continue;
    if (offer.preco <= 0) continue;
    if (!precoDentroDaFaixa(offer.preco, ofertaAtual.preco)) continue;
    if (categoriaAtual) {
      const categoriaOferta = offer.categoriaSlug || normalizeCategory(offer.categoria).slug;
      if (categoriaOferta !== categoriaAtual) continue;
    }
    resultados.push(offer);
  }

  return resultados
    .sort((a, b) => a.preco - b.preco || b.dataCriacao - a.dataCriacao)
    .slice(0, limit);
}

export async function getRelatedOffers(categoria: string, excludeId: string, limit = 4): Promise<OfertaSerializada[]> {
  if (limit <= 0) return [];
  const categoriaAlvo = normalizeCategory(categoria || 'Ofertas').slug;
  const nowMs = Date.now();
  const ofertas = await getRecentOffers(PUBLIC_FEED_LIMIT);
  return ofertas
    .filter(
      (offer) =>
        offer.id !== excludeId &&
        offer.ativa !== false &&
        !offer.expirada &&
        offer.dataCriacao <= nowMs &&
        normalizeCategory(offer.categoria).slug === categoriaAlvo
    )
    .sort((a, b) => b.dataCriacao - a.dataCriacao)
    .slice(0, limit);
}
