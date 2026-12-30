/**
 * Regras puras para reconhecer o mesmo produto entre lojas diferentes e
 * calcular preço unitário (R$/kg, R$/L, R$/un).
 *
 * - GTIN (8, 12, 13 ou 14 dígitos) tem prioridade como chave.
 * - Sem GTIN, usa o hash dos tokens significativos do título (mínimo 3).
 * - Nada aqui acessa rede, banco ou relógio: funções determinísticas e testáveis.
 */

export type UnidadeBase = 'kg' | 'L' | 'un';

export interface UnidadeExtraida {
  /** Quantidade já convertida para a unidade base (ex.: 500ml -> 0.5 L). */
  quantidadeBase: number;
  unidade: UnidadeBase;
}

export interface PrecoUnidade {
  /** Preço por unidade base, arredondado em 2 casas. */
  valor: number;
  unidade: UnidadeBase;
  /** Ex.: "R$ 39,90/kg", "R$ 12,50/L", "R$ 2,49/un". */
  rotulo: string;
}

export interface OpcoesTitulo {
  loja?: string | null;
}

const TAMANHOS_GTIN = new Set([8, 12, 13, 14]);

const STOPWORDS = new Set([
  // conectores
  'a', 'o', 'as', 'os', 'e', 'ou', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'nos', 'nas',
  'com', 'para', 'por', 'sem', 'ao', 'aos', 'um', 'uma',
  'the', 'and', 'with', 'of', 'to', 'for',
  // marketing
  'promocao', 'promocoes', 'promo', 'oferta', 'ofertas', 'ofertao',
  'original', 'originalmente', 'lacrado', 'lacrada', 'lacrados', 'lacradas',
  'novo', 'nova', 'novos', 'novas',
  'frete', 'gratis', 'gratuito', 'gratuita',
  'imperdivel', 'desconto', 'descontos', 'aproveite', 'compre',
  // medida de tela que acompanha o número (não deve diferenciar o produto)
  'polegadas', 'polegada', 'pol',
  // nomes de marketplaces/lojas que costumam aparecer no título (remoção simétrica
  // entre lojas diferentes; marcas de fabricante não são removidas só por serem loja)
  'mercado', 'livre', 'amazon', 'shopee', 'magalu', 'magazine', 'luiza',
  'americanas', 'casas', 'bahia', 'aliexpress', 'walmart', 'carrefour',
  'kabum', 'submarino', 'netshoes', 'dafiti', 'centauro', 'renner', 'riachuelo',
  'awin',
]);

const CORES = new Set([
  'preto', 'preta', 'pretos', 'pretas',
  'branco', 'branca', 'brancos', 'brancas',
  'azul', 'azuis', 'vermelho', 'vermelha', 'vermelhos', 'vermelhas',
  'verde', 'verdes', 'amarelo', 'amarela', 'amarelos', 'amarelas',
  'rosa', 'rosas', 'roxo', 'roxa', 'roxos', 'roxas', 'lilas',
  'cinza', 'cinzas', 'marrom', 'marrons', 'bege',
  'dourado', 'dourada', 'prata', 'prateado', 'prateada',
  'laranja', 'laranjas', 'transparente', 'transparentes', 'grafite',
  'black', 'white', 'blue', 'red', 'green', 'pink', 'purple',
  'gray', 'grey', 'silver', 'gold',
]);

const TAMANHOS = new Set([
  'tamanho', 'tamanhos', 'pp', 'p', 'm', 'g', 'gg', 'xg', 'xxg', 'exg', 'eg',
]);

const ALIASES_UNIDADE: Record<string, string> = {
  unidades: 'un', unidade: 'un', unid: 'un', und: 'un', unds: 'un', un: 'un',
  capsulas: 'un', capsula: 'un', caps: 'un',
  comprimidos: 'un', comprimido: 'un', comps: 'un',
  rolos: 'un', rolo: 'un',
  folhas: 'un', folha: 'un',
  litros: 'l', litro: 'l',
  mililitros: 'ml', mililitro: 'ml',
  quilogramas: 'kg', quilograma: 'kg', quilos: 'kg', quilo: 'kg', kilos: 'kg', kilo: 'kg',
  gramas: 'g', grama: 'g',
  miligramas: 'mg', miligrama: 'mg',
};

function somenteDigitos(valor: string): string {
  return valor.replace(/\D+/g, '');
}

/**
 * Extrai um GTIN válido (8, 12, 13 ou 14 dígitos) de um campo dedicado ou de
 * um texto que traga o rótulo "EAN"/"GTIN" (ex.: "EAN: 7891234567895").
 */
export function extrairGtin(valor?: unknown): string | null {
  if (valor === null || valor === undefined || valor === false) return null;
  const bruto = String(valor).trim();
  if (!bruto) return null;

  // Campo dedicado: apenas dígitos (com espaços, pontos ou traços separadores).
  if (/^[\d\s.\-]+$/.test(bruto)) {
    const digitos = somenteDigitos(bruto);
    return TAMANHOS_GTIN.has(digitos.length) ? digitos : null;
  }

  // Título/descrição com rótulo explícito: "EAN 789...", "GTIN-13: 789...", etc.
  const regex = /\b(?:ean|gtin)(?:[\s-]?(?:8|12|13|14))?\s*[:#=-]?\s*([0-9][0-9\s.\-]{5,20}[0-9])/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(bruto)) !== null) {
    const digitos = somenteDigitos(match[1]);
    if (TAMANHOS_GTIN.has(digitos.length)) return digitos;
  }

  return null;
}

function normalizarBase(texto: string): string {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Texto em minúsculas, sem acentos e com espaços colapsados (para comparações de loja etc.). */
export function normalizarTexto(texto: string): string {
  return normalizarBase(texto).replace(/\s+/g, ' ').trim();
}

function tokensDaLoja(loja?: string | null): Set<string> {
  const set = new Set<string>();
  if (!loja) return set;
  const normalizada = normalizarBase(loja).trim();
  // Só remove tokens de loja que sejam marketplaces conhecidos (já em STOPWORDS).
  // Remover tokens arbitrários da loja quebraria a simetria quando a loja tem o
  // mesmo nome de uma marca do produto (ex.: "Nike" vendendo "Tênis Nike").
  if (/^awin\b/.test(normalizada)) set.add('awin');
  return set;
}

function tokenizarTitulo(titulo: string): string[] {
  const base = normalizarBase(titulo)
    // Separa número e unidade coladas para "1kg" e "1 kg" gerarem os mesmos tokens.
    .replace(
      /(\d)(kg|quilogramas?|quilos?|kilos?|mg|gramas?|g|mililitros?|ml|litros?|l|unidades?|un|gb|tb|mb)\b/g,
      '$1 $2'
    );

  return base
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((token) => ALIASES_UNIDADE[token] || token);
}

function tokensSignificativos(titulo: string, loja?: string | null): string[] {
  const lojaTokens = tokensDaLoja(loja);
  return tokenizarTitulo(titulo).filter((token) => {
    if (STOPWORDS.has(token)) return false;
    if (CORES.has(token) || TAMANHOS.has(token)) return false;
    if (lojaTokens.has(token)) return false;
    // Descarta letras soltas (conectores/sufixos), mas mantém números soltos (ex.: "iPhone 9").
    if (token.length === 1 && /[a-z]/.test(token)) return false;
    return true;
  });
}

/**
 * Normaliza o título para comparação: minúsculas, sem acentos/pontuação,
 * sem stopwords de marketing, nomes de marketplaces/lojas conhecidos e
 * variações de cor/tamanho.
 */
export function normalizarTitulo(titulo: string, opcoes: OpcoesTitulo = {}): string {
  return tokensSignificativos(titulo, opcoes.loja).join(' ');
}

/** Hash determinístico (dois FNV-1a de 32 bits) em hexadecimal. */
function hashTexto(texto: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < texto.length; i++) {
    const code = texto.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

/**
 * Chave estável do produto:
 * - `gtin:<digitos>` quando há GTIN (campo dedicado ou "EAN"/"GTIN" no título);
 * - `titulo:<hash>` quando o título normalizado tem ao menos 3 tokens significativos;
 * - `undefined` quando não há informação suficiente para comparar com segurança.
 */
export function gerarChaveProduto(
  titulo: string,
  opcoes: { gtin?: string | null; loja?: string | null } = {}
): string | undefined {
  const gtin = extrairGtin(opcoes.gtin) || extrairGtin(titulo);
  if (gtin) return `gtin:${gtin}`;

  const tokens = Array.from(new Set(tokensSignificativos(titulo, opcoes.loja))).sort();
  if (tokens.length < 3) return undefined;
  return `titulo:${hashTexto(tokens.join(' '))}`;
}

function parseNumeroBr(raw: string): number {
  let texto = raw.trim();
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(texto)) {
    texto = texto.replace(/\./g, '').replace(',', '.');
  } else {
    texto = texto.replace(',', '.');
  }
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : NaN;
}

const NUMERO = '\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?|\\d+(?:[.,]\\d+)?';

interface MatchUnidade {
  index: number;
  quantidade: number;
  unidade: UnidadeBase;
}

/**
 * Produtos em que número + unidade costuma ser especificação/capacidade do
 * aparelho (ex.: "Fritadeira 8 Litros", "Lavadora 12kg", "Smartphone 5G 128GB")
 * e não uma quantidade vendida — nesses casos o preço unitário enganaria.
 */
const CONTEXTO_NAO_UNIDADE = new RegExp(
  '\\b(' +
    [
      'smartphone', 'celular', 'tablet', 'notebook', 'iphone', 'galaxy', 'redmi', 'realme',
      'xiaomi', 'poco', 'motorola', 'samsung', 'apple', 'ipad', '5g', '4g', '3g', 'gb', 'tb', 'ram',
      'frigobar', 'geladeira', 'refrigerador', 'freezer', 'cervejeira', 'adega',
      'lavadora', 'lava e seca', 'maquina de lavar', 'air fryer', 'fritadeira',
      'forno', 'micro-ondas', 'microondas', 'cafeteira', 'liquidificador',
      'aspirador', 'purificador', 'bebedouro', 'ar condicionado', 'climatizador',
      'umidificador', 'televisao', 'smart tv', 'tv', 'monitor', 'soundbar',
      'pen drive', 'pendrive', 'usb', 'ssd', 'hd', 'memoria', 'cartao', 'processador',
      'ryzen', 'intel', 'placa de video', 'placa-mae', 'nobreak', 'roteador', 'modem',
      'impressora', 'scanner', 'console', 'playstation', 'xbox', 'nintendo',
      'headset', 'fone', 'mouse', 'teclado', 'webcam', 'caixa de som',
      'mochila', 'bolsa', 'mala', 'bomba', 'piscina', 'caixa dagua', 'reservatorio',
    ].join('|') +
    ')\\b'
);

function coletarMatches(titulo: string): MatchUnidade[] {
  const texto = normalizarBase(titulo);
  const matches: MatchUnidade[] = [];

  if (/\b\d+\s*[x×]\s*\d/.test(texto)) {
    // Ex.: "2x 500ml" / "3 x 1L": a multiplicação deixaria o cálculo ambíguo.
    return [];
  }
  if (/\b\d+\s*\+\s*\d+\b/.test(texto)) {
    // Ex.: "(1+1) 50ml": pacote combinado torna a quantidade ambígua.
    return [];
  }
  if (CONTEXTO_NAO_UNIDADE.test(texto)) {
    return [];
  }

  const peso = new RegExp(`\\b(${NUMERO})\\s*(kg|quilogramas?|quilos?|kilos?|mg|g|gramas?)\\b`, 'g');
  let m: RegExpExecArray | null;
  while ((m = peso.exec(texto)) !== null) {
    const quantidade = parseNumeroBr(m[1]);
    if (!Number.isFinite(quantidade) || quantidade <= 0) continue;
    const unidadeTxt = m[2];
    let quantidadeBase = quantidade;
    if (unidadeTxt === 'g' || unidadeTxt.startsWith('grama')) quantidadeBase = quantidade / 1000;
    else if (unidadeTxt === 'mg') quantidadeBase = quantidade / 1_000_000;
    matches.push({ index: m.index, quantidade: quantidadeBase, unidade: 'kg' });
  }

  const volume = new RegExp(`\\b(${NUMERO})\\s*(ml|mililitros?|l|litros?)\\b`, 'g');
  while ((m = volume.exec(texto)) !== null) {
    const quantidade = parseNumeroBr(m[1]);
    if (!Number.isFinite(quantidade) || quantidade <= 0) continue;
    const unidadeTxt = m[2];
    const quantidadeBase = unidadeTxt === 'ml' || unidadeTxt.startsWith('mililitro') ? quantidade / 1000 : quantidade;
    matches.push({ index: m.index, quantidade: quantidadeBase, unidade: 'L' });
  }

  const contagem = new RegExp(
    `\\b(${NUMERO})\\s*(unidades?|unid|unds?|un|capsulas?|caps?|comprimidos?|comps?|rolos?|folhas?)\\b`,
    'g'
  );
  while ((m = contagem.exec(texto)) !== null) {
    const quantidade = parseNumeroBr(m[1]);
    if (!Number.isFinite(quantidade) || quantidade <= 0) continue;
    matches.push({ index: m.index, quantidade, unidade: 'un' });
  }

  return matches;
}

/**
 * Extrai a quantidade/unidade base do título. Só retorna quando há uma única
 * correspondência clara; títulos ambíguos (duas unidades, "2x 500ml") => null.
 */
export function extrairUnidade(titulo: string): UnidadeExtraida | null {
  const matches = coletarMatches(titulo);
  if (matches.length !== 1) return null;
  const [match] = matches;
  if (!Number.isFinite(match.quantidade) || match.quantidade <= 0) return null;
  return { quantidadeBase: match.quantidade, unidade: match.unidade };
}

function formatarNumeroBr(valor: number): string {
  const [inteiro, decimal] = valor.toFixed(2).split('.');
  const inteiroFormatado = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${inteiroFormatado},${decimal}`;
}

/**
 * Calcula o preço unitário (R$/kg, R$/L ou R$/un) quando o título informa uma
 * quantidade clara. Caso contrário retorna null (não exibe nada).
 */
export function calcularPrecoUnidade(titulo: string, preco: number): PrecoUnidade | null {
  if (!Number.isFinite(preco) || preco <= 0) return null;
  const unidade = extrairUnidade(titulo);
  if (!unidade || unidade.quantidadeBase <= 0) return null;
  const valor = Math.round((preco / unidade.quantidadeBase) * 100) / 100;
  if (!Number.isFinite(valor) || valor <= 0) return null;
  const rotulo = `R$ ${formatarNumeroBr(valor)}/${unidade.unidade}`;
  return { valor, unidade: unidade.unidade, rotulo };
}

/** Compara duas ofertas pelo preço dentro da faixa de ±35% (evita juntar acessório com produto principal). */
export function precoDentroDaFaixa(preco: number, precoReferencia: number, tolerancia = 0.35): boolean {
  if (!Number.isFinite(preco) || !Number.isFinite(precoReferencia) || preco <= 0 || precoReferencia <= 0) {
    return false;
  }
  return preco >= precoReferencia * (1 - tolerancia) && preco <= precoReferencia * (1 + tolerancia);
}
