import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { requireAdmin } from '@/lib/admin-auth';
import { buildUniqueSlug } from '@/lib/slug';
import { normalizeCategory } from '@/lib/categories';
import { sanitizeHtml } from '@/lib/sanitize';
import { avaliarTrust } from '@/lib/price-trust';
import { processarAlertas } from '@/lib/alerts';
import { calcularPrecoUnidade, extrairGtin, gerarChaveProduto } from '@/lib/product-match';
import { limparTitulo } from '@/lib/title-clean';
import { aiDisponivel, gerarTituloIA } from '@/lib/ai';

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

function toDateOrNull(value: any): Date | null {
  if (!value) return null;
  if (typeof value?.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d : null;
  }
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'number' || typeof value === 'string') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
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
    cupomValidade: serializeDate(data.cupomValidade),
    expiraEm: serializeDate(data.expiraEm),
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
    const tituloOriginal = typeof data.titulo === 'string' ? data.titulo.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
    const preco = toNumber(data.preco);
    const precoAntigo = toNumber(data.precoAntigo);

    if (!tituloOriginal || !Number.isFinite(preco) || preco <= 0) {
      return NextResponse.json({ error: 'Título e preço válido são obrigatórios.' }, { status: 400 });
    }
    if (!isValidHttpUrl(data.urlAfiliado)) {
      return NextResponse.json({ error: 'URL de afiliado inválida (use http ou https).' }, { status: 400 });
    }
    if (data.imagemUrl && !isValidHttpUrl(data.imagemUrl)) {
      return NextResponse.json({ error: 'URL da imagem inválida (use http ou https).' }, { status: 400 });
    }

    const categoria = normalizeCategory(data.categoria);
    const now = new Date();
    const precoAntigoFinal = Number.isFinite(precoAntigo) && precoAntigo > preco ? precoAntigo : null;
    const cupomFinal = data.cupom ? String(data.cupom).trim().slice(0, 60) : null;
    let cupomValidade: Date | null = null;
    if (data.cupomValidade) {
      cupomValidade = toDateOrNull(data.cupomValidade);
      if (!cupomValidade) {
        return NextResponse.json({ error: 'Validade do cupom inválida.' }, { status: 400 });
      }
    }
    const cupomStatusFinal =
      data.cupomStatus && ['ativo', 'expirado', 'invalido'].includes(data.cupomStatus)
        ? data.cupomStatus
        : cupomFinal
          ? 'ativo'
          : undefined;
    let expiraEm: Date | null = null;
    if (data.expiraEm) {
      expiraEm = toDateOrNull(data.expiraEm);
      if (!expiraEm) {
        return NextResponse.json({ error: 'Data de expiração inválida.' }, { status: 400 });
      }
    }
    const trust = avaliarTrust(
      {
        preco,
        precoAntigo: precoAntigoFinal,
        cupom: cupomFinal,
        cupomStatus: cupomStatusFinal,
        cupomValidade,
        origem: 'manual',
        dataCriacao: now,
        primeiraVistaEm: now,
        precoHistorico: [{ preco, data: now }],
        likesCount: 0,
        comentarios: 0,
      },
      now.getTime()
    );
    const lojaFinal = (data.loja || 'Loja Parceira').toString().trim().slice(0, 80) || 'Loja Parceira';
    const titulo = limparTitulo(tituloOriginal, { loja: lojaFinal }) || tituloOriginal;
    const slug = buildUniqueSlug(titulo);
    const gtin = extrairGtin(data.gtin) || extrairGtin(tituloOriginal);

    const novaOferta = {
      titulo,
      tituloOriginal,
      tituloIA: null,
      descricao: sanitizeHtml(data.descricao) || '<p>Oferta adicionada manualmente.</p>',
      preco,
      precoAntigo: precoAntigoFinal,
      loja: lojaFinal,
      gtin: gtin || null,
      chaveProduto: gerarChaveProduto(titulo, { gtin, loja: lojaFinal }) || null,
      precoUnidade: calcularPrecoUnidade(titulo, preco) || null,
      imagemUrl: data.imagemUrl || 'https://placehold.co/800x800?text=Sem+Imagem',
      urlAfiliado: data.urlAfiliado.trim(),
      cupom: cupomFinal,
      cupomValidade,
      expiraEm,
      ...(cupomFinal
        ? {
            cupomStatus: cupomStatusFinal || 'ativo',
            cupomReportes: { funcionou: 0, naoFuncionou: 0 },
            cupomUltimaVerificacao: now,
          }
        : {}),
      categoria: categoria.nome,
      categoriaSlug: categoria.slug,
      slug,
      externalId: `manual-${Date.now()}`,
      origem: 'manual',
      dataCriacao: now,
      primeiraVistaEm: now,
      ultimaSincronizacao: now,
      precoHistorico: [{ preco, data: now }],
      hot: data.hot !== false,
      ativa: true,
      likes: [],
      likesCount: 0,
      comentarios: 0,
      precoComum: trust.desconto.comum,
      nota: trust.nota.nota,
      descontoStatus: trust.desconto.status,
      descontoPct: trust.desconto.descontoPct,
    };

    const docRef = await getAdminDb().collection('ofertas').add(novaOferta);
    await processarAlertas([
      {
        id: docRef.id,
        docId: docRef.id,
        titulo,
        preco,
        precoAnterior: null,
        precoAntigo: precoAntigoFinal,
        slug,
        categoriaSlug: categoria.slug,
        loja: novaOferta.loja,
        imagemUrl: novaOferta.imagemUrl,
        origem: 'manual',
        novidade: true,
        precoCaiu: false,
      },
    ]).catch(() => null);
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
    const acao = new URL(request.url).searchParams.get('acao');
    const data = await request.json();
    const id = typeof data.id === 'string' ? data.id : '';
    if (!id) return NextResponse.json({ error: 'ID não fornecido.' }, { status: 400 });

    if (acao === 'gerarTitulo') {
      if (!aiDisponivel()) {
        return NextResponse.json({ error: 'IA de títulos desativada ou sem chave configurada.' }, { status: 503 });
      }
      const refIA = getAdminDb().collection('ofertas').doc(id);
      const snapIA = await refIA.get();
      if (!snapIA.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });
      const dadosIA = (snapIA.data() || {}) as Record<string, any>;
      const tituloBase =
        limparTitulo(String(dadosIA.tituloOriginal || dadosIA.titulo || ''), { loja: dadosIA.loja || '' }) ||
        String(dadosIA.titulo || '');
      const tituloIA = await gerarTituloIA(tituloBase);
      if (!tituloIA) {
        return NextResponse.json(
          { error: 'Não foi possível gerar o título (cota diária esgotada ou falha no provedor).' },
          { status: 502 }
        );
      }
      await refIA.update({
        tituloIA,
        tituloOriginal: dadosIA.tituloOriginal || dadosIA.titulo || null,
      });
      return NextResponse.json({ success: true, tituloIA });
    }

    const db = getAdminDb();
    const ref = db.collection('ofertas').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });

    const update: Record<string, any> = {};
    if (typeof data.titulo === 'string' && data.titulo.trim()) {
      update.tituloOriginal = data.titulo.replace(/\s+/g, ' ').trim().slice(0, 200);
    }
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
    if (data.cupomStatus !== undefined) {
      if (data.cupomStatus !== null && !['ativo', 'expirado', 'invalido'].includes(data.cupomStatus)) {
        return NextResponse.json({ error: 'Status de cupom inválido.' }, { status: 400 });
      }
      update.cupomStatus = data.cupomStatus;
    }
    if (data.cupomValidade !== undefined) {
      if (data.cupomValidade === null || data.cupomValidade === '') {
        update.cupomValidade = null;
      } else {
        const validade = toDateOrNull(data.cupomValidade);
        if (!validade) {
          return NextResponse.json({ error: 'Validade do cupom inválida.' }, { status: 400 });
        }
        update.cupomValidade = validade;
      }
    }
    if (data.expiraEm !== undefined) {
      if (data.expiraEm === null || data.expiraEm === '') {
        update.expiraEm = null;
      } else {
        const expiraEm = toDateOrNull(data.expiraEm);
        if (!expiraEm) {
          return NextResponse.json({ error: 'Data de expiração inválida.' }, { status: 400 });
        }
        update.expiraEm = expiraEm;
      }
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: 'Nenhum campo para atualizar.' }, { status: 400 });
    }

    const existing = (snap.data() || {}) as Record<string, any>;
    const now = new Date();
    const lojaFinal = typeof update.loja === 'string' ? update.loja : existing.loja || '';
    if (typeof update.tituloOriginal === 'string') {
      update.titulo = limparTitulo(update.tituloOriginal, { loja: lojaFinal }) || update.tituloOriginal;
      // Título editado manualmente invalida um título de IA antigo.
      update.tituloIA = null;
    }
    const precoAnterior = Number(existing.preco) || 0;
    const precoFinal = update.preco !== undefined ? (update.preco as number) : precoAnterior;
    const precoMudou = update.preco !== undefined && precoFinal !== precoAnterior;
    const precoAntigoFinal =
      update.precoAntigo !== undefined
        ? (update.precoAntigo as number | null)
        : existing.precoAntigo
          ? Number(existing.precoAntigo)
          : null;
    const cupomFinal = update.cupom !== undefined ? update.cupom : existing.cupom ?? null;
    const cupomAnterior = existing.cupom || null;
    const cupomMudou = update.cupom !== undefined && (cupomFinal || null) !== cupomAnterior;
    let cupomStatusFinal: string | undefined =
      update.cupomStatus !== undefined ? update.cupomStatus ?? undefined : existing.cupomStatus;
    let cupomValidadeFinal: Date | null =
      update.cupomValidade !== undefined ? (update.cupomValidade as Date | null) : toDateOrNull(existing.cupomValidade);
    let cupomReportesFinal = existing.cupomReportes;

    if (cupomMudou) {
      // Cupom trocado no admin: zera votos antigos e reinicia o status.
      cupomReportesFinal = { funcionou: 0, naoFuncionou: 0 };
      update.cupomReportes = cupomReportesFinal;
      update.cupomUltimaVerificacao = now;
      if (data.cupomStatus === undefined) {
        cupomStatusFinal = cupomFinal ? 'ativo' : undefined;
        update.cupomStatus = cupomStatusFinal ?? null;
      }
      if (data.cupomValidade === undefined) {
        cupomValidadeFinal = null;
        update.cupomValidade = null;
      }
    }

    // GTIN, chave do produto e preço unitário são derivados de título/preço/loja.
    if (
      update.titulo !== undefined ||
      update.preco !== undefined ||
      update.loja !== undefined ||
      data.gtin !== undefined
    ) {
      const tituloFinal = typeof update.titulo === 'string' ? update.titulo : existing.titulo || '';
      const gtinInformado =
        data.gtin !== undefined ? extrairGtin(data.gtin) : extrairGtin(existing.gtin);
      const gtinFinal = gtinInformado || extrairGtin(tituloFinal);
      update.gtin = gtinFinal || null;
      update.chaveProduto = gerarChaveProduto(tituloFinal, { gtin: gtinFinal, loja: lojaFinal }) || null;
      update.precoUnidade = calcularPrecoUnidade(tituloFinal, precoFinal) || null;
    }

    const historicoAtual: { preco: number; data: Date }[] = Array.isArray(existing.precoHistorico)
      ? existing.precoHistorico
          .map((entry: any) => {
            const dataEntry = toDateOrNull(entry?.data);
            return dataEntry ? { preco: Number(entry?.preco) || 0, data: dataEntry } : null;
          })
          .filter((entry: any): entry is { preco: number; data: Date } => Boolean(entry))
          .slice(-29)
      : [];

    if (precoMudou) {
      historicoAtual.push({ preco: precoFinal, data: now });
      update.precoHistorico = historicoAtual;
      update.dataAtualizacaoPreco = now;
    }

    const primeiraVistaEm =
      toDateOrNull(existing.primeiraVistaEm) ||
      toDateOrNull(existing.precoHistorico?.[0]?.data) ||
      toDateOrNull(existing.dataCriacao) ||
      now;
    update.primeiraVistaEm = primeiraVistaEm;

    const trust = avaliarTrust(
      {
        preco: precoFinal,
        precoAntigo: precoAntigoFinal,
        cupom: cupomFinal,
        cupomStatus: cupomStatusFinal,
        cupomValidade: cupomValidadeFinal,
        cupomReportes: cupomReportesFinal,
        lojaVerificada: Boolean(existing.lojaVerificada),
        origem: existing.origem || 'manual',
        hot: update.hot !== undefined ? update.hot : existing.hot,
        likesCount:
          typeof existing.likesCount === 'number' ? existing.likesCount : Array.isArray(existing.likes) ? existing.likes.length : 0,
        comentarios: Number(existing.comentarios) || 0,
        dataCriacao: toDateOrNull(existing.dataCriacao) || now,
        primeiraVistaEm,
        precoHistorico: historicoAtual,
      },
      now.getTime()
    );
    update.precoComum = trust.desconto.comum;
    update.nota = trust.nota.nota;
    update.descontoStatus = trust.desconto.status;
    update.descontoPct = trust.desconto.descontoPct;

    update.dataAtualizacao = now;
    await ref.update(update);

    if (precoMudou && precoFinal < precoAnterior) {
      const categoriaAtual = update.categoriaSlug || existing.categoriaSlug || normalizeCategory(existing.categoria).slug;
      await processarAlertas([
        {
          id,
          docId: id,
          titulo: (update.titulo as string) || existing.titulo || '',
          preco: precoFinal,
          precoAnterior,
          precoAntigo: precoAntigoFinal,
          slug: existing.slug || '',
          categoriaSlug: categoriaAtual,
          loja: (update.loja as string) || existing.loja || '',
          imagemUrl: (update.imagemUrl as string) || existing.imagemUrl || '',
          origem: existing.origem || 'manual',
          novidade: false,
          precoCaiu: true,
        },
      ]).catch(() => null);
    }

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
