/**
 * Regras de expiração explícita de ofertas (módulo puro, client + server).
 *
 * `expiraEm` pode vir da fonte (sync) ou ser definido no admin. Uma oferta
 * expirada deixa de ser exibida publicamente (home, busca, categoria, cupons,
 * produto e sitemap) até que o sync a desative definitivamente.
 */

import { toMillisSeguro } from './price-trust';

export const EXPIRACAO_LIMITE_DIAS = 365;
export const EXPIRACAO_AVISO_HORAS = 48;

const MS_HORA = 3_600_000;
const MS_MINUTO = 60_000;
const MS_DIA = 86_400_000;

export interface OfertaComExpiracao {
  expiraEm?: unknown;
  ativa?: boolean;
}

/** Timestamp de expiração em milissegundos (0 = não expira). */
export function expiraEmMs(deal: OfertaComExpiracao | null | undefined): number {
  return toMillisSeguro(deal?.expiraEm);
}

/** A oferta já passou do horário de expiração? */
export function estaExpirada(deal: OfertaComExpiracao | null | undefined, agora = Date.now()): boolean {
  const expira = expiraEmMs(deal);
  return expira > 0 && expira <= agora;
}

/** Falta menos de 48h para expirar? */
export function expiraEmBreve(deal: OfertaComExpiracao | null | undefined, agora = Date.now()): boolean {
  const expira = expiraEmMs(deal);
  if (!expira) return false;
  const restante = expira - agora;
  return restante > 0 && restante <= EXPIRACAO_AVISO_HORAS * MS_HORA;
}

/** Frase curta para badge ("Termina em 2h", "Termina em 30 min", "Termina amanhã"…). */
export function badgeExpiracao(deal: OfertaComExpiracao | null | undefined, agora = Date.now()): string | null {
  const expira = expiraEmMs(deal);
  if (!expira || expira <= agora) return null;
  const restante = expira - agora;
  if (restante < MS_HORA) {
    const minutos = Math.max(1, Math.ceil(restante / MS_MINUTO));
    return `Termina em ${minutos} min`;
  }
  const horas = restante / MS_HORA;
  if (horas < 24) {
    return `Termina em ${Math.max(1, Math.round(horas))}h`;
  }
  const dias = Math.floor(horas / 24);
  if (dias <= 1) return 'Termina amanhã';
  return `Termina em ${dias} dias`;
}

/**
 * Valida uma data de expiração vinda de fonte externa não confiável.
 * Ignora (com aviso no log) datas inválidas, no passado ou mais de 365 dias no futuro.
 */
export function validarExpiracaoFonte(valor: unknown, agora = Date.now()): Date | null {
  if (!valor) return null;
  const ms = toMillisSeguro(valor);
  if (!ms) {
    console.warn('[expiracao] expiraEm inválido ignorado:', valor);
    return null;
  }
  if (ms <= agora) {
    console.warn('[expiracao] expiraEm no passado ignorado:', new Date(ms).toISOString());
    return null;
  }
  if (ms > agora + EXPIRACAO_LIMITE_DIAS * MS_DIA) {
    console.warn('[expiracao] expiraEm acima de 365 dias ignorado:', new Date(ms).toISOString());
    return null;
  }
  return new Date(ms);
}

/** Data de expiração para exibição (pt-BR) ou null. */
export function formatarExpiracao(deal: OfertaComExpiracao | null | undefined): string | null {
  const expira = expiraEmMs(deal);
  if (!expira) return null;
  return new Date(expira).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
