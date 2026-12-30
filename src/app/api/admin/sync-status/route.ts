import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/admin-auth';
import { calcularFrescor, listarStatus } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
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
      ...status,
      frescor: calcularFrescor(status, agoraMs),
      proximoPermitidoEm:
        status.bloqueadoAte && new Date(status.bloqueadoAte).getTime() > agoraMs
          ? status.bloqueadoAte
          : null,
    }));

    const ultimaExecucao =
      statusList
        .filter((status) => status.ultimaExecucao)
        .sort(
          (a, b) =>
            new Date(b.ultimaExecucao as string).getTime() -
            new Date(a.ultimaExecucao as string).getTime()
        )[0] || null;

    return NextResponse.json({
      agora: agora.toISOString(),
      fontes,
      contagens: {
        publicadas: publicadasSnap.data().count,
        agendadas: agendadasSnap.data().count,
        total: totalSnap.data().count,
      },
      ultimaExecucao,
    });
  } catch (error) {
    console.error('[admin/sync-status] Erro ao carregar status:', error);
    return NextResponse.json({ error: 'Erro ao carregar o status do sync.' }, { status: 500 });
  }
}
