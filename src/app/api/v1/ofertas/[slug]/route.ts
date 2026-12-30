import { NextResponse } from 'next/server';
import { autenticarTokenApi } from '@/lib/api-token-auth';
import { obterOfertaPublica } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** GET /api/v1/ofertas/[slug] */
export async function GET(request: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await autenticarTokenApi(request);
  if (!auth.ok) return auth.response;

  try {
    const { slug } = await context.params;
    const resultado = await obterOfertaPublica(slug);
    if (!resultado) {
      return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });
    }
    return NextResponse.json(resultado, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[api/v1/ofertas/[slug]] Erro ao obter oferta:', error);
    return NextResponse.json({ error: 'Não foi possível obter a oferta.' }, { status: 500 });
  }
}
