import { getAdminDb } from './firebase-admin';
import { toMillisSeguro } from './price-trust';

export const SYNC_SOURCES = ['awin', 'lomadee', 'admitad', 'mercadolivre', 'shopee'] as const;
export type SyncSource = (typeof SYNC_SOURCES)[number];

const HORA_MS = 3_600_000;
const MINUTO_MS = 60_000;

/** Bloqueio/429/403: 1h → 2h → 4h → 8h → 12h. */
export const BACKOFF_BLOQUEIO_MS = [1, 2, 4, 8, 12].map((horas) => horas * HORA_MS);
/** Falha genérica: 15min → 30min → 1h → 2h → 4h. */
export const BACKOFF_FALHA_MS = [15 * MINUTO_MS, 30 * MINUTO_MS, 1 * HORA_MS, 2 * HORA_MS, 4 * HORA_MS];

export const SYNC_STALE_HOURS_PADRAO = 26;
export const SYNC_SEVERE_HOURS_PADRAO = 36;

export type FrescorSync = 'ok' | 'atrasado' | 'critico' | 'sem_execucao';

export interface SyncResultadoResumo {
  em: string | null;
  ok: boolean;
  duracaoMs: number;
  resumo: string | null;
  erro: string | null;
  bloqueado: boolean;
}

export interface SyncStatus {
  fonte: string;
  ultimaExecucao: string | null;
  ultimoSucesso: string | null;
  ultimaFalha: string | null;
  falhasConsecutivas: number;
  bloqueado: boolean;
  bloqueadoAte: string | null;
  ultimoErro: string | null;
  duracaoMs: number | null;
  ultimosResultados: SyncResultadoResumo[];
}

function getSyncStaleHours(): number {
  const n = Number(process.env.SYNC_STALE_HOURS);
  return Number.isFinite(n) && n > 0 ? n : SYNC_STALE_HOURS_PADRAO;
}

function getSyncSevereHours(): number {
  const n = Number(process.env.SYNC_SEVERE_HOURS);
  return Number.isFinite(n) && n > 0 ? n : SYNC_SEVERE_HOURS_PADRAO;
}

function paraIso(valor: unknown): string | null {
  const ms = toMillisSeguro(valor);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

function normalizarResultado(raw: any): SyncResultadoResumo {
  return {
    em: paraIso(raw?.em),
    ok: Boolean(raw?.ok),
    duracaoMs: Math.max(0, Math.round(Number(raw?.duracaoMs) || 0)),
    resumo: typeof raw?.resumo === 'string' ? raw.resumo : null,
    erro: typeof raw?.erro === 'string' ? raw.erro : null,
    bloqueado: Boolean(raw?.bloqueado),
  };
}

function normalizarStatus(fonte: string, data: Record<string, any> = {}): SyncStatus {
  const ultimos = Array.isArray(data.ultimosResultados)
    ? data.ultimosResultados.slice(-10).map(normalizarResultado)
    : [];
  const duracao = Number(data.duracaoMs);
  return {
    fonte,
    ultimaExecucao: paraIso(data.ultimaExecucao),
    ultimoSucesso: paraIso(data.ultimoSucesso),
    ultimaFalha: paraIso(data.ultimaFalha),
    falhasConsecutivas: Math.max(0, Number(data.falhasConsecutivas) || 0),
    bloqueado: Boolean(data.bloqueado),
    bloqueadoAte: paraIso(data.bloqueadoAte),
    ultimoErro: typeof data.ultimoErro === 'string' ? data.ultimoErro : null,
    duracaoMs: Number.isFinite(duracao) && duracao >= 0 ? Math.round(duracao) : null,
    ultimosResultados: ultimos,
  };
}

export function ehStatusBloqueio(status?: number | null): boolean {
  return status === 429 || status === 403;
}

export async function lerStatus(source: string): Promise<SyncStatus | null> {
  const snap = await getAdminDb().collection('syncStatus').doc(source).get();
  if (!snap.exists) return null;
  return normalizarStatus(source, (snap.data() || {}) as Record<string, any>);
}

export async function listarStatus(): Promise<SyncStatus[]> {
  const snap = await getAdminDb().collection('syncStatus').limit(50).get();
  const porFonte = new Map<string, SyncStatus>();
  for (const doc of snap.docs) {
    porFonte.set(doc.id, normalizarStatus(doc.id, (doc.data() || {}) as Record<string, any>));
  }
  const fontes = Array.from(new Set<string>([...SYNC_SOURCES, ...porFonte.keys()]));
  return fontes.map((fonte) => porFonte.get(fonte) || normalizarStatus(fonte, {}));
}

export interface GateSync {
  permitido: boolean;
  motivo?: string;
  bloqueadoAte?: string | null;
  proximaTentativaEm?: string | null;
}

/** Calcula o backoff exponencial (em ms) para a n-ésima falha consecutiva. */
export function calcularBackoffMs(falhasConsecutivas: number, bloqueado: boolean): number {
  const falhas = Math.max(1, Math.floor(Number(falhasConsecutivas) || 1));
  const tabela = bloqueado ? BACKOFF_BLOQUEIO_MS : BACKOFF_FALHA_MS;
  return tabela[Math.min(falhas - 1, tabela.length - 1)];
}

/** Avalia se um status permite executar o sync agora. */
export function avaliarGate(
  status: SyncStatus | null,
  agora: number = Date.now(),
  opts: { force?: boolean } = {}
): GateSync {
  if (opts.force) return { permitido: true };
  if (!status || !status.bloqueado) return { permitido: true };

  const bloqueadoAteMs = toMillisSeguro(status.bloqueadoAte);
  if (bloqueadoAteMs === 0 || bloqueadoAteMs > agora) {
    return {
      permitido: false,
      motivo: status.ultimoErro || 'Sincronização bloqueada após falhas consecutivas.',
      bloqueadoAte: status.bloqueadoAte,
      proximaTentativaEm: status.bloqueadoAte,
    };
  }
  // O prazo de bloqueio já passou: libera uma nova tentativa.
  return { permitido: true };
}

/**
 * Verifica se a fonte pode rodar agora. O bloqueio é ignorado quando `force`
 * é verdadeiro (admin autenticado ou chamada manual com force=1).
 */
export async function verificarGate(source: string, opts: { force?: boolean } = {}): Promise<GateSync> {
  if (opts.force) return { permitido: true };
  let status: SyncStatus | null;
  try {
    status = await lerStatus(source);
  } catch (error) {
    console.error('[sync-status] Falha ao ler status, liberando execução:', error);
    return { permitido: true };
  }
  return avaliarGate(status, Date.now(), opts);
}

export interface DadosExecucaoSync {
  ok: boolean;
  duracaoMs: number;
  resultado?: string | null;
  erro?: string | null;
  bloqueado?: boolean;
}

/** Registra o resultado de uma execução em syncStatus/{source} (nunca lança). */
export async function registrarExecucao(source: string, dados: DadosExecucaoSync): Promise<SyncStatus | null> {
  try {
    const db = getAdminDb();
    const ref = db.collection('syncStatus').doc(source);
    const snap = await ref.get();
    const anterior = snap.exists
      ? normalizarStatus(source, (snap.data() || {}) as Record<string, any>)
      : normalizarStatus(source, {});
    const agora = new Date();
    const agoraMs = agora.getTime();
    const duracaoMs = Math.max(0, Math.round(Number(dados.duracaoMs) || 0));
    const erro = dados.erro ? String(dados.erro).slice(0, 500) : null;
    const resumo = dados.resultado ? String(dados.resultado).slice(0, 300) : null;
    const entrada: SyncResultadoResumo = {
      em: agora.toISOString(),
      ok: Boolean(dados.ok),
      duracaoMs,
      resumo,
      erro,
      bloqueado: Boolean(dados.bloqueado),
    };
    const ultimosResultados = [...anterior.ultimosResultados, entrada].slice(-10);

    let update: Record<string, any>;
    if (dados.ok) {
      update = {
        ultimaExecucao: agora,
        ultimoSucesso: agora,
        falhasConsecutivas: 0,
        bloqueado: false,
        bloqueadoAte: null,
        ultimoErro: null,
        duracaoMs,
        ultimosResultados,
      };
    } else {
      const falhas = (Number(anterior.falhasConsecutivas) || 0) + 1;
      const bloqueado = Boolean(dados.bloqueado);
      const esperaMs = calcularBackoffMs(falhas, bloqueado);
      update = {
        ultimaExecucao: agora,
        ultimaFalha: agora,
        falhasConsecutivas: falhas,
        bloqueado,
        bloqueadoAte: new Date(agoraMs + esperaMs),
        ultimoErro: erro || 'Falha na sincronização.',
        duracaoMs,
        ultimosResultados,
      };
    }
    update.fonte = source;

    await ref.set(update, { merge: true });
    return normalizarStatus(source, { ...anterior, ...update });
  } catch (error) {
    console.error('[sync-status] Erro ao registrar execução de', source, error);
    return null;
  }
}

/** Frescor adaptado ao cron diário: ok até 26h, atrasado até 36h, crítico depois. */
export function calcularFrescor(status: SyncStatus | null | undefined, agora: number = Date.now()): FrescorSync {
  const ultimoSucessoMs = toMillisSeguro(status?.ultimoSucesso);
  if (!ultimoSucessoMs) return 'sem_execucao';
  const horas = Math.max(0, (agora - ultimoSucessoMs) / HORA_MS);
  const stale = getSyncStaleHours();
  const severe = Math.max(stale, getSyncSevereHours());
  if (horas <= stale) return 'ok';
  if (horas <= severe) return 'atrasado';
  return 'critico';
}
