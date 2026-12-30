import { getAdminDb } from './firebase-admin';
import { avaliarTrust, toMillisSeguro, type OfertaTrustInput } from './price-trust';
import { cupomEstaValido } from './coupons';
import { estaExpirada } from './offer-validity';
import {
  diaNoFuso,
  dentroJanelaHorario,
  enviarMensagemOferta,
  getTelegramConfig,
  normalizarComparacao,
  proximaAberturaJanela,
  type OfertaTelegram,
  type TelegramConfig,
} from './telegram';

export const CANAL_TELEGRAM = 'telegram';
export const MAX_TENTATIVAS_TELEGRAM = 5;
const MAX_OFERTAS_EXAMINADAS = 500;
const TAMANHO_PAGINA = 100;

export interface ResultadoFilaTelegram {
  enviados: number;
  simulados: number;
  ignorado: boolean;
  motivo: string | null;
  restantesHoje: number;
  proximaJanela: string | null;
  proximoEnvioEm?: string | null;
  erros?: number;
}

export function envioDocId(canal: string, ofertaId: string): string {
  return `${canal}_${ofertaId}`;
}

function formatarHora(hora: number): string {
  return `${String(hora).padStart(2, '0')}h`;
}

function trustInputDaOferta(dados: Record<string, any>, agoraMs: number): OfertaTrustInput {
  return {
    preco: Number(dados.preco) || 0,
    precoAntigo: dados.precoAntigo ? Number(dados.precoAntigo) : null,
    cupom: dados.cupom || null,
    cupomStatus: dados.cupomStatus || null,
    cupomValidade: dados.cupomValidade,
    cupomReportes: dados.cupomReportes || null,
    lojaVerificada: Boolean(dados.lojaVerificada),
    origem: dados.origem || null,
    hot: Boolean(dados.hot),
    dataCriacao: dados.dataCriacao || agoraMs,
    primeiraVistaEm: dados.primeiraVistaEm,
    precoHistorico: Array.isArray(dados.precoHistorico) ? dados.precoHistorico : [],
    likesCount: typeof dados.likesCount === 'number' ? dados.likesCount : Array.isArray(dados.likes) ? dados.likes.length : 0,
    comentarios: Number(dados.comentarios) || 0,
  };
}

/** Avalia se uma oferta pode entrar no canal; retorna o payload da mensagem ou null. */
export function avaliarOfertaParaTelegram(
  dados: Record<string, any>,
  config: TelegramConfig,
  agoraMs: number
): OfertaTelegram | null {
  if (dados.ativa === false) return null;
  if (estaExpirada({ expiraEm: dados.expiraEm, ativa: dados.ativa }, agoraMs)) return null;

  const dataCriacaoMs = toMillisSeguro(dados.dataCriacao);
  if (!dataCriacaoMs || dataCriacaoMs > agoraMs) return null;

  const slug = typeof dados.slug === 'string' ? dados.slug.trim() : '';
  if (!slug) return null;

  const preco = Number(dados.preco) || 0;
  if (preco <= 0) return null;

  const loja = String(dados.loja || 'Loja Parceira').trim().slice(0, 80) || 'Loja Parceira';
  if (config.lojasBloqueadas.length > 0) {
    const lojaNorm = normalizarComparacao(loja);
    if (config.lojasBloqueadas.some((bloqueada) => bloqueada && lojaNorm.includes(bloqueada))) {
      return null;
    }
  }

  const categoriaSlug = String(dados.categoriaSlug || '').trim().toLowerCase();
  if (config.categorias.length > 0 && !config.categorias.includes(categoriaSlug)) {
    return null;
  }

  const trust = avaliarTrust(trustInputDaOferta(dados, agoraMs), agoraMs);
  const status = trust.desconto.status;
  if (status === 'preco_de_sempre' || status === 'sem_desconto') return null;
  if (trust.desconto.descontoPct < config.minDesconto) return null;
  if (trust.nota.nota < config.minNota) return null;

  const cupomValido = cupomEstaValido(
    {
      cupom: dados.cupom,
      cupomStatus: dados.cupomStatus,
      cupomValidade: dados.cupomValidade,
      cupomReportes: dados.cupomReportes,
      ativa: dados.ativa,
      dataCriacao: dados.dataCriacao,
      expiraEm: dados.expiraEm,
    },
    agoraMs
  );

  return {
    titulo: String(dados.titulo || 'Oferta').slice(0, 200),
    tituloIA: typeof dados.tituloIA === 'string' ? dados.tituloIA : null,
    preco,
    precoAntigo: Number(dados.precoAntigo) || null,
    descontoPct: trust.desconto.descontoPct,
    descontoStatus: status === 'conferido' ? 'conferido' : 'informado',
    loja,
    nota: trust.nota.nota,
    cupom: cupomValido ? String(dados.cupom).trim().slice(0, 60) : null,
    slug,
    imagemUrl: typeof dados.imagemUrl === 'string' ? dados.imagemUrl : null,
  };
}

/**
 * Processa a fila drip do canal Telegram.
 * - Seleciona ofertas publicadas, ativas, não expiradas e que ainda não foram
 *   enviadas (ou cuja última tentativa falhou e ainda pode ser repetida).
 * - Respeita janela de horário (America/Sao_Paulo), intervalo entre envios,
 *   limite diário e lote por execução.
 * - Em TELEGRAM_MODO_TESTE=true registra `enviosCanal` com status `simulado`
 *   sem chamar a API do Telegram.
 * - Falhas são registradas no doc do envio; após 5 tentativas vira erro definitivo.
 */
export async function processarFilaTelegram(
  opts: { agora?: Date | number } = {}
): Promise<ResultadoFilaTelegram> {
  const agora = opts.agora !== undefined ? new Date(opts.agora) : new Date();
  const agoraMs = agora.getTime();
  const config = getTelegramConfig();
  const db = getAdminDb();
  const enviosRef = db.collection('enviosCanal');
  const estadoRef = db.collection('canais').doc(CANAL_TELEGRAM);
  const estadoSnap = await estadoRef.get();
  const estado = (estadoSnap.exists ? estadoSnap.data() || {} : {}) as Record<string, any>;

  const diaAtual = diaNoFuso(agora);
  const enviadosHoje = estado.dia === diaAtual ? Math.max(0, Number(estado.enviadosHoje) || 0) : 0;
  const restantesHoje = Math.max(0, config.maxPorDia - enviadosHoje);
  const proximaJanela = dentroJanelaHorario(agora, config)
    ? null
    : proximaAberturaJanela(agora, config)?.toISOString() ?? null;

  const ignorar = (motivo: string, extra: Partial<ResultadoFilaTelegram> = {}): ResultadoFilaTelegram => ({
    enviados: 0,
    simulados: 0,
    ignorado: true,
    motivo,
    restantesHoje,
    proximaJanela,
    ...extra,
  });

  if (!config.enabled) {
    return ignorar('Canal Telegram desativado (TELEGRAM_ENABLED=false).');
  }
  if (!config.modoTeste && (!config.botToken || !config.chatId)) {
    return ignorar('Telegram não configurado: defina TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID.');
  }
  if (!dentroJanelaHorario(agora, config)) {
    return ignorar(
      `Fora do horário de envio (${formatarHora(config.horarioInicio)}–${formatarHora(config.horarioFim)}).`,
      { proximaJanela }
    );
  }
  if (restantesHoje <= 0) {
    return ignorar('Limite diário de envios atingido.');
  }
  const ultimoEnvioMs = toMillisSeguro(estado.ultimoEnvioEm);
  if (ultimoEnvioMs > 0) {
    const proximoMs = ultimoEnvioMs + config.intervaloMin * 60_000;
    if (proximoMs > agoraMs) {
      return ignorar(`Intervalo mínimo entre envios ainda não passou (${config.intervaloMin} min).`, {
        proximoEnvioEm: new Date(proximoMs).toISOString(),
      });
    }
  }

  const quantidade = Math.min(config.lote, restantesHoje);
  interface Candidato {
    ofertaId: string;
    envio: Record<string, any> | null;
    mensagem: OfertaTelegram;
  }
  const selecionados: Candidato[] = [];
  let ultimoDoc: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  let examinados = 0;

  while (selecionados.length < quantidade && examinados < MAX_OFERTAS_EXAMINADAS) {
    let consulta = db
      .collection('ofertas')
      .where('dataCriacao', '<=', agora)
      .orderBy('dataCriacao', 'desc')
      .limit(TAMANHO_PAGINA);
    if (ultimoDoc) consulta = consulta.startAfter(ultimoDoc);
    const pagina = await consulta.get();
    if (pagina.empty) break;
    ultimoDoc = pagina.docs[pagina.docs.length - 1];
    examinados += pagina.size;

    const refs = pagina.docs.map((doc) => enviosRef.doc(envioDocId(CANAL_TELEGRAM, doc.id)));
    const snaps = await db.getAll(...refs);
    const enviosPorOferta = new Map<string, Record<string, any> | null>();
    snaps.forEach((snap, index) => {
      enviosPorOferta.set(
        pagina.docs[index].id,
        snap.exists ? ((snap.data() || {}) as Record<string, any>) : null
      );
    });

    for (const doc of pagina.docs) {
      const dados = (doc.data() || {}) as Record<string, any>;
      const envio = enviosPorOferta.get(doc.id) || null;
      if (envio) {
        const status = String(envio.status || '');
        if (status === 'enviado' || status === 'simulado' || status === 'erro') continue;
        if ((Number(envio.tentativas) || 0) >= MAX_TENTATIVAS_TELEGRAM) continue;
      }
      const mensagem = avaliarOfertaParaTelegram(dados, config, agoraMs);
      if (!mensagem) continue;
      selecionados.push({ ofertaId: doc.id, envio, mensagem });
      if (selecionados.length >= quantidade) break;
    }
    if (pagina.size < TAMANHO_PAGINA) break;
  }

  let enviados = 0;
  let simulados = 0;
  let erros = 0;
  let restantes = restantesHoje;
  let estadoAtual: Record<string, any> = { ...estado };

  for (const item of selecionados) {
    const docRef = enviosRef.doc(envioDocId(CANAL_TELEGRAM, item.ofertaId));
    const tentativas = (Number(item.envio?.tentativas) || 0) + 1;
    try {
      const resultado = await enviarMensagemOferta(item.mensagem, config);
      await docRef.set(
        {
          canal: CANAL_TELEGRAM,
          ofertaId: item.ofertaId,
          titulo: item.mensagem.titulo.slice(0, 200),
          preco: item.mensagem.preco,
          status: resultado.simulado ? 'simulado' : 'enviado',
          tentativas,
          erro: null,
          modoTeste: Boolean(resultado.simulado),
          criadoEm: item.envio?.criadoEm || agora,
          ultimaTentativaEm: agora,
          enviadoEm: agora,
          messageId: resultado.messageId,
        },
        { merge: true }
      );
      if (resultado.simulado) simulados++;
      else enviados++;
      restantes = Math.max(0, restantes - 1);

      const baseDia = estadoAtual.dia === diaAtual ? estadoAtual : {};
      estadoAtual = {
        ...estadoAtual,
        canal: CANAL_TELEGRAM,
        dia: diaAtual,
        enviadosHoje: Math.max(0, Number(baseDia.enviadosHoje) || 0) + 1,
        simuladosHoje: Math.max(0, Number(baseDia.simuladosHoje) || 0) + (resultado.simulado ? 1 : 0),
        ultimoEnvioEm: agora,
        totalEnviados: (Number(estadoAtual.totalEnviados) || 0) + 1,
        atualizadoEm: agora,
      };
      await estadoRef.set(estadoAtual, { merge: true });
    } catch (error: any) {
      erros++;
      const definitivo = tentativas >= MAX_TENTATIVAS_TELEGRAM;
      const mensagemErro = String(error?.message || 'Falha ao enviar para o Telegram').slice(0, 300);
      try {
        await docRef.set(
          {
            canal: CANAL_TELEGRAM,
            ofertaId: item.ofertaId,
            titulo: item.mensagem.titulo.slice(0, 200),
            preco: item.mensagem.preco,
            status: definitivo ? 'erro' : 'falhou',
            tentativas,
            erro: mensagemErro,
            modoTeste: config.modoTeste,
            criadoEm: item.envio?.criadoEm || agora,
            ultimaTentativaEm: agora,
          },
          { merge: true }
        );
      } catch (erroRegistro) {
        console.error('[telegram] Falha ao registrar tentativa:', erroRegistro);
      }
      // Interrompe o lote em falha para não insistir numa API fora do ar.
      break;
    }
  }

  return {
    enviados,
    simulados,
    ignorado: false,
    motivo: null,
    restantesHoje: restantes,
    proximaJanela: null,
    erros,
  };
}
