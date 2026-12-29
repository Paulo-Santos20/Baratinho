import 'server-only';
import { cache } from 'react';
import { getAdminDb } from './firebase-admin';
import type { Oferta } from '@/types/oferta';

export type OfertaSerializada = Omit<Oferta, 'dataCriacao' | 'ultimaSincronizacao' | 'precoHistorico'> & {
  dataCriacao: number;
  ultimaSincronizacao?: number;
  precoHistorico: { preco: number; data: number }[];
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

  return {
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
    dataCriacao: toMillis(data.dataCriacao) || Date.now(),
    ultimaSincronizacao: data.ultimaSincronizacao ? toMillis(data.ultimaSincronizacao) : undefined,
    precoHistorico,
    hot: Boolean(data.hot),
    ativa: data.ativa !== false,
    likes: Array.isArray(data.likes) ? data.likes : [],
    likesCount: typeof data.likesCount === 'number' ? data.likesCount : Array.isArray(data.likes) ? data.likes.length : 0,
    comentarios: Number(data.comentarios) || 0,
    usuarioPostadorPhoto: data.usuarioPostadorPhoto || undefined,
  };
}

export const getOfferBySlug = cache(async (slug: string): Promise<OfertaSerializada | null> => {
  const snapshot = await getAdminDb().collection('ofertas').where('slug', '==', slug).limit(1).get();
  if (snapshot.empty) return null;
  const doc = snapshot.docs[0];
  return serializeOffer(doc.id, doc.data());
});

export const getOfferById = cache(async (id: string): Promise<OfertaSerializada | null> => {
  const snap = await getAdminDb().collection('ofertas').doc(id).get();
  if (!snap.exists) return null;
  return serializeOffer(snap.id, snap.data() as Record<string, any>);
});

export async function getRecentOffers(limit = 60): Promise<OfertaSerializada[]> {
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .orderBy('dataCriacao', 'desc')
    .limit(limit)
    .get();
  return snapshot.docs.map((doc) => serializeOffer(doc.id, doc.data()));
}

export async function getRelatedOffers(categoria: string, excludeId: string, limit = 4): Promise<OfertaSerializada[]> {
  const snapshot = await getAdminDb()
    .collection('ofertas')
    .where('categoria', '==', categoria)
    .orderBy('dataCriacao', 'desc')
    .limit(limit + 1)
    .get()
    .catch(async () => {
      // Fallback caso o índice composto ainda não exista no Firestore
      return getAdminDb().collection('ofertas').where('categoria', '==', categoria).limit(20).get();
    });
  return snapshot.docs
    .map((doc) => serializeOffer(doc.id, doc.data()))
    .filter((offer) => offer.id !== excludeId && offer.ativa !== false)
    .sort((a, b) => b.dataCriacao - a.dataCriacao)
    .slice(0, limit);
}
