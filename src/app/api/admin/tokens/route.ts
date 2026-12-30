import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { criarToken, listarTokens, revogarToken } from '@/lib/api-token-auth';

export const dynamic = 'force-dynamic';

/** Lista tokens da API (sem hash e sem o valor completo do token). */
export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const tokens = await listarTokens();
    return NextResponse.json({ tokens }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin/tokens] Erro ao listar tokens:', error);
    return NextResponse.json({ error: 'Erro ao listar tokens.' }, { status: 500 });
  }
}

/** Cria um token com escopo read. O valor completo só é retornado nesta resposta. */
export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  const nome = typeof body?.nome === 'string' ? body.nome.trim() : '';
  if (!nome) {
    return NextResponse.json({ error: 'Informe um nome para o token.' }, { status: 400 });
  }
  if (body?.escopo !== undefined && body.escopo !== 'read') {
    return NextResponse.json({ error: 'Escopo inválido. No MVP apenas "read" é suportado.' }, { status: 400 });
  }

  try {
    const resultado = await criarToken(nome, admin.email || null);
    return NextResponse.json(
      { token: resultado.token, item: resultado.item },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error: any) {
    console.error('[admin/tokens] Erro ao criar token:', error);
    const mensagem = error?.message === 'Informe um nome para o token.' ? error.message : 'Erro ao criar token.';
    return NextResponse.json({ error: mensagem }, { status: mensagem.startsWith('Informe') ? 400 : 500 });
  }
}

/** Revoga um token (ativo=false). Aceita ?id=... ou { "id": "..." } no corpo. */
export async function DELETE(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  const id = new URL(request.url).searchParams.get('id') || (typeof body?.id === 'string' ? body.id : '');
  if (!id.trim()) {
    return NextResponse.json({ error: 'ID do token não fornecido.' }, { status: 400 });
  }

  try {
    const revogado = await revogarToken(id);
    if (!revogado) {
      return NextResponse.json({ error: 'Token não encontrado.' }, { status: 404 });
    }
    return NextResponse.json({ ok: true, id: id.trim() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[admin/tokens] Erro ao revogar token:', error);
    return NextResponse.json({ error: 'Erro ao revogar token.' }, { status: 500 });
  }
}
