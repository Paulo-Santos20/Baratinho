import { NextResponse } from 'next/server';
import { XMLParser } from 'fast-xml-parser';
import { isAuthorizedCron, unauthorizedCronResponse } from '@/lib/admin-auth';
import { syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) return unauthorizedCronResponse();

  try {
    const ADMITAD_FEED_URL = process.env.ADMITAD_FEED_URL;
    if (!ADMITAD_FEED_URL) {
      return NextResponse.json(
        { error: 'Falta configurar a variável ADMITAD_FEED_URL nas variáveis de ambiente.' },
        { status: 500 }
      );
    }

    const cleanUrl = ADMITAD_FEED_URL.trim().replace(/['"]/g, '');
    const response = await fetch(cleanUrl, { signal: AbortSignal.timeout(55000), cache: 'no-store' });

    if (!response.ok) {
      const errorText = await response.text();
      if (errorText.toLowerCase().includes('no products') || errorText.toLowerCase().includes('empty')) {
        return NextResponse.json({
          status: '⚠️ ADMITAD AVISOU: Seu link está certo, mas não há produtos disponíveis.',
          novosProdutos: 0,
        });
      }
      console.error('🔥 MOTIVO REAL DA ADMITAD:', errorText);
      return NextResponse.json(
        { error: `A API da Admitad recusou a conexão. Status: ${response.status}` },
        { status: 502 }
      );
    }

    const xmlText = await response.text();
    if (!xmlText || xmlText.trim() === '') {
      return NextResponse.json({ message: 'O feed da Admitad retornou um arquivo vazio.' });
    }

    const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' });
    const jsonObj = parser.parse(xmlText);

    const catalogs = [jsonObj?.admitad_catalog, jsonObj?.yml_catalog].filter(Boolean);
    let offers: any[] = [];
    for (const catalog of catalogs) {
      const shops = Array.isArray(catalog.shop) ? catalog.shop : [catalog.shop];
      for (const shop of shops) {
        const list = shop?.offers?.offer;
        if (Array.isArray(list)) offers = offers.concat(list);
        else if (list) offers.push(list);
      }
    }

    if (offers.length === 0) {
      return NextResponse.json({
        status: '⚠️ Feed recebido, mas a lista de ofertas (<offer>) está vazia.',
        novosProdutos: 0,
      });
    }

    const items: SyncOfferInput[] = offers
      .map((product: any) => ({
        externalId: String(product['@_id'] || product.id || '').trim(),
        titulo: product.name || product.model || 'Produto Parceiro',
        descricao: product.description || '',
        preco: Number(product.price) || 0,
        precoAntigo: Number(product.oldprice) || 0,
        loja: product.vendor || 'Loja Parceira',
        imagemUrl: product.picture || '',
        urlAfiliado: product.url || '',
        categoria: product.category || 'Ofertas',
        cupom: product.coupon || null,
        hot: true,
      }))
      .filter((item) => item.externalId && item.externalId !== 'undefined');

    const result = await syncOffers('admitad', items, { deactivateMissing: true });
    const alertas = await processarAlertas(result.mudancas).catch(() => null);

    return NextResponse.json({
      status: '✅ ADMITAD (XML): Feed REAL sincronizado com sucesso!',
      novosProdutos: result.novos,
      novasPublicadasAgora: result.novos - result.agendadas,
      novasAgendadas: result.agendadas,
      atualizados: result.atualizados,
      semAlteracao: result.iguais,
      ignorados: result.ignorados,
      desativados: result.desativados,
      preservadosNaJanela: result.preservados,
      erros: result.erros,
      alertasNotificados: alertas?.notificados ?? 0,
    });
  } catch (error: any) {
    console.error('🔥 ERRO NA API DA ADMITAD (XML):', error);
    return NextResponse.json({ error: 'Falha na sincronização da Admitad' }, { status: 500 });
  }
}
