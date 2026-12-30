import { NextResponse } from 'next/server';
import { isAuthorizedSyncRequest, unauthorizedCronResponse } from '@/lib/admin-auth';
import { registrarExecucao, verificarGate } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';

/**
 * Integração Shopee desativada temporariamente.
 * A rota antes usava dados fictícios (mock) que podiam ser inseridos em produção.
 * Configure a API oficial/afiliados da Shopee e implemente o mapeamento usando `syncOffers('shopee', ...)`.
 */
export async function GET(request: Request) {
  if (!(await isAuthorizedSyncRequest(request))) return unauthorizedCronResponse();

  const force = new URL(request.url).searchParams.get('force') === '1';
  const gate = await verificarGate('shopee', { force });
  if (!gate.permitido) {
    return NextResponse.json({
      ignorado: true,
      motivo: gate.motivo,
      bloqueadoAte: gate.bloqueadoAte,
      proximaTentativaEm: gate.proximaTentativaEm,
    });
  }

  const mensagem =
    'Configure as credenciais oficiais da Shopee e implemente o mapeamento dos produtos antes de ativar esta rota.';
  await registrarExecucao('shopee', {
    ok: false,
    duracaoMs: 0,
    erro: 'Integração Shopee não configurada.',
    bloqueado: false,
  });

  return NextResponse.json(
    {
      error: 'Integração Shopee não configurada.',
      detalhe: mensagem,
    },
    { status: 501 }
  );
}
