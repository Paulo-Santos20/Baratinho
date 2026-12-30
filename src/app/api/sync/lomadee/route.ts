import { NextResponse } from 'next/server';
import { isAuthorizedSyncRequest, unauthorizedCronResponse } from '@/lib/admin-auth';
import { syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';
import { ehStatusBloqueio, registrarExecucao, verificarGate } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!(await isAuthorizedSyncRequest(request))) return unauthorizedCronResponse();

  const force = new URL(request.url).searchParams.get('force') === '1';
  const gate = await verificarGate('lomadee', { force });
  if (!gate.permitido) {
    return NextResponse.json({
      ignorado: true,
      motivo: gate.motivo,
      bloqueadoAte: gate.bloqueadoAte,
      proximaTentativaEm: gate.proximaTentativaEm,
    });
  }

  const inicio = Date.now();
  try {
    const LOMADEE_TOKEN = process.env.LOMADEE_TOKEN;
    if (!LOMADEE_TOKEN) {
      const mensagem = 'Falta o LOMADEE_TOKEN nas variáveis de ambiente.';
      await registrarExecucao('lomadee', { ok: false, duracaoMs: Date.now() - inicio, erro: mensagem });
      return NextResponse.json({ error: mensagem }, { status: 500 });
    }

    const res = await fetch('https://api-beta.lomadee.com.br/affiliate/products?limit=50', {
      headers: { Accept: 'application/json', 'x-api-key': LOMADEE_TOKEN },
      cache: 'no-store',
    });

    if (!res.ok) {
      const bloqueado = ehStatusBloqueio(res.status);
      const mensagem = `Erro de comunicação com a Lomadee (status ${res.status})`;
      console.error(`❌ ${mensagem}`);
      await registrarExecucao('lomadee', {
        ok: false,
        duracaoMs: Date.now() - inicio,
        erro: mensagem,
        bloqueado,
      });
      return NextResponse.json({ error: 'Erro de comunicação com a Lomadee', status: res.status }, { status: 500 });
    }

    const json = await res.json();
    const products: any[] = json.data || json.products || json.items || (Array.isArray(json) ? json : []);

    if (!Array.isArray(products) || products.length === 0) {
      const mensagem = 'A API da Lomadee não retornou produtos válidos agora.';
      await registrarExecucao('lomadee', { ok: false, duracaoMs: Date.now() - inicio, erro: mensagem });
      return NextResponse.json({ message: mensagem });
    }

    const items: SyncOfferInput[] = [];
    let desconsiderados = 0;

    for (const product of products) {
      if (product.available === false) {
        desconsiderados++;
        continue;
      }

      const externalId = String(product._id || product.id || product.productId || '').trim();
      if (!externalId || externalId === 'undefined') {
        desconsiderados++;
        continue;
      }

      const preco = Number(
        product.price || product.salePrice || product.priceMin || product.options?.[0]?.pricing?.[0]?.price || 0
      );
      const precoAntigo = Number(
        product.originalPrice || product.listPrice || product.options?.[0]?.pricing?.[0]?.listPrice || 0
      );
      const link = product.link || product.url || product.affiliateUrl || '';
      const imagem =
        product.thumbnail || product.image || product.images?.[0]?.url || product.images?.[0] || '';

      items.push({
        externalId,
        titulo: product.name || product.title || 'Produto sem nome',
        descricao: product.description || '',
        preco,
        precoAntigo,
        loja: product.store?.name || product.seller || product.options?.[0]?.seller || 'Loja Parceira',
        imagemUrl: imagem,
        urlAfiliado: link,
        gtin: product.gtin || product.ean || product.eanCode || null,
        categoria: product.category?.name || product.category || 'Ofertas',
        hot: true,
      });
    }

    const result = await syncOffers('lomadee', items);
    const alertas = await processarAlertas(result.mudancas).catch(() => null);

    await registrarExecucao('lomadee', {
      ok: true,
      duracaoMs: Date.now() - inicio,
      resultado: `processados=${products.length} novos=${result.novos} atualizados=${result.atualizados} iguais=${result.iguais} erros=${result.erros}`,
    });

    return NextResponse.json({
      status: '✅ ARRASTÃO CONCLUÍDO!',
      novosProdutos: result.novos,
      novasPublicadasAgora: result.novos - result.agendadas,
      novasAgendadas: result.agendadas,
      produtosRenovadosNoTopo: result.atualizados,
      produtosSemAlteracao: result.iguais,
      produtosIgnoradosOuEsgotados: result.ignorados + desconsiderados,
      erros: result.erros,
      totalProcessado: products.length,
      alertasNotificados: alertas?.notificados ?? 0,
      titulosIA: result.titulosIA,
    });
  } catch (error: any) {
    console.error('🔥 ERRO FATAL NA API DA LOMADEE:', error);
    await registrarExecucao('lomadee', {
      ok: false,
      duracaoMs: Date.now() - inicio,
      erro: error?.message || 'Falha na sincronização',
      bloqueado: ehStatusBloqueio(typeof error?.status === 'number' ? error.status : null),
    });
    return NextResponse.json({ error: 'Falha na sincronização' }, { status: 500 });
  }
}
