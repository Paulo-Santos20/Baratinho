import 'server-only';
import { cache } from 'react';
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

  const base = {
    id,
    titulo: data.titulo || 'Produto sem título',
    descricao: data.descricao || '',
    preco: Number(data.preco) || 0,
    precoAntigo: data.precoAntigo ? Number(data.precoAntigo) : null,
    loja: data.loja || 'Loja Parceira',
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

/** Ofertas já publicadas (dataCriacao <= agora) e não expiradas, mais recentes primeiro. */
export async function getRecentOffers(limit = 60): Promise<OfertaSerializada[]> {
  const now = new Date();
  // Busca algumas a mais para compensar ofertas expiradas que ainda não foram desativadas pelo sync.
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .where('dataCriacao', '<=', now)
    .orderBy('dataCriacao', 'desc')
    .limit(limit + 20)
    .get();
  const agora = Date.now();
  return snapshot.docs
    .map((doc) => serializeOffer(doc.id, doc.data()))
    .filter((offer) => !offer.expirada)
    .slice(0, limit);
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

export async function getRelatedOffers(categoria: string, excludeId: string, limit = 4): Promise<OfertaSerializada[]> {
  const now = new Date();
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .where('categoria', '==', categoria)
    .where('dataCriacao', '<=', now)
    .orderBy('dataCriacao', 'desc')
    .limit(limit + 40)
    .get()
    .catch(async () => {
      // Fallback caso o índice composto ainda não exista no Firestore
      return getAdminDb().collection('ofertas').where('categoria', '==', categoria).limit(60).get();
    });
  const nowMs = Date.now();
  return snapshot.docs
    .map((doc) => serializeOffer(doc.id, doc.data()))
    .filter((offer) => offer.id !== excludeId && offer.ativa !== false && !offer.expirada && offer.dataCriacao <= nowMs)
    .sort((a, b) => b.dataCriacao - a.dataCriacao)
    .slice(0, limit);
}
