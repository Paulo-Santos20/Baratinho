import { NextResponse } from 'next/server';
import { isAuthorizedSyncRequest, unauthorizedCronResponse } from '@/lib/admin-auth';
import { getOfferDripWindowMs, syncOffers, type SyncOfferInput } from '@/lib/sync';
import { processarAlertas } from '@/lib/alerts';
import { mapAwinCategory } from '@/lib/categories';
import { ehStatusBloqueio, registrarExecucao, verificarGate } from '@/lib/sync-status';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const AWIN_API = 'https://api.awin.com';

type ResultadoRotaAwin = {
  response: NextResponse;
  ok: boolean;
  erro?: string | null;
  bloqueado?: boolean;
  resultado?: string | null;
};

function statusDoErro(error: unknown): number | null {
  const status = (error as any)?.status;
  return typeof status === 'number' ? status : null;
}

interface AwinAccount {
  accountId: number;
  accountName?: string;
  accountType?: string;
}

interface AwinProgramme {
  id: number;
  name?: string;
}

interface AwinApiProduct {
  uniqueProductId?: string;
  advertiserIds?: Array<string | number>;
  gtin?: string;
  ean?: string;
  product?: {
    id?: string;
    title?: string;
    description?: string;
    price?: string;
    availability?: string;
    link?: string;
    imageLink?: string;
    googleProductCategory?: string;
    productType?: string;
    gtin?: string;
    ean?: string;
    identifiers?: {
      gtin?: string;
      ean?: string;
      upc?: string;
    };
  };
}

interface AwinProductsPage {
  results?: AwinApiProduct[];
  nextPageToken?: string;
}

function parseAwinPrice(value?: string | number): number {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : 0;
  const match = String(value || '').match(/\d+(?:[.,]\d+)?/);
  if (!match) return 0;
  const normalized = match[0].includes(',') && !match[0].includes('.')
    ? match[0].replace(',', '.')
    : match[0].replace(/,/g, '');
  const parsed = parseFloat(normalized);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isValidHttpUrl(value?: string | null): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Monta o deep link real da Awin para um produto de um anunciante com o qual
 * o publisher já tem parceria (mesmo formato gerado pelo Link Builder).
 */
function buildAwinDeepLink(advertiserId: string, publisherId: string, destinationUrl: string): string {
  return `https://www.awin1.com/cread.php?awinmid=${encodeURIComponent(advertiserId)}&awinaffid=${encodeURIComponent(publisherId)}&ued=${encodeURIComponent(destinationUrl)}&platform=pl`;
}

async function awinGet<T>(token: string, path: string, attempt = 0): Promise<T> {
  const response = await fetch(`${AWIN_API}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(20000),
    cache: 'no-store',
  });
  if (!response.ok) {
    // Respeita o rate limit da Awin (429) com espera curta antes de tentar de novo.
    if (response.status === 429 && attempt < 3) {
      const retryAfter = Number(response.headers.get('retry-after'));
      const waitMs = Math.min(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * (attempt + 1),
        6000
      );
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      return awinGet<T>(token, path, attempt + 1);
    }
    const detail = (await response.text()).slice(0, 300);
    const error = new Error(`Awin ${path} respondeu ${response.status}: ${detail}`) as Error & {
      status?: number;
    };
    error.status = response.status;
    throw error;
  }
  return (await response.json()) as T;
}

async function resolvePublisherId(token: string): Promise<string> {
  const envId = process.env.AWIN_PUBLISHER_ID?.trim();
  if (envId) return envId;

  const data = await awinGet<{ accounts?: AwinAccount[] }>(token, '/accounts');
  const publisher = (data.accounts || []).find((account) => account.accountType === 'publisher');
  if (!publisher) {
    throw new Error('Nenhuma conta de publisher encontrada no Awin. Defina AWIN_PUBLISHER_ID.');
  }
  return String(publisher.accountId);
}

async function getJoinedProgrammes(
  token: string,
  publisherId: string
): Promise<Map<string, string>> {
  const programmes = new Map<string, string>();
  try {
    const data = await awinGet<AwinProgramme[]>(
      token,
      `/publishers/${publisherId}/programmes?relationship=joined`
    );
    for (const programme of Array.isArray(data) ? data : []) {
      programmes.set(String(programme.id), programme.name || `Awin #${programme.id}`);
    }
  } catch (error) {
    console.error('[sync:awin] Falha ao carregar programas ativos:', error);
  }
  return programmes;
}

async function fetchAdvertiserProducts(
  token: string,
  publisherId: string,
  advertiserId: string,
  locale: string,
  maxPages: number
): Promise<AwinApiProduct[]> {
  const collected: AwinApiProduct[] = [];
  let pageToken: string | undefined;

  for (let page = 0; page < maxPages; page++) {
    const url = new URL(`${AWIN_API}/public/v1/publishers/${publisherId}/products`);
    url.searchParams.set('advertiserIds', advertiserId);
    url.searchParams.set('locale', locale);
    url.searchParams.set('limit', '100');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const data = await awinGet<AwinProductsPage>(token, `${url.pathname}${url.search}`);
    if (Array.isArray(data.results)) collected.push(...data.results);
    pageToken = data.nextPageToken;
    if (!pageToken) break;
  }

  return collected;
}

function toSyncInput(
  product: AwinApiProduct,
  advertiserId: string,
  advertiserName: string,
  publisherId: string
): SyncOfferInput | null {
  const details = product.product || {};
  const destinationUrl = (details.link || '').trim();
  const externalId = String(product.uniqueProductId || details.id || '').trim();
  const titulo = (details.title || '').trim();
  const preco = parseAwinPrice(details.price);

  if (!externalId || !titulo || preco <= 0 || !isValidHttpUrl(destinationUrl)) return null;
  if (details.availability && details.availability !== 'IN_STOCK') return null;

  const descricao = [details.description, details.productType]
    .filter(Boolean)
    .join('\n')
    .slice(0, 5000);

  return {
    externalId,
    titulo,
    descricao,
    preco,
    precoAntigo: null,
    loja: advertiserName,
    imagemUrl: details.imageLink || null,
    urlAfiliado: buildAwinDeepLink(advertiserId, publisherId, destinationUrl),
    gtin:
      details.gtin ||
      details.ean ||
      details.identifiers?.gtin ||
      details.identifiers?.ean ||
      product.gtin ||
      product.ean ||
      null,
    categoria: mapAwinCategory({
      googleCategory: details.googleProductCategory,
      productType: details.productType,
      title: titulo,
      advertiserName,
    }),
    cupom: null,
    hot: false,
  };
}

async function syncFromAwinApi(token: string): Promise<ResultadoRotaAwin> {
  const publisherId = await resolvePublisherId(token);
  const locale = process.env.AWIN_LOCALE?.trim() || 'pt_BR';
  const maxProducts = Math.min(
    800,
    Math.max(1, Number(process.env.AWIN_MAX_PRODUCTS) || 240)
  );
  const pagesPerAdvertiser = Math.min(
    10,
    Math.max(1, Number(process.env.AWIN_PAGES_PER_ADVERTISER) || 3)
  );

  const envAdvertisers = (process.env.AWIN_ADVERTISER_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^\d+$/.test(id));

  let joined: Map<string, string>;
  if (envAdvertisers.length > 0) {
    joined = new Map(envAdvertisers.map((id) => [id, `Awin #${id}`]));
  } else {
    joined = await getJoinedProgrammes(token, publisherId);
  }

  if (joined.size === 0) {
    const erro = 'Nenhum programa ativo encontrado na conta Awin.';
    return {
      response: NextResponse.json({ error: erro }, { status: 404 }),
      ok: false,
      erro,
    };
  }

  const falhas: string[] = [];
  let bloqueioParcial = false;
  const itemsByAdvertiser = new Map<string, SyncOfferInput[]>();
  const advertiserEntries = Array.from(joined.entries());

  // Busca em lotes de anunciantes para não estourar o tempo da função serverless
  // nem o rate limit da API da Awin.
  const FETCH_CONCURRENCY = 2;
  for (let i = 0; i < advertiserEntries.length; i += FETCH_CONCURRENCY) {
    const chunk = advertiserEntries.slice(i, i + FETCH_CONCURRENCY);
    await Promise.all(
      chunk.map(async ([advertiserId, advertiserName]) => {
        try {
          const products = await fetchAdvertiserProducts(
            token,
            publisherId,
            advertiserId,
            locale,
            pagesPerAdvertiser
          );
          const items = products
            .map((product) => toSyncInput(product, advertiserId, advertiserName, publisherId))
            .filter((item): item is SyncOfferInput => Boolean(item));
          if (items.length > 0) itemsByAdvertiser.set(advertiserId, items);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (ehStatusBloqueio(statusDoErro(error))) bloqueioParcial = true;
          console.error(`[sync:awin] Erro no anunciante ${advertiserId}:`, message);
          falhas.push(`${advertiserId}: ${message}`);
        }
      })
    );
  }

  // Junta todos os produtos elegíveis em ordem estável, sem duplicados.
  const allItems: SyncOfferInput[] = [];
  const seen = new Set<string>();
  for (const [advertiserId] of advertiserEntries) {
    for (const item of itemsByAdvertiser.get(advertiserId) || []) {
      const key = String(item.externalId);
      if (seen.has(key)) continue;
      seen.add(key);
      allItems.push(item);
    }
  }

  if (allItems.length === 0) {
    const erro = 'Nenhum produto elegível encontrado na API da Awin.';
    return {
      response: NextResponse.json({
        status: erro,
        publisherId,
        locale,
        anunciantesConsultados: joined.size,
        falhas,
      }),
      ok: false,
      erro: falhas.length > 0 ? `${erro} (${falhas.length} anunciante(s) com falha)` : erro,
      bloqueado: bloqueioParcial,
      resultado: `anunciantes=${joined.size} falhas=${falhas.length}`,
    };
  }

  // Rotaciona o catálogo diariamente para que novos produtos entrem na base aos poucos,
  // mantendo as ofertas já sincronizadas dentro da janela de 7 dias.
  const dayNumber = Math.floor(Date.now() / 86_400_000);
  const start = allItems.length > maxProducts ? (dayNumber * maxProducts) % allItems.length : 0;
  const total = Math.min(maxProducts, allItems.length);
  const items: SyncOfferInput[] = Array.from(
    { length: total },
    (_, index) => allItems[(start + index) % allItems.length]
  );

  const result = await syncOffers('awin', items, { deactivateMissing: true });
  const alertas = await processarAlertas(result.mudancas).catch(() => null);

  return {
    response: NextResponse.json({
      status: '✅ AWIN: ofertas sincronizadas via API oficial!',
      publisherId,
      locale,
      anunciantesAtivos: joined.size,
      anunciantesComProdutos: itemsByAdvertiser.size,
      paginasPorAnunciante: pagesPerAdvertiser,
      produtosElegiveis: allItems.length,
      produtosProcessados: items.length,
      rotacaoInicio: start,
      novosProdutos: result.novos,
      novasPublicadasAgora: result.novos - result.agendadas,
      novasAgendadas: result.agendadas,
      janelaPublicacaoHoras: Math.round((getOfferDripWindowMs() / 3_600_000) * 10) / 10,
      atualizados: result.atualizados,
      semAlteracao: result.iguais,
      ignorados: result.ignorados,
      desativados: result.desativados,
      preservadosNaJanela: result.preservados,
      erros: result.erros,
      falhas,
      alertasNotificados: alertas?.notificados ?? 0,
      titulosIA: result.titulosIA,
    }),
    ok: true,
    resultado: `produtos=${items.length} novos=${result.novos} atualizados=${result.atualizados} erros=${result.erros} falhasAnunciantes=${falhas.length}`,
  };
}

async function syncFromFeedUrl(feedUrl: string): Promise<ResultadoRotaAwin> {
  const cleanUrl = feedUrl.trim().replace(/['"]/g, '');
  const response = await fetch(cleanUrl, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(55000),
    cache: 'no-store',
  });

  if (!response.ok) {
    const errorText = await response.text();
    if (errorText.toLowerCase().includes('no products found')) {
      return {
        response: NextResponse.json({
          status: '⚠️ AWIN AVISOU: Seu link está certo, mas não há produtos disponíveis neste momento.',
          novosProdutos: 0,
        }),
        ok: false,
        erro: 'Feed Awin sem produtos disponíveis no momento.',
        bloqueado: ehStatusBloqueio(response.status),
      };
    }
    console.error('🔥 MOTIVO REAL DA AWIN:', errorText);
    const erro = `A API da Awin recusou a conexão. Status: ${response.status}`;
    return {
      response: NextResponse.json({ error: erro }, { status: 502 }),
      ok: false,
      erro,
      bloqueado: ehStatusBloqueio(response.status),
    };
  }

  const jsonResponse = (await response.json()) as { data?: unknown[] } | unknown[];
  const productsList: any[] = Array.isArray(jsonResponse)
    ? jsonResponse
    : Array.isArray(jsonResponse?.data)
      ? jsonResponse.data
      : [];

  if (!Array.isArray(productsList) || productsList.length === 0) {
    const erro = 'O feed da Awin está vazio ou não retornou produtos.';
    return {
      response: NextResponse.json({ message: erro }),
      ok: false,
      erro,
    };
  }

  const items: SyncOfferInput[] = productsList
    .map((product: any) => ({
      externalId: String(
        product.awin_product_reference || product.product_id || product.id || ''
      ).trim(),
      titulo: product.product_name || product.title || 'Produto Parceiro',
      descricao:
        product.product_short_description || product.specifications || product.description || '',
      preco: Number(product.search_price || product.price) || 0,
      precoAntigo:
        Number(product.rrp_price || product.product_price_old || product.original_price) || 0,
      loja: product.merchant_name || product.advertiser || 'Loja Parceira Awin',
      imagemUrl: product.large_image || product.aw_image_url || product.image_url || '',
      urlAfiliado: product.awin_deep_link || product.url || '',
      gtin: product.gtin || product.ean || product.product_gtin || null,
      categoria: product.category_name || product.category || 'Ofertas',
      cupom: product.promotional_text || null,
      hot: true,
    }))
    .filter((item) => item.externalId && item.externalId !== 'undefined');

  const result = await syncOffers('awin', items, { deactivateMissing: true });
  const alertas = await processarAlertas(result.mudancas).catch(() => null);

  return {
    response: NextResponse.json({
      status: '✅ AWIN: Feed REAL sincronizado com sucesso!',
      novosProdutos: result.novos,
      novasPublicadasAgora: result.novos - result.agendadas,
      novasAgendadas: result.agendadas,
      janelaPublicacaoHoras: Math.round((getOfferDripWindowMs() / 3_600_000) * 10) / 10,
      atualizados: result.atualizados,
      semAlteracao: result.iguais,
      ignorados: result.ignorados,
      desativados: result.desativados,
      preservadosNaJanela: result.preservados,
      erros: result.erros,
      alertasNotificados: alertas?.notificados ?? 0,
      titulosIA: result.titulosIA,
    }),
    ok: true,
    resultado: `feed produtos=${items.length} novos=${result.novos} atualizados=${result.atualizados} erros=${result.erros}`,
  };
}

export async function GET(request: Request) {
  if (!(await isAuthorizedSyncRequest(request))) return unauthorizedCronResponse();

  const force = new URL(request.url).searchParams.get('force') === '1';
  const gate = await verificarGate('awin', { force });
  if (!gate.permitido) {
    return NextResponse.json({
      ignorado: true,
      motivo: gate.motivo,
      bloqueadoAte: gate.bloqueadoAte,
      proximaTentativaEm: gate.proximaTentativaEm,
    });
  }

  const inicio = Date.now();
  const token = (process.env.AWIN_API_TOKEN || process.env.AWIN_ACCESS_TOKEN || '').trim();
  const feedUrl = (process.env.AWIN_FEED_URL || '').trim();

  if (!token && !feedUrl) {
    const erro =
      'Integração Awin não configurada. Defina AWIN_API_TOKEN (Personal Access Token) e, opcionalmente, AWIN_PUBLISHER_ID.';
    await registrarExecucao('awin', { ok: false, duracaoMs: Date.now() - inicio, erro });
    return NextResponse.json({ error: erro }, { status: 500 });
  }

  try {
    const resultado = token ? await syncFromAwinApi(token) : await syncFromFeedUrl(feedUrl);
    await registrarExecucao('awin', {
      ok: resultado.ok,
      duracaoMs: Date.now() - inicio,
      erro: resultado.erro,
      bloqueado: resultado.bloqueado,
      resultado: resultado.resultado,
    });
    return resultado.response;
  } catch (error: any) {
    console.error('🔥 ERRO NA API DA AWIN:', error);
    const erro = error?.message || 'Falha na sincronização da Awin';
    await registrarExecucao('awin', {
      ok: false,
      duracaoMs: Date.now() - inicio,
      erro,
      bloqueado: ehStatusBloqueio(statusDoErro(error)),
    });
    return NextResponse.json({ error: erro }, { status: 500 });
  }
}
