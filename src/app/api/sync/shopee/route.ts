import { NextResponse } from 'next/server';
import { isAuthorizedCron, unauthorizedCronResponse } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

/**
 * Integração Shopee desativada temporariamente.
 * A rota antes usava dados fictícios (mock) que podiam ser inseridos em produção.
 * Configure a API oficial/afiliados da Shopee e implemente o mapeamento usando `syncOffers('shopee', ...)`.
 */
export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return unauthorizedCronResponse();

  return NextResponse.json(
    {
      error: 'Integração Shopee não configurada.',
      detalhe:
        'Configure as credenciais oficiais da Shopee e implemente o mapeamento dos produtos antes de ativar esta rota.',
    },
    { status: 501 }
  );
}
