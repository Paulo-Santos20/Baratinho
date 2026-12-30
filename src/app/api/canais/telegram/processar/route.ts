import { NextResponse } from 'next/server';
import { isAuthorizedSyncRequest, unauthorizedCronResponse } from '@/lib/admin-auth';
import { processarFilaTelegram } from '@/lib/canal-queue';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;
export const maxDuration = 60;

/**
 * Processa a fila drip do canal Telegram.
 * Auth: CRON_SECRET (GitHub Actions/cron) ou admin autenticado (painel).
 * Retorna { enviados, simulados, ignorado, motivo, restantesHoje, proximaJanela }.
 */
export async function GET(request: Request) {
  if (!(await isAuthorizedSyncRequest(request))) return unauthorizedCronResponse();
  try {
    const resultado = await processarFilaTelegram();
    return NextResponse.json(resultado, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[telegram] Erro ao processar fila:', error);
    return NextResponse.json({ error: 'Falha ao processar a fila do Telegram.' }, { status: 500 });
  }
}
