import type { OfertaSerializada } from './offers-server';

export type OrdemOfertas = 'relevancia' | 'recentes' | 'menor_preco' | 'destaques';

export const ORDENS_OFERTAS: OrdemOfertas[] = ['relevancia', 'recentes', 'menor_preco', 'destaques'];

export function normalizarTextoBusca(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function compactar(value: string): string {
  return normalizarTextoBusca(value).replace(/[^a-z0-9]+/g, '');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Aceita os nomes usados na busca (`destaques`) e na API (`nota`). */
export function normalizarOrdem(valor: string | null | undefined, padrao: OrdemOfertas = 'recentes'): OrdemOfertas {
  const bruto = (valor || '').trim().toLowerCase();
  if (bruto === 'nota') return 'destaques';
  if ((ORDENS_OFERTAS as string[]).includes(bruto)) return bruto as OrdemOfertas;
  return padrao;
}

export function calcularRelevancia(oferta: OfertaSerializada, termos: string[]): number {
  let score = 0;
  const tituloNormalizado = normalizarTextoBusca(oferta.titulo || '');
  const categoriaNormalizada = normalizarTextoBusca(oferta.categoria || '');

  termos.forEach((termo) => {
    if (categoriaNormalizada === termo || categoriaNormalizada.includes(termo)) score += 50;

    try {
      const regexPalavraExata = new RegExp(`\\b${escapeRegExp(termo)}\\b`, 'i');
      if (regexPalavraExata.test(tituloNormalizado)) score += 30;
      else if (tituloNormalizado.includes(termo)) score += 10;
    } catch {
      if (tituloNormalizado.includes(termo)) score += 10;
    }
  });

  if (oferta.hot) score += 5;
  score += (oferta.comentarios || 0) * 2 + (oferta.likesCount || 0);

  return score;
}

export interface ConsultaOfertasOptions {
  q?: string | null;
  categoria?: string | null;
  loja?: string | null;
  ordem?: string | null;
  ocultarEncerradas?: boolean;
  pagina?: number | string | null;
  porPagina?: number;
}

export interface ResultadoConsultaOfertas {
  itens: OfertaSerializada[];
  total: number;
  pagina: number;
  porPagina: number;
  totalPaginas: number;
  ordem: OrdemOfertas;
}

/**
 * Filtro, ordenação e paginação compartilhados entre a página /busca e a API v1.
 * Mantém o comportamento original da busca (relevância, recentes, preço, nota).
 */
export function consultarOfertas(
  ofertas: OfertaSerializada[],
  opts: ConsultaOfertasOptions = {}
): ResultadoConsultaOfertas {
  const ordem = normalizarOrdem(opts.ordem, 'recentes');
  const porPaginaBruto = Math.floor(Number(opts.porPagina) || 20);
  const porPagina = Math.max(1, Math.min(100, porPaginaBruto));
  const q = typeof opts.q === 'string' ? opts.q.slice(0, 100) : '';
  const termos = normalizarTextoBusca(q).split(/\s+/).filter((t) => t.length > 0);
  const categoria = typeof opts.categoria === 'string' ? compactar(opts.categoria) : '';
  const loja = typeof opts.loja === 'string' ? compactar(opts.loja) : '';
  const ocultarEncerradas = opts.ocultarEncerradas !== false;

  let resultados = ocultarEncerradas ? ofertas.filter((oferta) => oferta.ativa !== false) : [...ofertas];

  if (categoria) {
    resultados = resultados.filter(
      (oferta) => compactar(oferta.categoriaSlug || oferta.categoria || '') === categoria
    );
  }

  if (loja) {
    resultados = resultados.filter((oferta) => compactar(oferta.loja || '').includes(loja));
  }

  if (termos.length > 0) {
    resultados = resultados.filter((oferta) => {
      const textoCompleto = normalizarTextoBusca(
        `${oferta.titulo || ''} ${oferta.loja || ''} ${oferta.categoria || ''}`
      );
      return termos.every((termo) => textoCompleto.includes(termo));
    });
  }

  resultados.sort((a, b) => {
    if (ordem === 'relevancia') {
      const relA = calcularRelevancia(a, termos);
      const relB = calcularRelevancia(b, termos);
      if (relA !== relB) return relB - relA;
      return b.dataCriacao - a.dataCriacao;
    }
    if (ordem === 'menor_preco') return a.preco - b.preco;
    if (ordem === 'destaques') {
      const notaDiff = (b.nota || 0) - (a.nota || 0);
      if (notaDiff !== 0) return notaDiff;
      return b.dataCriacao - a.dataCriacao;
    }
    return b.dataCriacao - a.dataCriacao;
  });

  const total = resultados.length;
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  const paginaInformada = Math.floor(Number(opts.pagina) || 1);
  const pagina = Math.min(Math.max(1, paginaInformada), totalPaginas);
  const inicio = (pagina - 1) * porPagina;
  const itens = resultados.slice(inicio, inicio + porPagina);

  return { itens, total, pagina, porPagina, totalPaginas, ordem };
}
