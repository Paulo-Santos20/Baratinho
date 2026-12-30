import { NextResponse } from 'next/server';
import { verifyUser } from '@/lib/admin-auth';
import {
  AlertaError,
  atualizarAlerta,
  criarAlerta,
  listarAlertas,
  removerAlerta,
} from '@/lib/alerts';

export const dynamic = 'force-dynamic';

function respostaErro(error: unknown) {
  if (error instanceof AlertaError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Erro em /api/alertas:', error);
  return NextResponse.json({ error: 'Erro ao processar alerta.' }, { status: 500 });
}

// GET: lista os alertas do usuário autenticado
export async function GET(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const alertas = await listarAlertas(user.uid);
    return NextResponse.json({ alertas });
  } catch (error) {
    return respostaErro(error);
  }
}

// POST: cria (ou atualiza) um alerta de produto ou de busca
export async function POST(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    const resultado = await criarAlerta(user.uid, {
      tipo: body?.tipo,
      ofertaId: body?.ofertaId,
      termo: body?.termo,
      precoAlvo: body?.precoAlvo,
    });
    return NextResponse.json({ success: true, ...resultado }, { status: 201 });
  } catch (error) {
    return respostaErro(error);
  }
}

// PATCH: pausa/retoma ou altera o preço-alvo
export async function PATCH(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === 'string' ? body.id : '';
    const alerta = await atualizarAlerta(user.uid, id, {
      ativo: body?.ativo,
      precoAlvo: body?.precoAlvo,
    });
    return NextResponse.json({ success: true, alerta });
  } catch (error) {
    return respostaErro(error);
  }
}

// DELETE: remove um alerta
export async function DELETE(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id') || '';
    await removerAlerta(user.uid, id);
    return NextResponse.json({ success: true });
  } catch (error) {
    return respostaErro(error);
  }
}
