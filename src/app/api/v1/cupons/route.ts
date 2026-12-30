import { NextResponse } from 'next/server';
import { autenticarTokenApi } from '@/lib/api-token-auth';
import { listarCuponsPublicos } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/v1/cupons?loja= */
export async function GET(request: Request) {
  const auth = await autenticarTokenApi(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const resultado = await listarCuponsPublicos(searchParams.get('loja'));
    return NextResponse.json(resultado, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[api/v1/cupons] Erro ao listar cupons:', error);
    return NextResponse.json({ error: 'Não foi possível listar os cupons.' }, { status: 500 });
  }
}
