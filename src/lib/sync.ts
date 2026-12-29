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
  /** Novas ofertas que ficaram agendadas para publicar depois (drip); o restante de `novos` publica na hora. */
  agendadas: number;
  atualizados: number;
  iguais: number;
  ignorados: number;
  desativados: number;
  preservados: number;
  erros: number;
}

const PLACEHOLDER_IMAGE = 'https://placehold.co/800x800?text=Sem+Imagem';
const DEFAULT_RETENTION_DAYS = 7;
const WRITE_CONCURRENCY = 8;
const DEFAULT_DRIP_WINDOW_HOURS = 24;
const READ_CHUNK_SIZE = 200;

/** Janela mínima (em dias) que uma oferta ausente do sync continua ativa antes de ser desativada. */
export function getOfferRetentionDays(): number {
  const raw = Number(process.env.OFFER_RETENTION_DAYS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 90) : DEFAULT_RETENTION_DAYS;
}

/** Janela (em horas) usada para distribuir a publicação das novas ofertas em vez de lançá-las todas de uma vez. */
export function getOfferDripWindowMs(): number {
  const raw = Number(process.env.OFFER_DRIP_WINDOW_HOURS);
  const hours = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 72) : DEFAULT_DRIP_WINDOW_HOURS;
  return hours * 60 * 60 * 1000;
}

function toMillis(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') {
    const parsed = new Date(value).getTime();
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object') {
    const obj = value as any;
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.toDate === 'function') return obj.toDate().getTime();
    if (typeof obj._seconds === 'number') return obj._seconds * 1000;
  }
  return 0;
}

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
 * - Com `deactivateMissing`, mantém ofertas ausentes ativas por 7 dias (OFFER_RETENTION_DAYS)
 *   antes de desativá-las, para a base não encolher a cada sincronização.
 * - Novas ofertas têm a publicação distribuída (drip) ao longo de OFFER_DRIP_WINDOW_HOURS
 *   (padrão 24h), para os lançamentos aparecerem aos poucos em vez de em bloco.
 */
export async function syncOffers(
  source: OfferSource,
  items: SyncOfferInput[],
  options: { deactivateMissing?: boolean } = {}
): Promise<SyncResult> {
  const db = getAdminDb();
  const collection = db.collection('ofertas');
  const result: SyncResult = {
    novos: 0,
    agendadas: 0,
    atualizados: 0,
    iguais: 0,
    ignorados: 0,
    desativados: 0,
    preservados: 0,
    erros: 0,
  };
  const seenIds = new Set<string>();
  const now = new Date();

  interface PreparedItem {
    externalId: string;
    docId: string;
    titulo: string;
    preco: number;
    urlAfiliado: string;
    categoria: { nome: string; slug: string };
    imagemUrl: string;
    loja: string;
    descricao: string;
    cupom: string | null;
    precoAntigoInformado: number;
    hot?: boolean;
    publishAt?: Date;
  }

  const pendingItems: PreparedItem[] = [];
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
    pendingItems.push({
      externalId,
      docId,
      titulo,
      preco,
      urlAfiliado,
      categoria: { nome: categoria.nome, slug: categoria.slug },
      imagemUrl: isValidHttpUrl(raw.imagemUrl) ? (raw.imagemUrl as string).trim() : PLACEHOLDER_IMAGE,
      loja: (raw.loja || 'Loja Parceira').toString().trim().slice(0, 80) || 'Loja Parceira',
      descricao: sanitizeHtml((raw.descricao || '').toString().slice(0, 5000)),
      cupom: raw.cupom ? String(raw.cupom).trim().slice(0, 60) : null,
      precoAntigoInformado: toPrice(raw.precoAntigo),
      hot: raw.hot,
    });
  }

  // Pré-carrega os documentos existentes em lote (mais rápido que um get por item) e
  // descobre quais são novos para distribuir a publicação deles ao longo da janela de drip.
  let existingSnapshots: Map<string, FirebaseFirestore.DocumentSnapshot> | null = new Map();
  try {
    for (let i = 0; i < pendingItems.length; i += READ_CHUNK_SIZE) {
      const refs = pendingItems.slice(i, i + READ_CHUNK_SIZE).map((item) => collection.doc(item.docId));
      const snaps = await db.getAll(...refs);
      for (const snap of snaps) existingSnapshots.set(snap.id, snap);
    }

    const newItems = pendingItems.filter((item) => !existingSnapshots!.get(item.docId)?.exists);
    const dripWindowMs = getOfferDripWindowMs();
    const intervalMs = newItems.length > 1 ? dripWindowMs / newItems.length : 0;
    newItems.forEach((item, index) => {
      item.publishAt = new Date(now.getTime() + Math.round(index * intervalMs));
    });
  } catch (error) {
    console.error(`[sync:${source}] Falha ao pré-carregar ofertas; usando leitura individual:`, error);
    existingSnapshots = null;
  }

  async function processItem(item: PreparedItem) {
    const {
      externalId,
      docId,
      titulo,
      preco,
      urlAfiliado,
      categoria,
      imagemUrl,
      loja,
      descricao,
      cupom,
      precoAntigoInformado,
      hot,
      publishAt,
    } = item;

    try {
      const docRef = collection.doc(docId);
      const snap = existingSnapshots?.get(docId) ?? (await docRef.get());

      if (!snap.exists) {
        const publishDate = publishAt || now;
        const isScheduled = publishDate.getTime() > now.getTime();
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
          dataCriacao: publishDate,
          ultimaSincronizacao: now,
          precoHistorico: [{ preco, data: now }],
          hot: hot ?? true,
          ativa: true,
          likes: [],
          likesCount: 0,
          comentarios: 0,
        });
        result.novos++;
        if (isScheduled) result.agendadas++;
        return;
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

  // Processa em paralelo limitado para caber no tempo máximo das funções serverless.
  let cursor = 0;
  const workerCount = Math.min(WRITE_CONCURRENCY, pendingItems.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = cursor++;
        if (index >= pendingItems.length) return;
        await processItem(pendingItems[index]);
      }
    })
  );

  if (options.deactivateMissing && seenIds.size > 0) {
    try {
      const retentionMs = getOfferRetentionDays() * 24 * 60 * 60 * 1000;
      const snapshot = await collection.where('origem', '==', source).where('ativa', '==', true).get();
      const nowMs = now.getTime();
      const toDeactivate: FirebaseFirestore.DocumentReference[] = [];

      snapshot.docs.forEach((doc) => {
        if (seenIds.has(doc.id)) return;
        const data = doc.data() || {};
        const lastSeenMs = toMillis(data.ultimaSincronizacao) || toMillis(data.dataCriacao);

        // Mantém a oferta ativa por pelo menos 7 dias desde a última sincronização/criação.
        // Só desativa (remove da vitrine) quando passa da janela de retenção.
        if (!lastSeenMs || nowMs - lastSeenMs > retentionMs) {
          toDeactivate.push(doc.ref);
          result.desativados++;
        } else {
          result.preservados++;
        }
      });

      for (let i = 0; i < toDeactivate.length; i += 400) {
        const batch = db.batch();
        for (const ref of toDeactivate.slice(i, i + 400)) {
          batch.update(ref, { ativa: false, desativadaEm: now });
        }
        await batch.commit();
      }
    } catch (error) {
      console.error(`[sync:${source}] Erro ao desativar ofertas expiradas:`, error);
    }
  }

  return result;
}

export async function incrementOfferCounter(dealId: string, field: string, delta: number) {
  const db = getAdminDb();
  await db.collection('ofertas').doc(dealId).update({ [field]: FieldValue.increment(delta) });
}
