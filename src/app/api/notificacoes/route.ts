import { NextResponse } from 'next/server';
import { verifyUser } from '@/lib/admin-auth';
import { listarNotificacoes, marcarLidas } from '@/lib/alerts';

export const dynamic = 'force-dynamic';

// GET: últimas 50 notificações + contador de não lidas
export async function GET(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const { searchParams } = new URL(request.url);
    const apenasNaoLidas = searchParams.get('unread') === '1';
    const { naoLidas, notificacoes } = await listarNotificacoes(user.uid);
    return NextResponse.json({
      naoLidas,
      notificacoes: apenasNaoLidas ? notificacoes.filter((n) => !n.lida) : notificacoes,
    });
  } catch (error) {
    console.error('Erro ao listar notificações:', error);
    return NextResponse.json({ error: 'Erro ao carregar notificações.' }, { status: 500 });
  }
}

// POST: marca uma notificação ({ id }) ou todas ({ todas: true }) como lidas
export async function POST(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });
  try {
    const body = await request.json().catch(() => ({}));
    const todas = Boolean(body?.todas);
    const id = typeof body?.id === 'string' ? body.id : undefined;
    if (!todas && !id) {
      return NextResponse.json({ error: 'Informe o id ou todas: true.' }, { status: 400 });
    }
    const alteradas = await marcarLidas(user.uid, todas ? undefined : id);
    return NextResponse.json({ success: true, alteradas });
  } catch (error) {
    console.error('Erro ao marcar notificações como lidas:', error);
    return NextResponse.json({ error: 'Erro ao atualizar notificações.' }, { status: 500 });
  }
}
