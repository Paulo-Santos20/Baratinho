import { getSiteUrl } from './site';

/**
 * Canal Telegram (Bot API) — configuração, regras de horário e envio de mensagens.
 * Módulo sem Firestore; a fila (enviosCanal + backoff/limites) fica em canal-queue.ts.
 */

export const TELEGRAM_FUSO = 'America/Sao_Paulo';
export const TELEGRAM_TIMEOUT_MS = 15_000;

export interface TelegramConfig {
  enabled: boolean;
  modoTeste: boolean;
  botToken: string;
  chatId: string;
  minDesconto: number;
  minNota: number;
  categorias: string[];
  lojasBloqueadas: string[];
  intervaloMin: number;
  maxPorDia: number;
  horarioInicio: number;
  horarioFim: number;
  lote: number;
}

export interface TelegramConfigPublica {
  enabled: boolean;
  modoTeste: boolean;
  tokenConfigurado: boolean;
  chatIdConfigurado: boolean;
  chatIdPublico: string | null;
  minDesconto: number;
  minNota: number;
  categorias: string[];
  lojasBloqueadas: string[];
  intervaloMin: number;
  maxPorDia: number;
  horarioInicio: number;
  horarioFim: number;
  lote: number;
}

export interface OfertaTelegram {
  titulo: string;
  tituloIA?: string | null;
  preco: number;
  precoAntigo?: number | null;
  descontoPct: number;
  descontoStatus: 'conferido' | 'informado';
  loja: string;
  nota: number;
  cupom?: string | null;
  slug: string;
  imagemUrl?: string | null;
}

export interface ResultadoEnvioTelegram {
  simulado: boolean;
  messageId: number | null;
}

export interface ResultadoTesteTelegram {
  ok: boolean;
  simulado?: boolean;
  messageId?: number | null;
  erro?: string;
  statusHttp?: number;
}

function boolEnv(name: string, fallback: boolean): boolean {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  if (['1', 'true', 'sim', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'nao', 'não', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = (process.env[name] ?? '').trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function listaEnv(name: string): string[] {
  return (process.env[name] || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizarComparacao(texto: string): string {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function getTelegramConfig(): TelegramConfig {
  return {
    enabled: boolEnv('TELEGRAM_ENABLED', false),
    // Seguro por padrão: só envia de verdade com TELEGRAM_MODO_TESTE=false.
    modoTeste: boolEnv('TELEGRAM_MODO_TESTE', true),
    botToken: (process.env.TELEGRAM_BOT_TOKEN || '').trim(),
    chatId: (process.env.TELEGRAM_CHAT_ID || '').trim(),
    minDesconto: intEnv('TELEGRAM_MIN_DESCONTO', 20, 0, 100),
    minNota: intEnv('TELEGRAM_MIN_NOTA', 65, 0, 100),
    categorias: listaEnv('TELEGRAM_CATEGORIAS').map((c) => c.toLowerCase()),
    lojasBloqueadas: listaEnv('TELEGRAM_LOJAS_BLOQUEADAS').map(normalizarComparacao),
    intervaloMin: intEnv('TELEGRAM_INTERVALO_MIN', 20, 1, 1440),
    maxPorDia: intEnv('TELEGRAM_MAX_POR_DIA', 40, 1, 500),
    horarioInicio: intEnv('TELEGRAM_HORARIO_INICIO', 8, 0, 23),
    horarioFim: intEnv('TELEGRAM_HORARIO_FIM', 22, 0, 23),
    lote: intEnv('TELEGRAM_LOTE', 2, 1, 3),
  };
}

export function configTelegramPublica(config: TelegramConfig = getTelegramConfig()): TelegramConfigPublica {
  const chatId = config.chatId;
  const chatIdPublico = !chatId
    ? null
    : chatId.startsWith('@')
      ? chatId
      : `...${chatId.slice(-4)}`;
  return {
    enabled: config.enabled,
    modoTeste: config.modoTeste,
    tokenConfigurado: Boolean(config.botToken),
    chatIdConfigurado: Boolean(config.chatId),
    chatIdPublico,
    minDesconto: config.minDesconto,
    minNota: config.minNota,
    categorias: config.categorias,
    lojasBloqueadas: config.lojasBloqueadas,
    intervaloMin: config.intervaloMin,
    maxPorDia: config.maxPorDia,
    horarioInicio: config.horarioInicio,
    horarioFim: config.horarioFim,
    lote: config.lote,
  };
}

export interface PartesDataHora {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function partesNoFuso(data: Date, timeZone: string = TELEGRAM_FUSO): PartesDataHora {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const partes: Record<string, number> = {};
  for (const parte of dtf.formatToParts(data)) {
    if (parte.type !== 'literal') partes[parte.type] = Number(parte.value);
  }
  return {
    year: partes.year,
    month: partes.month,
    day: partes.day,
    hour: partes.hour === 24 ? 0 : partes.hour,
    minute: partes.minute || 0,
    second: partes.second || 0,
  };
}

/** Dia civil (YYYY-MM-DD) no fuso de São Paulo. */
export function diaNoFuso(data: Date, timeZone: string = TELEGRAM_FUSO): string {
  const p = partesNoFuso(data, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

function offsetFusoMs(data: Date, timeZone: string): number {
  const p = partesNoFuso(data, timeZone);
  const comoUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const base = Math.floor(data.getTime() / 1000) * 1000;
  return comoUtc - base;
}

/** Converte uma data/hora do fuso informado para o instante UTC correspondente. */
export function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute = 0,
  timeZone: string = TELEGRAM_FUSO
): Date {
  const palpite = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offset1 = offsetFusoMs(new Date(palpite), timeZone);
  const candidato = palpite - offset1;
  const offset2 = offsetFusoMs(new Date(candidato), timeZone);
  return new Date(palpite - offset2);
}

/** Janela de envio [inicio, fim) no fuso de São Paulo. inicio == fim significa 24h. */
export function dentroJanelaHorario(
  agora: Date,
  config: Pick<TelegramConfig, 'horarioInicio' | 'horarioFim'>,
  timeZone: string = TELEGRAM_FUSO
): boolean {
  const { horarioInicio: inicio, horarioFim: fim } = config;
  if (inicio === fim) return true;
  const hora = partesNoFuso(agora, timeZone).hour;
  if (inicio < fim) return hora >= inicio && hora < fim;
  return hora >= inicio || hora < fim;
}

/** Próximo início de janela (ISO) a partir de agora; null quando a janela é 24h. */
export function proximaAberturaJanela(
  agora: Date,
  config: Pick<TelegramConfig, 'horarioInicio' | 'horarioFim'>,
  timeZone: string = TELEGRAM_FUSO
): Date | null {
  if (config.horarioInicio === config.horarioFim) return null;
  const p = partesNoFuso(agora, timeZone);
  let candidato = zonedTimeToUtc(p.year, p.month, p.day, config.horarioInicio, 0, timeZone);
  if (candidato.getTime() <= agora.getTime()) {
    const amanha = new Date(Date.UTC(p.year, p.month - 1, p.day + 1));
    candidato = zonedTimeToUtc(
      amanha.getUTCFullYear(),
      amanha.getUTCMonth() + 1,
      amanha.getUTCDate(),
      config.horarioInicio,
      0,
      timeZone
    );
  }
  return candidato;
}

export function escapeHtmlTelegram(texto: string): string {
  return String(texto ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatarReais(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
    .format(Number(valor) || 0)
    .replace(/\u00a0/g, ' ');
}

/** Imagem direta utilizável no sendPhoto (ignora placeholders conhecidos). */
export function imagemValidaParaTelegram(url?: string | null): boolean {
  const bruto = String(url || '').trim();
  if (!bruto) return false;
  try {
    const u = new URL(bruto);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const alvo = `${u.hostname}${u.pathname}`.toLowerCase();
    if (/placehold\.co|placehold\.it|via\.placeholder\.com|dummyimage\.com/.test(alvo)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Monta a legenda HTML da mensagem da oferta (caption do sendPhoto ou texto do sendMessage). */
export function montarLegenda(oferta: OfertaTelegram): string {
  const tituloBruto = String(oferta.tituloIA?.trim() || oferta.titulo || 'Oferta').slice(0, 180);
  const titulo = escapeHtmlTelegram(tituloBruto);
  const preco = formatarReais(oferta.preco);
  const pct = Math.max(0, Math.round(Number(oferta.descontoPct) || 0));
  const rotulo = oferta.descontoStatus === 'conferido' ? 'conferido' : 'informado pela loja';
  const antigo = Number(oferta.precoAntigo) || 0;
  const precoTexto =
    antigo > oferta.preco
      ? `${preco} <s>${formatarReais(antigo)}</s> (-${pct}% ${rotulo})`
      : `${preco} (-${pct}% ${rotulo})`;
  const loja = escapeHtmlTelegram(String(oferta.loja || 'Loja Parceira').slice(0, 80));
  const nota = Math.max(0, Math.min(100, Math.round(Number(oferta.nota) || 0)));
  const cupom = oferta.cupom ? String(oferta.cupom).trim().slice(0, 60) : '';
  const link = `${getSiteUrl()}/p/${encodeURIComponent(oferta.slug)}`;
  const linhas = [
    `🚨 <b>${titulo}</b>`,
    '',
    `💸 ${precoTexto}`,
    `🏪 ${loja}  ⭐ Nota ${nota}/100`,
  ];
  if (cupom) linhas.push(`🎟️ Cupom: <code>${escapeHtmlTelegram(cupom)}</code>`);
  linhas.push('', `👉 <a href="${escapeHtmlTelegram(link)}">Ver oferta no Baratinho</a>`);
  return linhas.join('\n');
}

async function chamarApiTelegram(
  config: TelegramConfig,
  metodo: 'sendMessage' | 'sendPhoto',
  payload: Record<string, unknown>
): Promise<any> {
  if (!config.botToken) throw new Error('Telegram não configurado (token ausente).');
  const url = `https://api.telegram.org/bot${config.botToken}/${metodo}`;
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(TELEGRAM_TIMEOUT_MS),
    });
  } catch (error: any) {
    const motivo = error?.name === 'TimeoutError' ? 'tempo esgotado' : 'sem resposta';
    throw new Error(`Falha de rede ao chamar o Telegram (${motivo}).`);
  }
  let data: any = null;
  try {
    data = await resposta.json();
  } catch {
    data = null;
  }
  if (!resposta.ok || !data?.ok) {
    const descricao =
      typeof data?.description === 'string' ? data.description.slice(0, 200) : `HTTP ${resposta.status}`;
    const erro = new Error(`Telegram recusou a mensagem (${descricao})`) as Error & { status?: number };
    erro.status = resposta.status;
    throw erro;
  }
  return data.result;
}

/**
 * Envia uma oferta para o chat configurado.
 * Em TELEGRAM_MODO_TESTE=true não chama a API (retorna simulado).
 */
export async function enviarMensagemOferta(
  oferta: OfertaTelegram,
  config: TelegramConfig = getTelegramConfig()
): Promise<ResultadoEnvioTelegram> {
  if (config.modoTeste) return { simulado: true, messageId: null };
  if (!config.botToken || !config.chatId) {
    throw new Error('Telegram não configurado: defina TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID.');
  }
  const legenda = montarLegenda(oferta);
  const imagem = String(oferta.imagemUrl || '').trim();
  const resultado = imagemValidaParaTelegram(imagem)
    ? await chamarApiTelegram(config, 'sendPhoto', {
        chat_id: config.chatId,
        photo: imagem,
        caption: legenda,
        parse_mode: 'HTML',
      })
    : await chamarApiTelegram(config, 'sendMessage', {
        chat_id: config.chatId,
        text: legenda,
        parse_mode: 'HTML',
        disable_web_page_preview: false,
      });
  return {
    simulado: false,
    messageId: typeof resultado?.message_id === 'number' ? resultado.message_id : null,
  };
}

/** Envia uma mensagem de teste para o chat configurado (não passa pela fila/limites). */
export async function enviarMensagemTeste(
  config: TelegramConfig = getTelegramConfig()
): Promise<ResultadoTesteTelegram> {
  if (!config.enabled) {
    return {
      ok: false,
      erro: 'Canal Telegram desativado (TELEGRAM_ENABLED=false).',
      statusHttp: 400,
    };
  }
  if (config.modoTeste) {
    return { ok: true, simulado: true, messageId: null };
  }
  if (!config.botToken || !config.chatId) {
    return {
      ok: false,
      erro: 'Configure TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID antes de enviar o teste.',
      statusHttp: 400,
    };
  }
  const site = escapeHtmlTelegram(getSiteUrl());
  const texto = [
    '✅ <b>Teste do canal Telegram do Baratinho</b>',
    '',
    'Se você recebeu esta mensagem, a configuração está funcionando.',
    '',
    `👉 <a href="${site}">Abrir o Baratinho</a>`,
  ].join('\n');
  try {
    const resultado = await chamarApiTelegram(config, 'sendMessage', {
      chat_id: config.chatId,
      text: texto,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
    return {
      ok: true,
      simulado: false,
      messageId: typeof resultado?.message_id === 'number' ? resultado.message_id : null,
    };
  } catch (error: any) {
    return {
      ok: false,
      erro: String(error?.message || 'Falha ao enviar mensagem de teste.').slice(0, 300),
      statusHttp: 502,
    };
  }
}
