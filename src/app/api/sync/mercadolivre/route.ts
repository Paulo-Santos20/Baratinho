import { NextResponse } from 'next/server';
import { isAuthorizedCron, unauthorizedCronResponse } from '@/lib/admin-auth';
import { syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return unauthorizedCronResponse();

  try {
    const url = new URL(request.url);
    const termsEnv = process.env.MERCADOLIVRE_SEARCH_TERMS || 'smartphone';
    const term = (url.searchParams.get('q') || termsEnv.split(',')[0] || 'smartphone').trim().slice(0, 60);
    const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 10, 1), 50);
    const affiliateTag = process.env.MERCADOLIVRE_AFFILIATE_TAG || '';

    const mlApiUrl = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(term)}&limit=${limit}`;
    const response = await fetch(mlApiUrl, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(30000),
      cache: 'no-store',
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Mercado Livre respondeu com status ${response.status}.` },
        { status: 502 }
      );
    }

    const data = await response.json();
    if (!Array.isArray(data.results) || data.results.length === 0) {
      return NextResponse.json({ message: 'Sem produtos no Mercado Livre para este termo.' }, { status: 200 });
    }

    const categoryTerm = term.charAt(0).toUpperCase() + term.slice(1);
    const items: SyncOfferInput[] = data.results.map((item: any) => {
      const thumbnail: string = item.thumbnail || '';
      const highResImage = thumbnail.replace(/-I\.(jpg|png|webp)$/i, '-O.$1');
      let urlAfiliado: string = item.permalink || '';
      if (affiliateTag && urlAfiliado) {
        try {
          const link = new URL(urlAfiliado);
          link.searchParams.set('matt_word', affiliateTag);
          urlAfiliado = link.toString();
        } catch {
          /* mantém o permalink */
        }
      }

      return {
        externalId: String(item.id || ''),
        titulo: item.title || 'Produto Mercado Livre',
        descricao: `<p>Produto oficial vendido no Mercado Livre.</p>`,
        preco: Number(item.price) || 0,
        precoAntigo: Number(item.original_price) || 0,
        loja: 'Mercado Livre',
        imagemUrl: highResImage,
        urlAfiliado,
        categoria: categoryTerm === 'Smartphone' ? 'Smartphones' : categoryTerm,
        hot: true,
      };
    });

    const result = await syncOffers('mercadolivre', items);
    const alertas = await processarAlertas(result.mudancas).catch(() => null);

    return NextResponse.json({
      status: '✅ MERCADO LIVRE: Sincronização concluída com sucesso!',
      termo: term,
      novosProdutos: result.novos,
      novasPublicadasAgora: result.novos - result.agendadas,
      novasAgendadas: result.agendadas,
      atualizados: result.atualizados,
      semAlteracao: result.iguais,
      ignorados: result.ignorados,
      erros: result.erros,
      alertasNotificados: alertas?.notificados ?? 0,
    });
  } catch (error: any) {
    console.error('🔥 ERRO NA API DO MERCADO LIVRE:', error);
    return NextResponse.json({ error: 'Falha na sincronização' }, { status: 500 });
  }
}
