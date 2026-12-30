import { NextResponse } from 'next/server';
import { autenticarTokenApi } from '@/lib/api-token-auth';
import { obterStatusPublico } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/v1/status */
export async function GET(request: Request) {
  const auth = await autenticarTokenApi(request);
  if (!auth.ok) return auth.response;

  try {
    const status = await obterStatusPublico();
    return NextResponse.json(
      { api: 'v1', ...status },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[api/v1/status] Erro ao obter status:', error);
    return NextResponse.json({ error: 'Não foi possível obter o status.' }, { status: 500 });
  }
}
