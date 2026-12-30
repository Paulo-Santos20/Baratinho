import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { getAdminDb } from '@/lib/firebase-admin';
import { calcularFrescor, listarStatus } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const HEARTBEAT_REVALIDATE_SECONDS = 300;

// Evita que monitoramentos públicos consumam leituras do Firestore a cada requisição.
const getSaudeCache = unstable_cache(
  async () => {
    const agora = new Date();
    const agoraMs = agora.getTime();
    const db = getAdminDb();

    const [statusList, publicadasSnap, agendadasSnap, totalSnap] = await Promise.all([
      listarStatus(),
      db.collection('ofertas').where('dataCriacao', '<=', agora).count().get(),
      db.collection('ofertas').where('dataCriacao', '>', agora).count().get(),
      db.collection('ofertas').count().get(),
    ]);

    const fontes = statusList.map((status) => ({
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

/** Saúde pública do sync: nunca expõe segredos ou mensagens de erro completas. */
export async function GET() {
  try {
    const saude = await getSaudeCache();
    const commit = (process.env.VERCEL_GIT_COMMIT_SHA || '').trim().slice(0, 7) || null;

    return NextResponse.json(
      { ...saude, commit },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[health] Erro ao consultar saúde do sync:', error);
    return NextResponse.json(
      { ok: false, error: 'Não foi possível consultar a saúde do sistema.' },
      { status: 500 }
    );
  }
}
