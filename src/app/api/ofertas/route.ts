import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/admin-auth';
import { buildUniqueSlug } from '@/lib/slug';
import { normalizeCategory } from '@/lib/categories';
import { sanitizeHtml } from '@/lib/sanitize';

function isValidHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function toNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

function serializeOffer(doc: FirebaseFirestore.QueryDocumentSnapshot | FirebaseFirestore.DocumentSnapshot) {
  const data = doc.data() || {};
  const serializeDate = (v: any) => {
    if (!v) return null;
    if (typeof v.toDate === 'function') return v.toDate().toISOString();
    if (v instanceof Date) return v.toISOString();
    return v;
  };
  return {
    id: doc.id,
    ...data,
    dataCriacao: serializeDate(data.dataCriacao),
    ultimaSincronizacao: serializeDate(data.ultimaSincronizacao),
    precoHistorico: Array.isArray(data.precoHistorico)
      ? data.precoHistorico.map((h: any) => ({ preco: h.preco, data: serializeDate(h.data) }))
      : [],
  };
}

// GET: lista ofertas para o painel admin (protegido)
export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const snapshot = await getAdminDb().collection('ofertas').orderBy('dataCriacao', 'desc').limit(1000).get();
    return NextResponse.json(snapshot.docs.map(serializeOffer));
  } catch (error) {
    console.error('Erro ao buscar ofertas:', error);
    return NextResponse.json({ error: 'Erro ao carregar os dados.' }, { status: 500 });
  }
}

// POST: cria oferta manual (protegido)
export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const data = await request.json();
    const titulo = typeof data.titulo === 'string' ? data.titulo.trim().slice(0, 200) : '';
    const preco = toNumber(data.preco);
    const precoAntigo = toNumber(data.precoAntigo);

    if (!titulo || !Number.isFinite(preco) || preco <= 0) {
      return NextResponse.json({ error: 'Título e preço válido são obrigatórios.' }, { status: 400 });
    }
    if (!isValidHttpUrl(data.urlAfiliado)) {
      return NextResponse.json({ error: 'URL de afiliado inválida (use http ou https).' }, { status: 400 });
    }
    if (data.imagemUrl && !isValidHttpUrl(data.imagemUrl)) {
      return NextResponse.json({ error: 'URL da imagem inválida (use http ou https).' }, { status: 400 });
    }

    const slug = buildUniqueSlug(titulo);
    const categoria = normalizeCategory(data.categoria);
    const now = new Date();

    const novaOferta = {
      titulo,
      descricao: sanitizeHtml(data.descricao) || '<p>Oferta adicionada manualmente.</p>',
      preco,
      precoAntigo: Number.isFinite(precoAntigo) && precoAntigo > preco ? precoAntigo : null,
      loja: (data.loja || 'Loja Parceira').toString().trim().slice(0, 80),
      imagemUrl: data.imagemUrl || 'https://placehold.co/800x800?text=Sem+Imagem',
      urlAfiliado: data.urlAfiliado.trim(),
      cupom: data.cupom ? String(data.cupom).trim().slice(0, 60) : null,
      categoria: categoria.nome,
      categoriaSlug: categoria.slug,
      slug,
      externalId: `manual-${Date.now()}`,
      origem: 'manual',
      dataCriacao: now,
      ultimaSincronizacao: now,
      precoHistorico: [{ preco, data: now }],
      hot: data.hot !== false,
      ativa: true,
      likes: [],
      likesCount: 0,
      comentarios: 0,
    };

    const docRef = await getAdminDb().collection('ofertas').add(novaOferta);
    return NextResponse.json({ success: true, id: docRef.id, slug });
  } catch (error) {
    console.error('Erro ao salvar oferta:', error);
    return NextResponse.json({ error: 'Erro ao salvar.' }, { status: 500 });
  }
}

// PATCH: edita oferta existente (protegido)
export async function PATCH(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const data = await request.json();
    const id = typeof data.id === 'string' ? data.id : '';
    if (!id) return NextResponse.json({ error: 'ID não fornecido.' }, { status: 400 });

    const db = getAdminDb();
    const ref = db.collection('ofertas').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });

    const update: Record<string, any> = {};
    if (typeof data.titulo === 'string' && data.titulo.trim()) update.titulo = data.titulo.trim().slice(0, 200);
    if (data.descricao !== undefined) update.descricao = sanitizeHtml(data.descricao);
    if (data.preco !== undefined) {
      const preco = toNumber(data.preco);
      if (!Number.isFinite(preco) || preco <= 0) {
        return NextResponse.json({ error: 'Preço inválido.' }, { status: 400 });
      }
      update.preco = preco;
    }
    if (data.precoAntigo !== undefined) {
      const precoAntigo = toNumber(data.precoAntigo);
      update.precoAntigo = Number.isFinite(precoAntigo) ? precoAntigo : null;
    }
    if (data.loja !== undefined) update.loja = String(data.loja || 'Loja Parceira').trim().slice(0, 80);
    if (data.cupom !== undefined) update.cupom = data.cupom ? String(data.cupom).trim().slice(0, 60) : null;
    if (data.categoria !== undefined) {
      const categoria = normalizeCategory(data.categoria);
      update.categoria = categoria.nome;
      update.categoriaSlug = categoria.slug;
    }
    if (data.imagemUrl !== undefined) {
      if (data.imagemUrl && !isValidHttpUrl(data.imagemUrl)) {
        return NextResponse.json({ error: 'URL da imagem inválida.' }, { status: 400 });
      }
      update.imagemUrl = data.imagemUrl || 'https://placehold.co/800x800?text=Sem+Imagem';
    }
    if (data.urlAfiliado !== undefined) {
      if (!isValidHttpUrl(data.urlAfiliado)) {
        return NextResponse.json({ error: 'URL de afiliado inválida.' }, { status: 400 });
      }
      update.urlAfiliado = data.urlAfiliado.trim();
    }
    if (data.ativa !== undefined) update.ativa = Boolean(data.ativa);
    if (data.hot !== undefined) update.hot = Boolean(data.hot);

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nenhum campo para atualizar.' }, { status: 400 });
    }

    update.dataAtualizacao = new Date();
    await ref.update(update);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao editar oferta:', error);
    return NextResponse.json({ error: 'Erro ao editar.' }, { status: 500 });
  }
}

// DELETE: apaga oferta (protegido)
export async function DELETE(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'ID não fornecido.' }, { status: 400 });

    await getAdminDb().collection('ofertas').doc(id).delete();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Erro ao deletar oferta:', error);
    return NextResponse.json({ error: 'Erro ao deletar.' }, { status: 500 });
  }
}
