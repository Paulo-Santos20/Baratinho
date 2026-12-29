import { NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyUser } from '@/lib/admin-auth';

function serializeDate(v: any) {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  return v;
}

// GET: ofertas salvas pelo usuário autenticado
export async function GET(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const snapshot = await getAdminDb()
      .collection('ofertas')
      .where('likes', 'array-contains', user.uid)
      .limit(200)
      .get();

    const ofertas = snapshot.docs
      .map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
          dataCriacao: serializeDate(data.dataCriacao),
          precoHistorico: Array.isArray(data.precoHistorico)
            ? data.precoHistorico.map((h: any) => ({ preco: h.preco, data: serializeDate(h.data) }))
            : [],
        };
      })
      .sort((a: any, b: any) => new Date(b.dataCriacao || 0).getTime() - new Date(a.dataCriacao || 0).getTime());

    return NextResponse.json({ ofertas });
  } catch (error) {
    console.error('Erro ao buscar favoritos:', error);
    return NextResponse.json({ error: 'Erro ao buscar favoritos.' }, { status: 500 });
  }
}

// POST: salva oferta nos favoritos
export async function POST(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const { dealId } = await request.json();
    if (!dealId || typeof dealId !== 'string') {
      return NextResponse.json({ error: 'dealId obrigatório.' }, { status: 400 });
    }

    const ref = getAdminDb().collection('ofertas').doc(dealId);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });

    const data = snap.data() || {};
    const likes: string[] = Array.isArray(data.likes) ? data.likes : [];
    if (likes.includes(user.uid)) {
      return NextResponse.json({ liked: true, likesCount: likes.length });
    }

    await ref.update({
      likes: FieldValue.arrayUnion(user.uid),
      likesCount:
        typeof data.likesCount === 'number' ? FieldValue.increment(1) : likes.length + 1,
    });
    return NextResponse.json({ liked: true, likesCount: likes.length + 1 });
  } catch (error) {
    console.error('Erro ao salvar favorito:', error);
    return NextResponse.json({ error: 'Erro ao salvar favorito.' }, { status: 500 });
  }
}

// DELETE: remove oferta dos favoritos
export async function DELETE(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const { searchParams } = new URL(request.url);
    const dealId = searchParams.get('dealId');
    if (!dealId) return NextResponse.json({ error: 'dealId obrigatório.' }, { status: 400 });

    const ref = getAdminDb().collection('ofertas').doc(dealId);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });

    const data = snap.data() || {};
    const likes: string[] = Array.isArray(data.likes) ? data.likes : [];
    if (!likes.includes(user.uid)) {
      return NextResponse.json({ liked: false, likesCount: likes.length });
    }

    await ref.update({
      likes: FieldValue.arrayRemove(user.uid),
      likesCount:
        typeof data.likesCount === 'number'
          ? FieldValue.increment(-1)
          : Math.max(0, likes.length - 1),
    });
    return NextResponse.json({ liked: false, likesCount: Math.max(0, likes.length - 1) });
  } catch (error) {
    console.error('Erro ao remover favorito:', error);
    return NextResponse.json({ error: 'Erro ao remover favorito.' }, { status: 500 });
  }
}
