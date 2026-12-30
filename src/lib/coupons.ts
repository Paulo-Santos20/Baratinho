/**
 * Regras de cupom (módulo puro, client + server).
 *
 * - Validade vinda da fonte/admin (`cupomValidade`).
 * - Status vindo da fonte/admin (`cupomStatus`) ou auto-invalidado por votos.
 * - Votos da comunidade: 3+ "não funcionou" com maioria invalida o cupom.
 */

import { toMillisSeguro } from './price-trust';

export type CupomStatus = 'ativo' | 'expirado' | 'invalido' | 'sem_cupom';

export interface CupomDeal {
  cupom?: string | null;
  cupomStatus?: string | null;
  cupomValidade?: unknown;
  cupomReportes?: { funcionou?: number; naoFuncionou?: number } | null;
  ativa?: boolean;
  dataCriacao?: unknown;
  expiraEm?: unknown;
}

export const CUPOM_INVALIDACAO_MIN_REPORTES = 3;

export function temCupom(deal: CupomDeal | null | undefined): boolean {
  return typeof deal?.cupom === 'string' && deal.cupom.trim().length > 0;
}

export function cupomValidadeMs(deal: CupomDeal | null | undefined): number {
  return toMillisSeguro(deal?.cupomValidade);
}

export function cupomExpiradoPorData(deal: CupomDeal, agora = Date.now()): boolean {
  const validade = cupomValidadeMs(deal);
  return validade > 0 && validade <= agora;
}

/** Status efetivo do cupom considerando status salvo + validade + data atual. */
export function statusCupom(deal: CupomDeal | null | undefined, agora = Date.now()): CupomStatus {
  if (!deal || !temCupom(deal)) return 'sem_cupom';
  if (deal.cupomStatus === 'invalido') return 'invalido';
  if (deal.cupomStatus === 'expirado' || cupomExpiradoPorData(deal, agora)) return 'expirado';
  return 'ativo';
}

/**
 * Um cupom está válido (pode ser exibido/copiado) quando existe, não foi
 * invalidado/expirado, a oferta está ativa, já foi publicada (drip) e não expirou.
 */
export function cupomEstaValido(deal: CupomDeal | null | undefined, agora = Date.now()): boolean {
  if (!deal || !temCupom(deal)) return false;
  if (statusCupom(deal, agora) !== 'ativo') return false;
  if (deal.ativa === false) return false;
  const dataCriacao = toMillisSeguro(deal.dataCriacao);
  if (dataCriacao > agora) return false;
  const expiraEm = toMillisSeguro(deal.expiraEm);
  if (expiraEm > 0 && expiraEm <= agora) return false;
  return true;
}

/** Frase curta de validade para badges ("Últimas horas", "Expira em 30h"...). */
export function badgeValidade(deal: CupomDeal | null | undefined, agora = Date.now()): string | null {
  const validade = cupomValidadeMs(deal);
  if (!validade || validade <= agora) return null;
  const horas = (validade - agora) / 3_600_000;
  if (horas <= 6) return 'Últimas horas';
  if (horas < 48) return `Expira em ${Math.max(1, Math.round(horas))}h`;
  const dias = Math.max(2, Math.floor(horas / 24));
  return `Expira em ${dias} dias`;
}

/** Um cupom deve ser invalidado automaticamente? (3+ "não funcionou" e maioria negativa) */
export function deveInvalidarCupom(funcionou: number, naoFuncionou: number): boolean {
  const negativos = Math.max(0, Number(naoFuncionou) || 0);
  const positivos = Math.max(0, Number(funcionou) || 0);
  return negativos >= CUPOM_INVALIDACAO_MIN_REPORTES && negativos > positivos;
}

/** Slug estável da loja para URLs (/cupons/[loja]). */
export function slugLoja(loja?: string | null): string {
  return String(loja || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
