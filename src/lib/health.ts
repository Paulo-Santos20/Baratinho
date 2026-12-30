import 'server-only';
import { unstable_cache } from 'next/cache';
import { getAdminDb } from './firebase-admin';
import { calcularFrescor, listarStatus } from './sync-status';

const HEARTBEAT_REVALIDATE_SECONDS = 300;

export interface FonteSaudePublica {
  fonte: string;
  status: 'ok' | 'atrasado' | 'critico' | 'sem_execucao';
  ultimaExecucao: string | null;
  ultimoSucesso: string | null;
  falhasConsecutivas: number;
  bloqueado: boolean;
  bloqueadoAte: string | null;
}

export interface SaudeSistema {
  ok: boolean;
  agora: string;
  fontes: FonteSaudePublica[];
  ofertas: {
    publicadas: number;
    agendadas: number;
    total: number;
  };
}

// Evita que monitoramentos públicos consumam leituras do Firestore a cada requisição.
export const getSaudeSistema = unstable_cache(
  async (): Promise<SaudeSistema> => {
    const agora = new Date();
    const agoraMs = agora.getTime();
    const db = getAdminDb();

    const [statusList, publicadasSnap, agendadasSnap, totalSnap] = await Promise.all([
      listarStatus(),
      db.collection('ofertas').where('dataCriacao', '<=', agora).count().get(),
      db.collection('ofertas').where('dataCriacao', '>', agora).count().get(),
      db.collection('ofertas').count().get(),
    ]);

    const fontes: FonteSaudePublica[] = statusList.map((status) => ({
      fonte: status.fonte,
      status: calcularFrescor(status, agoraMs),
      ultimaExecucao: status.ultimaExecucao,
      ultimoSucesso: status.ultimoSucesso,
      falhasConsecutivas: status.falhasConsecutivas,
      bloqueado: status.bloqueado,
      bloqueadoAte: status.bloqueadoAte,
    }));

    return {
      ok: !fontes.some((fonte) => fonte.status === 'critico'),
      agora: agora.toISOString(),
      fontes,
      ofertas: {
        publicadas: publicadasSnap.data().count,
        agendadas: agendadasSnap.data().count,
        total: totalSnap.data().count,
      },
    };
  },
  ['saude-sync-v1'],
  { revalidate: HEARTBEAT_REVALIDATE_SECONDS, tags: ['saude-sync'] }
);

export function getCommitAtual(): string | null {
  return (process.env.VERCEL_GIT_COMMIT_SHA || '').trim().slice(0, 7) || null;
}
