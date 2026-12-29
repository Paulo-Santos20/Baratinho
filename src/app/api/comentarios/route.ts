import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyUser, isAdminEmail } from '@/lib/admin-auth';

const MAX_LENGTH = 1000;

// POST: cria comentário na subcoleção ofertas/{dealId}/comentarios
export async function POST(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const { dealId, texto } = await request.json();
    const cleanText = typeof texto === 'string' ? texto.trim() : '';

    if (!dealId || typeof dealId !== 'string') {
      return NextResponse.json({ error: 'dealId obrigatório.' }, { status: 400 });
    }
    if (cleanText.length < 2 || cleanText.length > MAX_LENGTH) {
      return NextResponse.json(
        { error: `O comentário deve ter entre 2 e ${MAX_LENGTH} caracteres.` },
        { status: 400 }
      );
    }

    const db = getAdminDb();
    const dealRef = db.collection('ofertas').doc(dealId);
    const dealSnap = await dealRef.get();
    if (!dealSnap.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });

    const ref = await dealRef.collection('comentarios').add({
      texto: cleanText,
      usuarioId: user.uid,
      usuarioNome: user.name || 'Usuário',
      usuarioFoto: user.picture || '',
      dataCriacao: new Date(),
    });

    await dealRef.update({ comentarios: FieldValue.increment(1) });
    return NextResponse.json({ success: true, id: ref.id });
  } catch (error) {
    console.error('Erro ao publicar comentário:', error);
    return NextResponse.json({ error: 'Erro ao publicar comentário.' }, { status: 500 });
  }
}

// DELETE: remove comentário do próprio autor (ou admin)
export async function DELETE(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const { searchParams } = new URL(request.url);
    const dealId = searchParams.get('dealId');
    const commentId = searchParams.get('commentId');
    if (!dealId || !commentId) {
      return NextResponse.json({ error: 'dealId e commentId obrigatórios.' }, { status: 400 });
    }

    const db = getAdminDb();
    const dealRef = db.collection('ofertas').doc(dealId);
    const commentRef = dealRef.collection('comentarios').doc(commentId);
    const snap = await commentRef.get();
    if (!snap.exists) return NextResponse.json({ error: 'Comentário não encontrado.' }, { status: 404 });

    if (snap.data()?.usuarioId !== user.uid && !isAdminEmail(user.email)) {
      return NextResponse.json({ error: 'Sem permissão.' }, { status: 403 });
    }

    await commentRef.delete();
    const dealSnap = await dealRef.get();
    const current = Number(dealSnap.data()?.comentarios) || 0;
    await dealRef.update({ comentarios: Math.max(0, current - 1) });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao remover comentário:', error);
    return NextResponse.json({ error: 'Erro ao remover comentário.' }, { status: 500 });
  }
}
