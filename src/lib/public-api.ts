import 'server-only';
import { getActiveCoupons, getOfertasMesmoProduto, getOfferBySlug, getRecentOffers, type OfertaSerializada } from './offers-server';
import { consultarOfertas } from './offers-query';
import { slugLoja } from './coupons';
import { getCommitAtual, getSaudeSistema, type SaudeSistema } from './health';

export const API_LIMITE_PADRAO = 20;
export const API_LIMITE_MAXIMO = 50;

export interface ParametrosBuscaPublica {
  q?: string | null;
  categoria?: string | null;
  loja?: string | null;
  ordem?: string | null;
  limite?: number | string | null;
  pagina?: number | string | null;
}

export interface RespostaBuscaPublica {
  ofertas: OfertaSerializada[];
  paginacao: {
    pagina: number;
    limite: number;
    total: number;
    totalPaginas: number;
  };
  ordem: string;
}

export interface RespostaOfertaPublica {
  oferta: OfertaSerializada;
  ofertasMesmoProduto: OfertaSerializada[];
}

export interface RespostaCuponsPublica {
  cupons: OfertaSerializada[];
  total: number;
}

export interface RespostaStatusPublica extends SaudeSistema {
  commit: string | null;
}

export function normalizarLimiteApi(valor: unknown): number {
  const n = Math.floor(Number(valor));
  if (!Number.isFinite(n)) return API_LIMITE_PADRAO;
  return Math.min(API_LIMITE_MAXIMO, Math.max(1, n));
}

export function normalizarPaginaApi(valor: unknown): number {
  const n = Math.floor(Number(valor));
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function textoOpcional(valor: unknown, max = 100): string | undefined {
  if (typeof valor !== 'string') return undefined;
  const limpo = valor.trim().slice(0, max);
  return limpo || undefined;
}

export async function buscarOfertasPublicas(params: ParametrosBuscaPublica = {}): Promise<RespostaBuscaPublica> {
  const limite = normalizarLimiteApi(params.limite);
  const pagina = normalizarPaginaApi(params.pagina);
  const ordem = typeof params.ordem === 'string' ? params.ordem : undefined;

  const todas = await getRecentOffers(500);
  const agora = Date.now();
  const publicas = todas.filter(
    (oferta) => oferta.ativa !== false && !oferta.expirada && oferta.dataCriacao <= agora
  );

  const consulta = consultarOfertas(publicas, {
    q: textoOpcional(params.q, 100),
    categoria: textoOpcional(params.categoria, 80),
    loja: textoOpcional(params.loja, 80),
    ordem,
    ocultarEncerradas: true,
    pagina,
    porPagina: limite,
  });

  return {
    ofertas: consulta.itens,
    paginacao: {
      pagina: consulta.pagina,
      limite,
      total: consulta.total,
      totalPaginas: consulta.totalPaginas,
    },
    ordem: consulta.ordem === 'destaques' ? 'nota' : consulta.ordem,
  };
}

export async function obterOfertaPublica(slug: string): Promise<RespostaOfertaPublica | null> {
  const slugLimpo = String(slug || '').trim();
  if (!slugLimpo || slugLimpo.length > 240) return null;

  const oferta = await getOfferBySlug(slugLimpo);
  if (!oferta || oferta.ativa === false || oferta.expirada || oferta.dataCriacao > Date.now()) {
    return null;
  }

  const ofertasMesmoProduto = oferta.chaveProduto
    ? await getOfertasMesmoProduto(oferta.chaveProduto, oferta, 12).catch(() => [])
    : [];

  return {
    oferta,
    ofertasMesmoProduto: ofertasMesmoProduto.filter((item) => item.ativa !== false && !item.expirada),
  };
}

export async function listarCuponsPublicos(loja?: string | null): Promise<RespostaCuponsPublica> {
  let cupons = await getActiveCoupons(1000);
  const lojaAlvo = typeof loja === 'string' ? slugLoja(loja) : '';
  if (lojaAlvo) {
    cupons = cupons.filter((oferta) => slugLoja(oferta.loja || '') === lojaAlvo);
  }
  return { cupons, total: cupons.length };
}

export async function obterStatusPublico(): Promise<RespostaStatusPublica> {
  const saude = await getSaudeSistema();
  return { ...saude, commit: getCommitAtual() };
}
