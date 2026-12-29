import { NextResponse } from 'next/server';
import * as cheerio from 'cheerio';
import dns from 'node:dns/promises';
import net from 'node:net';
import { requireAdmin } from '@/lib/admin-auth';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80')) return true; // link-local
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.replace('::ffff:', '');
      if (net.isIPv4(mapped)) return isPrivateIp(mapped);
    }
    return false;
  }
  return true;
}

async function validateUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('URL inválida.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas URLs http/https são permitidas.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URL com credenciais não é permitida.');
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new Error('Porta não permitida.');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Host não permitido.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Endereço IP privado não permitido.');
    return parsed;
  }
  let addresses: { address: string }[] = [];
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('Não foi possível resolver o domínio.');
  }
  if (addresses.length === 0 || addresses.some((a) => isPrivateIp(a.address))) {
    throw new Error('Domínio resolve para endereço privado.');
  }
  return parsed;
}

async function fetchSafeHtml(rawUrl: string): Promise<string> {
  let currentUrl = rawUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await validateUrl(currentUrl);
    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        Accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Redirecionamento inválido.');
      currentUrl = new URL(location, url).toString();
      continue;
    }

    if (!response.ok) throw new Error(`Falha ao acessar a página (${response.status}).`);

    const contentType = response.headers.get('content-type') || '';
    if (contentType && !contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      throw new Error('A URL não retornou uma página HTML.');
    }

    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_HTML_BYTES) throw new Error('Página muito grande para análise.');

    const html = await response.text();
    if (html.length > MAX_HTML_BYTES) throw new Error('Página muito grande para análise.');
    return html;
  }

  throw new Error('Muitos redirecionamentos.');
}

function extractJsonLdPrice($: cheerio.CheerioAPI): number {
  let found = 0;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found > 0) return;
    try {
      const parsed = JSON.parse($(el).contents().text());
      const candidates: any[] = Array.isArray(parsed) ? parsed : [parsed];
      if (parsed && Array.isArray(parsed['@graph'])) candidates.push(...parsed['@graph']);
      for (const item of candidates) {
        const offers = item?.offers;
        const offerList = Array.isArray(offers) ? offers : offers ? [offers] : [];
        for (const offer of offerList) {
          const price = parseFloat(String(offer?.price ?? offer?.lowPrice ?? '').replace(',', '.'));
          if (Number.isFinite(price) && price > 0) {
            found = price;
            return;
          }
        }
      }
    } catch {
      /* ignora JSON-LD malformado */
    }
  });
  return found;
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const { url } = await request.json();
    if (!url || typeof url !== 'string' || !url.trim().startsWith('http')) {
      return NextResponse.json({ error: 'URL inválida.' }, { status: 400 });
    }

    const html = await fetchSafeHtml(url.trim());
    const $ = cheerio.load(html);

    let titulo = $('meta[property="og:title"]').attr('content') || $('title').text() || '';
    const imagemUrl =
      $('meta[property="og:image"]').attr('content') ||
      $('#landingImage').attr('data-old-hires') ||
      $('#landingImage').attr('src') ||
      $('meta[name="twitter:image"]').attr('content') ||
      '';
    const descricao =
      $('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '';

    const urlObj = new URL(url.trim());
    const domain = urlObj.hostname.toLowerCase();
    let lojaFormatada = domain.replace('www.', '').split('.')[0];
    lojaFormatada = lojaFormatada.charAt(0).toUpperCase() + lojaFormatada.slice(1);

    let precoSugerido = 0;

    if (domain.includes('mercadolivre.com.br')) {
      lojaFormatada = 'Mercado Livre';
      titulo = titulo.replace(/- Mercado Livre$/, '').trim();
      const fraction = $('.ui-pdp-price__second-line .andes-money-amount__fraction').first().text().replace(/\./g, '');
      const cents = $('.ui-pdp-price__second-line .andes-money-amount__cents').first().text() || '00';
      if (fraction) precoSugerido = parseFloat(`${fraction}.${cents}`);
    } else if (domain.includes('amazon.com.br') || domain.includes('amzn.to')) {
      lojaFormatada = 'Amazon';
      titulo = titulo.replace(/\| Amazon\.com\.br$/, '').trim();
      const whole = $('.a-price-whole').first().text().replace(/\./g, '').replace(/,/g, '');
      const fraction = $('.a-fraction').first().text().replace(/\D/g, '') || '00';
      if (whole) precoSugerido = parseFloat(`${whole}.${fraction}`);
    } else {
      precoSugerido = extractJsonLdPrice($);

      if (precoSugerido === 0) {
        const priceMatch = html.match(/(?:R\$|BRL)\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i);
        if (priceMatch && priceMatch[1]) {
          precoSugerido = parseFloat(priceMatch[1].replace(/\./g, '').replace(',', '.'));
        }
      }
    }

    return NextResponse.json({
      titulo: titulo.trim(),
      descricao: descricao.trim(),
      imagemUrl,
      loja: lojaFormatada,
      urlOriginal: url.trim(),
      precoSugerido: Number.isFinite(precoSugerido) ? precoSugerido : 0,
    });
  } catch (error: any) {
    console.error('Erro no Scraper:', error?.message || error);
    return NextResponse.json(
      { error: error?.message || 'Não foi possível ler a página. Preencha os dados manualmente.' },
      { status: 422 }
    );
  }
}
