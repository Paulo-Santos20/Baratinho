import { slugify } from './slug';

const CATEGORY_LABELS: Record<string, string> = {
  smartphones: 'Smartphones',
  celulares: 'Celulares',
  informatica: 'Informática',
  eletronicos: 'Eletrônicos',
  eletrodomesticos: 'Eletrodomésticos',
  casa: 'Casa',
  'casa-e-cozinha': 'Casa e Cozinha',
  'casa-e-decoracao': 'Casa e Decoração',
  games: 'Games',
  'moda-e-acessorios': 'Moda e Acessórios',
  moda: 'Moda',
  beleza: 'Beleza',
  'saude-e-beleza': 'Saúde e Beleza',
  esportes: 'Esportes',
  'esporte-e-lazer': 'Esporte e Lazer',
  brinquedos: 'Brinquedos',
  ferramentas: 'Ferramentas',
  pet: 'Pet',
  petshop: 'Pet',
  livros: 'Livros',
  ofertas: 'Ofertas',
  geral: 'Geral',
};

/**
 * Normaliza o nome da categoria vindo de feeds/API ou do admin.
 * Mantém um rótulo legível e retorna também o slug canônico para URLs.
 */
export function normalizeCategory(raw?: string | null): { nome: string; slug: string } {
  const original = (raw || '').toString().trim();
  if (!original) return { nome: 'Ofertas', slug: 'ofertas' };

  // Categorias que vieram como ID numérico ou código estranho viram "Ofertas"
  if (/^\d+$/.test(original)) return { nome: 'Ofertas', slug: 'ofertas' };

  const slug = slugify(original);
  const label = CATEGORY_LABELS[slug];
  if (label) return { nome: label, slug };

  const nome = original
    .split(/\s+/)
    .map((word) =>
      word.length <= 2 && word === word.toLowerCase() ? word : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    )
    .join(' ');

  return { nome, slug };
}

/** Converte o slug da URL de volta para o nome legível da categoria. */
export function categoryNameFromSlug(slug: string): string {
  const decoded = decodeURIComponent(slug || '');
  const normalizedSlug = slugify(decoded);
  if (CATEGORY_LABELS[normalizedSlug]) return CATEGORY_LABELS[normalizedSlug];
  const words = decoded.replace(/-/g, ' ').trim();
  if (!words) return 'Ofertas';
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const AWIN_GOOGLE_CATEGORY_IDS: Record<string, string> = {
  '166': 'Moda e Acessórios',
  '167': 'Moda e Acessórios',
  '188': 'Moda e Acessórios',
  '201': 'Moda e Acessórios',
  '222': 'Eletrônicos',
  '227': 'Eletrônicos',
};

/**
 * Deduz a categoria canônica a partir dos dados de um produto Awin
 * (categoria Google, tipo de produto, título e nome do anunciante).
 */
export function mapAwinCategory(input: {
  googleCategory?: string | null;
  productType?: string | null;
  title?: string | null;
  advertiserName?: string | null;
}): string {
  const raw = [input.googleCategory, input.productType, input.title]
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const rules: Array<[RegExp, string]> = [
    [/\b(console|playstation|xbox|nintendo|videogame)\b/, 'Games'],
    [
      /\b(tenis|calcado|sapato|chinelo|sandalia|camiseta|camisa|calca|bermuda|vestido|roupa|moda|brinco|aneis|anel|colar|pulseira|pingente|relogio|joia|joias|bolsa|mochila|meia|jaqueta|moletom|regata|shorts|cueca|sutia|biquini|oculos)\b/,
      'Moda e Acessórios',
    ],
    [
      /\b(hardware|perifericos?|notebook|laptop|computador|memoria|processador|placa|ssd|pen drive|monitor|teclado|mouse|roteador|impressora|headset|webcam|gabinete|cooler|water cooler|streamer|informatica)\b/,
      'Informática',
    ],
    [
      /\b(celular|smartphone|iphone|tablet|smartwatch|carregador|power bank)\b/,
      'Smartphones',
    ],
    [
      /\b(tv|televis|caixa de som|fone|audio|camera|eletronicos?|soundbar|projetor)\b/,
      'Eletrônicos',
    ],
    [
      /\b(geladeira|fogao|micro-ondas|liquidificador|aspirador|ventilador|ar condicionado|cafeteira|air fryer|maquina de lavar|eletrodomesticos?|forno|freezer)\b/,
      'Eletrodomésticos',
    ],
    [/\b(cozinha|decoracao|cama|mesa|banheiro|panelas|enxoval)\b/, 'Casa e Cozinha'],
    [/\b(esporte|academia|corrida|futebol|suplemento|whey|creatina|bicicleta|natacao)\b/, 'Esportes'],
    [/\b(beleza|perfume|maquiagem|cabelo|skincare|cosmetico)\b/, 'Beleza'],
    [/\b(ferramentas?|furadeira|parafusadeira|broca|serra|chave)\b/, 'Ferramentas'],
    [/\b(brinquedos?|boneca|lego)\b/, 'Brinquedos'],
    [/\b(racao|cachorro|gato|petshop)\b/, 'Pet'],
    [/\b(livros?)\b/, 'Livros'],
  ];

  for (const [pattern, category] of rules) {
    if (pattern.test(raw)) return category;
  }

  const googleId = (input.googleCategory || '').trim();
  if (AWIN_GOOGLE_CATEGORY_IDS[googleId]) return AWIN_GOOGLE_CATEGORY_IDS[googleId];

  const advertiser = (input.advertiserName || '').toLowerCase();
  if (advertiser.includes('kabum')) return 'Informática';
  if (/(nike|vivara|studioz|puma|eurorelogios|c&a)/.test(advertiser)) return 'Moda e Acessórios';
  if (/\blg\b/.test(advertiser)) return 'Eletrônicos';
  return 'Ofertas';
}

export const COMMON_CATEGORIES = [
  'Ofertas',
  'Smartphones',
  'Informática',
  'Eletrônicos',
  'Eletrodomésticos',
  'Casa e Cozinha',
  'Games',
  'Moda e Acessórios',
  'Beleza',
  'Esportes',
  'Brinquedos',
  'Ferramentas',
  'Pet',
  'Livros',
  'Geral',
];
