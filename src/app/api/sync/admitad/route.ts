import { NextResponse } from 'next/server';
import { XMLParser } from 'fast-xml-parser';
import { isAuthorizedSyncRequest, unauthorizedCronResponse } from '@/lib/admin-auth';
import { syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';
import { ehStatusBloqueio, registrarExecucao, verificarGate } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!(await isAuthorizedSyncRequest(request))) return unauthorizedCronResponse();

  const force = new URL(request.url).searchParams.get('force') === '1';
  const gate = await verificarGate('admitad', { force });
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
    const ADMITAD_FEED_URL = process.env.ADMITAD_FEED_URL;
    if (!ADMITAD_FEED_URL) {
      const mensagem = 'Falta configurar a variável ADMITAD_FEED_URL nas variáveis de ambiente.';
      await registrarExecucao('admitad', { ok: false, duracaoMs: Date.now() - inicio, erro: mensagem });
      return NextResponse.json({ error: mensagem }, { status: 500 });
    }

    const cleanUrl = ADMITAD_FEED_URL.trim().replace(/['"]/g, '');
    const response = await fetch(cleanUrl, { signal: AbortSignal.timeout(55000), cache: 'no-store' });

    if (!response.ok) {
      const errorText = await response.text();
      if (errorText.toLowerCase().includes('no products') || errorText.toLowerCase().includes('empty')) {
        await registrarExecucao('admitad', {
          ok: true,
          duracaoMs: Date.now() - inicio,
          resultado: 'feed respondeu sem produtos disponíveis',
        });
        return NextResponse.json({
          status: '⚠️ ADMITAD AVISOU: Seu link está certo, mas não há produtos disponíveis.',
          novosProdutos: 0,
        });
      }
      console.error('🔥 MOTIVO REAL DA ADMITAD:', errorText);
      const erro = `A API da Admitad recusou a conexão. Status: ${response.status}`;
      await registrarExecucao('admitad', {
        ok: false,
        duracaoMs: Date.now() - inicio,
        erro,
        bloqueado: ehStatusBloqueio(response.status),
      });
      return NextResponse.json({ error: erro }, { status: 502 });
    }

    const xmlText = await response.text();
    if (!xmlText || xmlText.trim() === '') {
      const mensagem = 'O feed da Admitad retornou um arquivo vazio.';
      await registrarExecucao('admitad', { ok: false, duracaoMs: Date.now() - inicio, erro: mensagem });
      return NextResponse.json({ message: mensagem });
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
      const mensagem = 'Feed recebido, mas a lista de ofertas (<offer>) está vazia.';
      await registrarExecucao('admitad', { ok: false, duracaoMs: Date.now() - inicio, erro: mensagem });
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
        gtin: product.barcode || product.gtin || product.ean || null,
        categoria: product.category || 'Ofertas',
        cupom: product.coupon || null,
        hot: true,
      }))
      .filter((item) => item.externalId && item.externalId !== 'undefined');

    const result = await syncOffers('admitad', items, { deactivateMissing: true });
    const alertas = await processarAlertas(result.mudancas).catch(() => null);

    await registrarExecucao('admitad', {
      ok: true,
      duracaoMs: Date.now() - inicio,
      resultado: `ofertas=${items.length} novos=${result.novos} atualizados=${result.atualizados} iguais=${result.iguais} erros=${result.erros}`,
    });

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
      titulosIA: result.titulosIA,
    });
  } catch (error: any) {
    console.error('🔥 ERRO NA API DA ADMITAD (XML):', error);
    await registrarExecucao('admitad', {
      ok: false,
      duracaoMs: Date.now() - inicio,
      erro: error?.message || 'Falha na sincronização da Admitad',
      bloqueado: ehStatusBloqueio(typeof error?.status === 'number' ? error.status : null),
    });
    return NextResponse.json({ error: 'Falha na sincronização da Admitad' }, { status: 500 });
  }
}
