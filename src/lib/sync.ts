import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from './firebase-admin';
import { normalizeCategory } from './categories';
import { buildUniqueSlug } from './slug';
import { sanitizeHtml } from './sanitize';

export type OfferSource = 'lomadee' | 'admitad' | 'awin' | 'mercadolivre' | 'shopee' | 'manual';

export interface SyncOfferInput {
  externalId: string;
  titulo: string;
  descricao?: string | null;
  preco: number;
  precoAntigo?: number | null;
  loja?: string | null;
  imagemUrl?: string | null;
  urlAfiliado: string;
  cupom?: string | null;
  categoria?: string | null;
  hot?: boolean;
}

export interface SyncResult {
  novos: number;
  atualizados: number;
  iguais: number;
  ignorados: number;
  desativados: number;
  erros: number;
}

const PLACEHOLDER_IMAGE = 'https://placehold.co/800x800?text=Sem+Imagem';

function isValidHttpUrl(value?: string | null): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function offerDocId(source: OfferSource, externalId: string): string {
  const safe = `${source}_${externalId}`.replace(/[\/\s#?]+/g, '_');
  return safe.slice(0, 400);
}

function toPrice(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

function toTimestampField(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value === 'object' && typeof (value as any).toDate === 'function') {
    return (value as any).toDate();
  }
  if (typeof value === 'number' || typeof value === 'string') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Sincroniza uma lista de produtos com a coleção "ofertas".
 * - Usa ID determinístico por origem (evita duplicados e N+1 de queries).
 * - Mantém histórico real de preços (precoHistorico).
 * - Só aceita URLs http(s) e sanitiza a descrição.
 * - Nunca fabrica "preço antigo".
 */
export async function syncOffers(
  source: OfferSource,
  items: SyncOfferInput[],
  options: { deactivateMissing?: boolean } = {}
): Promise<SyncResult> {
  const db = getAdminDb();
  const collection = db.collection('ofertas');
  const result: SyncResult = { novos: 0, atualizados: 0, iguais: 0, ignorados: 0, desativados: 0, erros: 0 };
  const seenIds = new Set<string>();
  const now = new Date();

  for (const raw of items) {
    const externalId = String(raw.externalId || '').trim();
    const titulo = String(raw.titulo || '').trim().slice(0, 200);
    const preco = toPrice(raw.preco);
    const urlAfiliado = String(raw.urlAfiliado || '').trim();

    if (!externalId || !titulo || preco <= 0 || !isValidHttpUrl(urlAfiliado)) {
      result.ignorados++;
      continue;
    }

    const docId = offerDocId(source, externalId);
    if (seenIds.has(docId)) {
      result.iguais++;
      continue;
    }
    seenIds.add(docId);

    const categoria = normalizeCategory(raw.categoria);
    const imagemUrl = isValidHttpUrl(raw.imagemUrl) ? (raw.imagemUrl as string).trim() : PLACEHOLDER_IMAGE;
    const loja = (raw.loja || 'Loja Parceira').toString().trim().slice(0, 80) || 'Loja Parceira';
    const descricao = sanitizeHtml((raw.descricao || '').toString().slice(0, 5000));
    const cupom = raw.cupom ? String(raw.cupom).trim().slice(0, 60) : null;
    const precoAntigoInformado = toPrice(raw.precoAntigo);

    try {
      const docRef = collection.doc(docId);
      const snap = await docRef.get();

      if (!snap.exists) {
        await docRef.set({
          titulo,
          descricao: descricao || '<p>Oferta verificada pela nossa equipe.</p>',
          preco,
          precoAntigo: precoAntigoInformado > preco ? precoAntigoInformado : null,
          loja,
          imagemUrl,
          urlAfiliado,
          externalId,
          origem: source,
          slug: buildUniqueSlug(titulo, `${source}-${externalId}`),
          categoria: categoria.nome,
          categoriaSlug: categoria.slug,
          cupom,
          dataCriacao: now,
          ultimaSincronizacao: now,
          precoHistorico: [{ preco, data: now }],
          hot: raw.hot ?? true,
          ativa: true,
          likes: [],
          likesCount: 0,
          comentarios: 0,
        });
        result.novos++;
        continue;
      }

      const existing = snap.data() as Record<string, any>;
      const precoAnterior = toPrice(existing.preco);
      const precoCaiu = precoAnterior > 0 && preco < precoAnterior;
      const precoMudou = preco !== precoAnterior;

      // Calcula o "preço antigo" real: só usa desconto se a loja informou ou se o preço realmente caiu.
      let precoAntigo: number | null = precoAntigoInformado > preco ? precoAntigoInformado : null;
      if (!precoAntigo && precoCaiu) precoAntigo = precoAnterior;
      if (!precoAntigo && !precoCaiu && toPrice(existing.precoAntigo) > preco) {
        precoAntigo = toPrice(existing.precoAntigo);
      }

      const historicoAtual: any[] = Array.isArray(existing.precoHistorico)
        ? existing.precoHistorico
            .map((entry) => {
              const data = toTimestampField(entry?.data);
              return data ? { preco: Number(entry?.preco) || 0, data } : null;
            })
            .filter(Boolean)
            .slice(-29)
        : [];

      if (precoMudou) {
        historicoAtual.push({ preco, data: now });
      }

      const updateData: Record<string, any> = {
        titulo,
        descricao: descricao || existing.descricao || '<p>Oferta verificada pela nossa equipe.</p>',
        preco,
        precoAntigo,
        loja,
        imagemUrl,
        urlAfiliado,
        categoria: categoria.nome,
        categoriaSlug: categoria.slug,
        cupom: cupom ?? existing.cupom ?? null,
        ativa: true,
        ultimaSincronizacao: now,
        origem: source,
      };

      if (precoMudou) {
        updateData.precoHistorico = historicoAtual;
        updateData.dataAtualizacaoPreco = now;
        // Atualiza a data de criação somente quando o preço cai (produto volta ao topo como nova oportunidade)
        if (precoCaiu) updateData.dataCriacao = now;
        result.atualizados++;
      } else {
        result.iguais++;
      }

      await docRef.update(updateData);
    } catch (error) {
      console.error(`[sync:${source}] Erro ao processar ${externalId}:`, error);
      result.erros++;
    }
  }

  if (options.deactivateMissing && seenIds.size > 0) {
    try {
      const snapshot = await collection.where('origem', '==', source).where('ativa', '==', true).get();
      const batch = db.batch();
      let pending = 0;
      snapshot.docs.forEach((doc) => {
        if (!seenIds.has(doc.id)) {
          batch.update(doc.ref, { ativa: false, ultimaSincronizacao: now });
          pending++;
          result.desativados++;
        }
      });
      if (pending > 0) await batch.commit();
    } catch (error) {
      console.error(`[sync:${source}] Erro ao desativar ofertas ausentes:`, error);
    }
  }

  return result;
}

export async function incrementOfferCounter(dealId: string, field: string, delta: number) {
  const db = getAdminDb();
  await db.collection('ofertas').doc(dealId).update({ [field]: FieldValue.increment(delta) });
}
