export interface StoreLike {
  loja?: string | null;
  lojaLogoUrl?: string | null;
  lojaUrl?: string | null;
  urlAfiliado?: string | null;
}

// Domínios oficiais das lojas/anunciantes mais usados.
// A chave é o nome da loja normalizado (minúsculo, sem acentos e com espaços simples).
const STORE_DOMAINS: Record<string, string> = {
  'kabum': 'kabum.com.br',
  'kabum br': 'kabum.com.br',
  'nike': 'nike.com.br',
  'nike br': 'nike.com.br',
  'vivara': 'vivara.com.br',
  'vivara br': 'vivara.com.br',
  'studioz': 'stz.com.br',
  'studioz br': 'stz.com.br',
  'lg': 'lg.com',
  'lg br': 'lg.com',
  'mercado livre': 'mercadolivre.com.br',
  'amazon': 'amazon.com.br',
  'shopee': 'shopee.com.br',
  'aliexpress': 'aliexpress.com',
  'c a': 'cea.com.br',
  'cea': 'cea.com.br',
  'olympikus': 'olympikus.com.br',
  'olympikus br': 'olympikus.com.br',
  'puma': 'puma.com',
  'puma br': 'puma.com',
  'eurorelogios': 'eurorelogios.com.br',
  'soldiers nutrition': 'soldiersnutrition.com.br',
  'friopecas': 'www.friopecas.com.br',
  'friopecas paraiba': 'www.friopecas.com.br',
  'webfonesio': 'webfones.com.br',
  'drogasmil': 'drogasmil.com.br',
  'drogariarosario': 'drogariarosario.com.br',
  'integralmedica': 'drogariarosario.com.br',
  'candide': 'candide.com.br',
  'promofarma': 'promofarma.com.br',
  'ferramentas kennedy': 'ferramentaskennedy.com.br',
  'copafer': 'copafer.com.br',
  'amoedo br': 'amoedo.com.br',
  'toymania': 'toymania.com.br',
};

export function normalizeStoreKey(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanHostname(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function domainFromUrl(value?: string | null): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

    const host = cleanHostname(parsed.hostname);
    if (!host || host.includes(' ')) return null;

    // Links da Awin guardam o destino real no parâmetro `ued`.
    const ued = parsed.searchParams.get('ued');
    if (ued) {
      try {
        const dest = new URL(ued);
        if (dest.protocol === 'http:' || dest.protocol === 'https:') {
          const destHost = cleanHostname(dest.hostname);
          if (destHost.includes('.')) return destHost;
        }
      } catch {
        // mantém o host do link original
      }
    }

    // Links de rede de afiliados não identificam a loja.
    if (/(^|\.)awin1\.com$/.test(host)) return null;
    if (/(^|\.)lomadee\.com(\.br)?$/.test(host)) return null;

    return host.includes('.') ? host : null;
  } catch {
    return null;
  }
}

export function getStoreDomain(deal: StoreLike): string {
  const explicit = deal.lojaUrl?.trim();
  if (explicit) {
    if (/^https?:\/\//i.test(explicit)) {
      const fromExplicit = domainFromUrl(explicit);
      if (fromExplicit) return fromExplicit;
    } else {
      const host = cleanHostname(explicit.split('/')[0]);
      if (host.includes('.')) return host;
    }
  }

  const key = normalizeStoreKey(deal.loja);
  if (key && STORE_DOMAINS[key]) return STORE_DOMAINS[key];

  const fromUrl = domainFromUrl(deal.urlAfiliado);
  if (fromUrl) return fromUrl;

  if (key) return `${key.replace(/\s+/g, '')}.com.br`;
  return '';
}

export function getStoreLogoUrl(deal: StoreLike): string {
  const custom = deal.lojaLogoUrl?.trim();
  if (custom) return custom;
  const domain = getStoreDomain(deal);
  if (!domain) return '';
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`;
}

export function getStoreInitial(loja?: string | null): string {
  const name = String(loja || '').trim();
  if (!name) return 'L';
  const first = name.charAt(0).toUpperCase();
  return /[A-Z0-9]/.test(first) ? first : 'L';
}
