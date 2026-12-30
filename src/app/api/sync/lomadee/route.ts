import { NextResponse } from 'next/server';
import { isAuthorizedCron, unauthorizedCronResponse } from '@/lib/admin-auth';
import { syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';

export const dynamic = 'force-dynamic';
export const fetchCache = 'force-no-store';
export const revalidate = 0;
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return unauthorizedCronResponse();

  try {
    const LOMADEE_TOKEN = process.env.LOMADEE_TOKEN;
    if (!LOMADEE_TOKEN) {
      return NextResponse.json({ error: 'Falta o LOMADEE_TOKEN nas variáveis de ambiente.' }, { status: 500 });
    }

    const res = await fetch('https://api-beta.lomadee.com.br/affiliate/products?limit=50', {
      headers: { Accept: 'application/json', 'x-api-key': LOMADEE_TOKEN },
      cache: 'no-store',
    });

    if (!res.ok) {
      console.error(`❌ Erro na API da Lomadee: Status ${res.status}`);
      return NextResponse.json({ error: 'Erro de comunicação com a Lomadee', status: res.status }, { status: 500 });
    }

    const json = await res.json();
    const products: any[] = json.data || json.products || json.items || (Array.isArray(json) ? json : []);

    if (!Array.isArray(products) || products.length === 0) {
      return NextResponse.json({ message: 'A API da Lomadee não retornou produtos válidos agora.' });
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
        categoria: product.category?.name || product.category || 'Ofertas',
        hot: true,
      });
    }

    const result = await syncOffers('lomadee', items);
    const alertas = await processarAlertas(result.mudancas).catch(() => null);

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
    });
  } catch (error: any) {
    console.error('🔥 ERRO FATAL NA API DA LOMADEE:', error);
    return NextResponse.json({ error: 'Falha na sincronização' }, { status: 500 });
  }
}
