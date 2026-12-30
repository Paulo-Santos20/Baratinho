/**
 * Limpeza determinística de títulos de ofertas (sem custo e sem chamadas externas).
 * Adaptado conceitualmente de pega-oferta (MIT) — ver README "Inspirações open source".
 */

/** Siglas e marcas que devem permanecer em maiúsculas ao converter ALL CAPS para Title Case. */
const ACRONIMOS = new Set([
  'tv', 'ssd', 'hd', 'hdd', 'led', 'oled', 'qled', 'lcd', 'uhd', 'fhd',
  'usb', 'hdmi', 'rgb', 'cpu', 'gpu', 'ram', 'rom', 'nfc', 'gps', 'lte',
  'btu', 'btus', 'ip', 'ipx', 'ac', 'dc', 'pvc', 'dna', 'dvd', 'cd',
  'amd', 'lg', 'jbl', 'dji', 'hp', 'aoc', 'tcl',
]);

/** Grafia oficial de marcas/tecnologias com maiúsculas/minúsculas mistas. */
const EXCECOES_CASE: Record<string, string> = {
  iphone: 'iPhone',
  ipad: 'iPad',
  ipod: 'iPod',
  imac: 'iMac',
  macbook: 'MacBook',
  airpods: 'AirPods',
  airtag: 'AirTag',
  playstation: 'PlayStation',
  youtube: 'YouTube',
  whatsapp: 'WhatsApp',
  tiktok: 'TikTok',
  ifood: 'iFood',
  github: 'GitHub',
  linkedin: 'LinkedIn',
  nvme: 'NVMe',
  pcie: 'PCIe',
  wifi: 'WiFi',
};

/** Conectivos que ficam em minúsculas no meio do título. */
const PALAVRAS_MINUSCULAS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'com', 'para', 'sem', 'em',
  'a', 'o', 'as', 'os', 'no', 'na', 'nos', 'nas', 'por', 'ou',
]);

/** Frases de marketing que não agregam informação ao produto. */
const PADROES_MARKETING: RegExp[] = [
  /\bpromo[cç][aã]o\b/gi,
  /\bpromo\b/gi,
  /\bfrete\s+gr[aá]tis\b/gi,
  /\bawin\b/gi,
  /\boferta(?:\s+rel[aâ]mpago)?\b/gi,
  /\bimperd[ií]vel\b/gi,
  /\bmenor\s+pre[cç]o\b/gi,
  /\baproveite(?:\s+j[aá])?\b/gi,
  /\bcompre\s+agora\b/gi,
  /\bsuper\s+desconto\b/gi,
  /\bdesconto\b/gi,
  /\bliquida[cç][aã]o\b/gi,
  /\bqueima\s+de\s+estoque\b/gi,
  /\bestoque\s+limitado\b/gi,
];

function escaparRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function capitalizarParte(parte: string, ehPrimeiraPalavra: boolean): string {
  if (!parte) return parte;
  // Palavras com dígitos (4K, 128GB, 220V, G305, 4.0) mantêm a grafia;
  // medidas de peso/volume comuns ficam em minúsculas ("600ML" -> "600ml").
  if (/\d/.test(parte)) {
    return parte.replace(/^(\d+(?:[.,]\d+)?)(ML|KG)$/i, (_, numero: string, unidade: string) => {
      return numero + unidade.toLowerCase();
    });
  }

  const letras = parte.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g);
  if (!letras) return parte;
  const limpa = letras.join('');
  const chave = limpa.toLowerCase();

  const excecao = EXCECOES_CASE[chave];
  if (excecao) return parte.replace(limpa, excecao);

  if (ACRONIMOS.has(chave)) return parte.replace(limpa, limpa.toUpperCase());

  if (!ehPrimeiraPalavra && PALAVRAS_MINUSCULAS.has(chave)) return parte.toLowerCase();

  if (limpa.length === 1) return parte.replace(limpa, limpa.toUpperCase());

  return parte
    .toLowerCase()
    .replace(/(^|[^A-Za-zÀ-ÖØ-öø-ÿ])([A-Za-zÀ-ÖØ-öø-ÿ])/g, (_, prefixo: string, letra: string) => {
      return prefixo + letra.toUpperCase();
    });
}

/** Converte um título em Title Case, preservando siglas, marcas e códigos. */
export function paraTitleCase(texto: string): string {
  const palavras = String(texto || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  return palavras
    .map((palavra, index) => {
      const partes = palavra.split(/([-/])/);
      return partes
        .map((parte, parteIndex) => {
          if (parteIndex % 2 === 1) return parte;
          const ehPrimeira = index === 0 && parteIndex === 0;
          return capitalizarParte(parte, ehPrimeira);
        })
        .join('');
    })
    .join(' ');
}

function estaTudoMaiusculo(texto: string): boolean {
  const letras = texto.match(/[A-Za-zÀ-ÖØ-öø-ÿ]/g) || [];
  if (letras.length < 4) return false;
  let maiusculas = 0;
  let minusculas = 0;
  for (const letra of letras) {
    const up = letra.toUpperCase();
    const low = letra.toLowerCase();
    if (up === low) continue;
    if (letra === up) maiusculas++;
    else if (letra === low) minusculas++;
  }
  const total = maiusculas + minusculas;
  if (total === 0) return false;
  // Tudo em caixa alta ou com no máximo 2 letras minúsculas (ex.: marca curta).
  return minusculas === 0 || (maiusculas / total >= 0.9 && minusculas <= 2);
}

/**
 * Limpa o título de uma oferta:
 * - colapsa espaços;
 * - remove frases de marketing ("PROMOÇÃO", "FRETE GRÁTIS", "AWIN"...);
 * - remove o nome da loja quando aparece como segmento repetido;
 * - converte títulos TODOS EM MAIÚSCULAS para Title Case preservando siglas/modelos.
 */
export function limparTitulo(titulo: string, opcoes: { loja?: string | null } = {}): string {
  const original = String(titulo || '')
    .replace(/[\u00a0\u200b-\u200d\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  if (!original) return '';

  let texto = original;

  for (const padrao of PADROES_MARKETING) {
    texto = texto.replace(padrao, ' ');
  }

  const loja = String(opcoes.loja || '').replace(/\s+/g, ' ').trim();
  if (loja.length >= 2) {
    const esc = escaparRegex(loja);
    // Só separadores fortes: vírgula/ponto e vírgula podem fazer parte de
    // descrições do produto e não devem virar corte do nome da loja.
    const separador = '[-|–—/]';
    // Remove o nome da loja apenas quando aparece como segmento isolado
    // (ex.: "Produto - Loja", "Loja - Produto"), sem afetar marcas no meio do título.
    texto = texto.replace(
      new RegExp(`(^|\\s*${separador}\\s*)${esc}(?=\\s*${separador}|$)`, 'gi'),
      ' '
    );
  }

  texto = texto
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/(?:\s*[-|–—,;/]\s*){2,}/g, ' - ')
    .replace(/^[\s|,;/–—-]+/, '')
    .replace(/[\s|,;/–—-]+$/, '')
    .replace(/\s+([,;])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!texto) texto = original;
  if (estaTudoMaiusculo(texto)) texto = paraTitleCase(texto);
  if (!texto) return original;

  return texto.slice(0, 200).trim();
}
