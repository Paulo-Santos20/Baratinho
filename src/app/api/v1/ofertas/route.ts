import { NextResponse } from 'next/server';
import { autenticarTokenApi } from '@/lib/api-token-auth';
import { buscarOfertasPublicas } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/v1/ofertas?q=&categoria=&loja=&ordem=&limite=&pagina= */
export async function GET(request: Request) {
  const auth = await autenticarTokenApi(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const resultado = await buscarOfertasPublicas({
      q: searchParams.get('q'),
      categoria: searchParams.get('categoria'),
      loja: searchParams.get('loja'),
      ordem: searchParams.get('ordem'),
      limite: searchParams.get('limite'),
      pagina: searchParams.get('pagina'),
    });
    return NextResponse.json(resultado, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[api/v1/ofertas] Erro ao buscar ofertas:', error);
    return NextResponse.json({ error: 'Não foi possível buscar as ofertas.' }, { status: 500 });
  }
}
