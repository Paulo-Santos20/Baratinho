import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from './firebase-admin';
import { normalizeCategory } from './categories';
import { buildUniqueSlug } from './slug';
import { sanitizeHtml } from './sanitize';
import { avaliarTrust, type OfertaTrustInput } from './price-trust';
import { validarExpiracaoFonte } from './offer-validity';
import {
  calcularPrecoUnidade,
  extrairGtin,
  gerarChaveProduto,
  type PrecoUnidade,
} from './product-match';
import { limparTitulo } from './title-clean';
import { aiDisponivel, gerarTituloIA, getAiMaxPerRun } from './ai';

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
  cupomValidade?: Date | string | number | null;
  /** Expiração explícita da oferta (fonte). Datas inválidas, passadas ou > 365 dias são ignoradas. */
  expiraEm?: Date | string | number | null;
  /** GTIN/EAN do produto (8, 12, 13 ou 14 dígitos), quando a fonte oferecer. */
  gtin?: string | null;
  categoria?: string | null;
  hot?: boolean;
}

export interface SyncMudanca {
  id: string;
  docId: string;
  titulo: string;
  preco: number;
  precoAnterior: number | null;
  precoAntigo: number | null;
  slug: string;
  categoriaSlug: string;
  loja: string;
  imagemUrl: string;
  origem: OfferSource;
  novidade: boolean;
  precoCaiu: boolean;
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
  /** Quantos títulos novos foram reescritos por IA nesta execução (0 quando a IA está desligada). */
  titulosIA: number;
  /** Ofertas novas e ofertas com mudança de preço desta execução (para alertas, fila de canais e saúde). */
  mudancas: SyncMudanca[];
}

const MAX_MUDANCAS = 500;

/** Campos de cache da análise de confiança/nota gravados no documento da oferta. */
function camposTrust(oferta: OfertaTrustInput, agora: number) {
  const trust = avaliarTrust(oferta, agora);
  return {
    precoComum: trust.desconto.comum,
    nota: trust.nota.nota,
    descontoStatus: trust.desconto.status,
    descontoPct: trust.desconto.descontoPct,
  };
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
    titulosIA: 0,
    mudancas: [],
  };
  const seenIds = new Set<string>();
  const now = new Date();
  const nowMs = now.getTime();
  const registrarMudanca = (mudanca: SyncMudanca) => {
    if (result.mudancas.length < MAX_MUDANCAS) result.mudancas.push(mudanca);
  };

  interface PreparedItem {
    externalId: string;
    docId: string;
    titulo: string;
    tituloOriginal: string;
    preco: number;
    urlAfiliado: string;
    categoria: { nome: string; slug: string };
    imagemUrl: string;
    loja: string;
    descricao: string;
    cupom: string | null;
    cupomValidade: Date | null;
    expiraEm: Date | null;
    precoAntigoInformado: number;
    gtin: string | null;
    chaveProduto?: string;
    precoUnidade: PrecoUnidade | null;
    hot?: boolean;
    publishAt?: Date;
  }

  const pendingItems: PreparedItem[] = [];
  for (const raw of items) {
    const externalId = String(raw.externalId || '').trim();
    const tituloOriginal = String(raw.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const preco = toPrice(raw.preco);
    const urlAfiliado = String(raw.urlAfiliado || '').trim();

    if (!externalId || !tituloOriginal || preco <= 0 || !isValidHttpUrl(urlAfiliado)) {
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
    const loja = (raw.loja || 'Loja Parceira').toString().trim().slice(0, 80) || 'Loja Parceira';
    const titulo = limparTitulo(tituloOriginal, { loja }) || tituloOriginal;
    const gtin = extrairGtin(raw.gtin) || extrairGtin(tituloOriginal);
    pendingItems.push({
      externalId,
      docId,
      titulo,
      tituloOriginal,
      preco,
      urlAfiliado,
      categoria: { nome: categoria.nome, slug: categoria.slug },
      imagemUrl: isValidHttpUrl(raw.imagemUrl) ? (raw.imagemUrl as string).trim() : PLACEHOLDER_IMAGE,
      loja,
      descricao: sanitizeHtml((raw.descricao || '').toString().slice(0, 5000)),
      cupom: raw.cupom ? String(raw.cupom).trim().slice(0, 60) : null,
      cupomValidade: toTimestampField(raw.cupomValidade),
      expiraEm: validarExpiracaoFonte(raw.expiraEm, nowMs),
      precoAntigoInformado: toPrice(raw.precoAntigo),
      gtin,
      chaveProduto: gerarChaveProduto(titulo, { gtin, loja }),
      precoUnidade: calcularPrecoUnidade(titulo, preco),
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

  const aiMaxPorExecucao = aiDisponivel() ? getAiMaxPerRun() : 0;
  let aiReservados = 0;
  const reservarTituloIA = (): boolean => {
    if (aiReservados >= aiMaxPorExecucao) return false;
    aiReservados++;
    return true;
  };

  async function processItem(item: PreparedItem) {
    const {
      externalId,
      docId,
      titulo,
      tituloOriginal,
      preco,
      urlAfiliado,
      categoria,
      imagemUrl,
      loja,
      descricao,
      cupom,
      cupomValidade,
      expiraEm,
      precoAntigoInformado,
      gtin,
      chaveProduto,
      precoUnidade,
      hot,
      publishAt,
    } = item;

    try {
      const docRef = collection.doc(docId);
      const snap = existingSnapshots?.get(docId) ?? (await docRef.get());

      if (!snap.exists) {
        const publishDate = publishAt || now;
        const isScheduled = publishDate.getTime() > now.getTime();
        const slug = buildUniqueSlug(titulo, `${source}-${externalId}`);
        const precoAntigo = precoAntigoInformado > preco ? precoAntigoInformado : null;

        // IA opcional: só para ofertas novas, limitada por execução (AI_MAX_PER_RUN) e
        // por dia (config/aiUsage). Falha/timeout mantém o título limpo por regras.
        let tituloIA: string | null = null;
        if (reservarTituloIA()) {
          const gerado = await gerarTituloIA(titulo);
          if (gerado) {
            tituloIA = gerado;
            result.titulosIA++;
          }
        }
        const cache = camposTrust(
          {
            preco,
            precoAntigo,
            cupom,
            cupomStatus: cupom ? 'ativo' : undefined,
            cupomValidade,
            origem: source,
            hot: hot ?? true,
            dataCriacao: publishDate,
            primeiraVistaEm: now,
            precoHistorico: [{ preco, data: now }],
            likesCount: 0,
            comentarios: 0,
          },
          nowMs
        );
        await docRef.set({
          titulo,
          tituloOriginal,
          tituloIA,
          descricao: descricao || '<p>Oferta verificada pela nossa equipe.</p>',
          preco,
          precoAntigo,
          loja,
          imagemUrl,
          urlAfiliado,
          externalId,
          origem: source,
          slug,
          categoria: categoria.nome,
          categoriaSlug: categoria.slug,
          cupom,
          cupomValidade,
          expiraEm,
          gtin: gtin || null,
          chaveProduto: chaveProduto || null,
          precoUnidade: precoUnidade || null,
          ...(cupom
            ? {
                cupomStatus: 'ativo',
                cupomReportes: { funcionou: 0, naoFuncionou: 0 },
                cupomUltimaVerificacao: now,
              }
            : {}),
          dataCriacao: publishDate,
          primeiraVistaEm: now,
          ultimaSincronizacao: now,
          precoHistorico: [{ preco, data: now }],
          hot: hot ?? true,
          ativa: true,
          likes: [],
          likesCount: 0,
          comentarios: 0,
          ...cache,
        });
        result.novos++;
        if (isScheduled) result.agendadas++;
        registrarMudanca({
          id: docId,
          docId,
          titulo: tituloIA || titulo,
          preco,
          precoAnterior: null,
          precoAntigo,
          slug,
          categoriaSlug: categoria.slug,
          loja,
          imagemUrl,
          origem: source,
          novidade: true,
          precoCaiu: false,
        });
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

      const primeiraVistaEm =
        toTimestampField(existing.primeiraVistaEm) ||
        toTimestampField(existing.precoHistorico?.[0]?.data) ||
        toTimestampField(existing.dataCriacao) ||
        now;
      const cupomFinal = cupom ?? existing.cupom ?? null;
      const cupomMudou = Boolean(cupom) && cupom !== (existing.cupom || null);
      const cupomStatusFinal = cupomMudou ? 'ativo' : existing.cupomStatus;
      const cupomValidadeFinal = cupomMudou
        ? cupomValidade
        : cupomValidade ?? toTimestampField(existing.cupomValidade);
      const cupomReportesFinal = cupomMudou
        ? { funcionou: 0, naoFuncionou: 0 }
        : existing.cupomReportes;
      const expiraEmFinal = expiraEm ?? toTimestampField(existing.expiraEm);
      const expiradaFinal = Boolean(expiraEmFinal && expiraEmFinal.getTime() <= nowMs);
      const dataCriacaoFinal = precoCaiu ? now : toTimestampField(existing.dataCriacao) || now;
      const cache = camposTrust(
        {
          preco,
          precoAntigo,
          cupom: cupomFinal,
          cupomStatus: cupomStatusFinal,
          cupomValidade: cupomValidadeFinal,
          cupomReportes: cupomReportesFinal,
          lojaVerificada: Boolean(existing.lojaVerificada),
          origem: source,
          hot: existing.hot,
          dataCriacao: dataCriacaoFinal,
          primeiraVistaEm,
          precoHistorico: historicoAtual,
          likesCount: typeof existing.likesCount === 'number' ? existing.likesCount : Array.isArray(existing.likes) ? existing.likes.length : 0,
          comentarios: Number(existing.comentarios) || 0,
        },
        nowMs
      );

      const gtinFinal = gtin || extrairGtin(existing.gtin) || null;
      const chaveProdutoFinal =
        gerarChaveProduto(titulo, { gtin: gtinFinal, loja }) ||
        gerarChaveProduto(existing.titulo || '', { gtin: gtinFinal, loja: existing.loja || loja }) ||
        null;

      // Mantém o título de IA somente se o título bruto da fonte não mudou.
      const tituloIAAnterior =
        typeof existing.tituloIA === 'string' && existing.tituloIA.trim() ? existing.tituloIA.trim() : null;
      const tituloOriginalAnterior =
        typeof existing.tituloOriginal === 'string' && existing.tituloOriginal.trim()
          ? existing.tituloOriginal.replace(/\s+/g, ' ').trim()
          : null;
      const mesmoTituloBruto = tituloOriginalAnterior
        ? tituloOriginalAnterior === tituloOriginal
        : (existing.titulo || '') === tituloOriginal || (existing.titulo || '') === titulo;
      const tituloIAFinal = mesmoTituloBruto ? tituloIAAnterior : null;

      const updateData: Record<string, any> = {
        titulo,
        tituloOriginal,
        tituloIA: tituloIAFinal,
        descricao: descricao || existing.descricao || '<p>Oferta verificada pela nossa equipe.</p>',
        preco,
        precoAntigo,
        loja,
        imagemUrl,
        urlAfiliado,
        categoria: categoria.nome,
        categoriaSlug: categoria.slug,
        cupom: cupomFinal,
        cupomValidade: cupomValidadeFinal,
        expiraEm: expiraEmFinal,
        gtin: gtinFinal,
        chaveProduto: chaveProdutoFinal,
        precoUnidade: precoUnidade || null,
        ativa: !expiradaFinal,
        primeiraVistaEm,
        ultimaSincronizacao: now,
        origem: source,
        ...cache,
      };

      if (expiradaFinal) {
        updateData.desativadaEm = now;
        updateData.motivoDesativacao = 'expirada';
      } else if (existing.motivoDesativacao === 'expirada') {
        updateData.desativadaEm = FieldValue.delete();
        updateData.motivoDesativacao = FieldValue.delete();
      }

      if (cupomMudou) {
        // Cupom novo da loja: zera votos antigos e volta a ficar ativo.
        updateData.cupomReportes = cupomReportesFinal;
        updateData.cupomStatus = 'ativo';
        updateData.cupomUltimaVerificacao = now;
      }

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

      if (precoMudou) {
        registrarMudanca({
          id: docId,
          docId,
          titulo: tituloIAFinal || titulo,
          preco,
          precoAnterior: precoAnterior > 0 ? precoAnterior : null,
          precoAntigo,
          slug: existing.slug || buildUniqueSlug(titulo, `${source}-${externalId}`),
          categoriaSlug: categoria.slug,
          loja,
          imagemUrl,
          origem: source,
          novidade: false,
          precoCaiu,
        });
      }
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

  // Desativa ofertas expiradas (expiraEm <= agora) de qualquer fonte e, quando o sync
  // pede deactivateMissing, também as ausentes há mais que a janela de retenção.
  if (options.deactivateMissing) {
    try {
      const retentionMs = getOfferRetentionDays() * 24 * 60 * 60 * 1000;
      const snapshot = await collection.where('origem', '==', source).where('ativa', '==', true).get();
      const agoraMs = now.getTime();
      const toDeactivate: { ref: FirebaseFirestore.DocumentReference; motivo: 'expirada' | 'ausente' }[] = [];

      snapshot.docs.forEach((doc) => {
        const data = doc.data() || {};
        const expira = toTimestampField(data.expiraEm);
        if (expira && expira.getTime() <= agoraMs) {
          // Expiração vale mesmo para ofertas que ainda vieram na fonte.
          toDeactivate.push({ ref: doc.ref, motivo: 'expirada' });
          return;
        }
        if (seenIds.size === 0 || seenIds.has(doc.id)) return;
        const lastSeenMs = toMillis(data.ultimaSincronizacao) || toMillis(data.dataCriacao);

        // Mantém a oferta ativa por pelo menos 7 dias desde a última sincronização/criação.
        // Só desativa (remove da vitrine) quando passa da janela de retenção.
        if (!lastSeenMs || agoraMs - lastSeenMs > retentionMs) {
          toDeactivate.push({ ref: doc.ref, motivo: 'ausente' });
        } else {
          result.preservados++;
        }
      });

      for (let i = 0; i < toDeactivate.length; i += 400) {
        const batch = db.batch();
        for (const item of toDeactivate.slice(i, i + 400)) {
          batch.update(item.ref, {
            ativa: false,
            desativadaEm: now,
            motivoDesativacao: item.motivo,
          });
          result.desativados++;
        }
        await batch.commit();
      }
    } catch (error) {
      console.error(`[sync:${source}] Erro ao desativar ofertas expiradas/ausentes:`, error);
    }
  } else {
    // Fontes sem deactivateMissing ainda desativam ofertas expiradas explicitamente.
    try {
      const snapshot = await collection.where('origem', '==', source).where('ativa', '==', true).get();
      const agoraMs = now.getTime();
      const toDeactivate = snapshot.docs
        .filter((doc) => {
          const expira = toTimestampField((doc.data() || {}).expiraEm);
          return Boolean(expira && expira.getTime() <= agoraMs);
        })
        .map((doc) => doc.ref);
      for (let i = 0; i < toDeactivate.length; i += 400) {
        const batch = db.batch();
        for (const ref of toDeactivate.slice(i, i + 400)) {
          batch.update(ref, { ativa: false, desativadaEm: now, motivoDesativacao: 'expirada' });
          result.desativados++;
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
