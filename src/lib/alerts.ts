import { getAdminDb } from './firebase-admin';
import { toMillisSeguro } from './price-trust';
import { estaExpirada } from './offer-validity';
import type { SyncMudanca } from './sync';

export type TipoAlerta = 'produto' | 'busca';

export interface AlertaPreco {
  id: string;
  uid: string;
  tipo: TipoAlerta;
  ofertaId?: string | null;
  termo?: string | null;
  tokens?: string[];
  precoAlvo: number;
  ativo: boolean;
  criadoEm: number;
  atualizadoEm: number;
  ultimoPrecoAvisado: number | null;
  ultimoAvisoEm: number | null;
  oferta?: {
    titulo: string;
    preco: number;
    imagemUrl: string;
    slug?: string;
    ativa: boolean;
    expirada: boolean;
  } | null;
}

export interface Notificacao {
  id: string;
  titulo: string;
  mensagem: string;
  ofertaId: string;
  ofertaTitulo: string;
  ofertaPreco: number;
  ofertaImagem: string;
  ofertaSlug?: string;
  precoAlvo: number;
  tipo: TipoAlerta;
  alertaId: string;
  lida: boolean;
  criadoEm: number;
}

export class AlertaError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AlertaError';
    this.status = status;
  }
}

export const MAX_ALERTAS_ATIVOS = 30;
export const MAX_AVISOS_POR_ALERTA_BUSCA = 3;
export const MAX_AVISOS_POR_USUARIO = 5;
export const MAX_NOTIFICACOES_EXECUCAO = 200;
const LIMITE_OFERTAS_RECENTES = 120;

export function normalizarTexto(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function tokenizarTermo(termo: string): string[] {
  return normalizarTexto(termo)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0)
    .slice(0, 12);
}

/** O título contém todos os tokens do termo (sem acento/caixa)? */
export function tituloContemTokens(titulo: unknown, tokens: string[]): boolean {
  if (!Array.isArray(tokens) || tokens.length === 0) return false;
  const normalizado = normalizarTexto(titulo);
  return tokens.every((token) => normalizado.includes(token));
}

function parsePrecoAlvo(valor: unknown): number {
  const n = typeof valor === 'number' ? valor : parseFloat(String(valor ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) throw new AlertaError('Informe um preço-alvo válido.', 400);
  return Math.round(n * 100) / 100;
}

function serializarAlerta(id: string, data: Record<string, any>): AlertaPreco {
  return {
    id,
    uid: data.uid,
    tipo: data.tipo === 'busca' ? 'busca' : 'produto',
    ofertaId: data.ofertaId || null,
    termo: data.termo || null,
    tokens: Array.isArray(data.tokens) ? data.tokens : undefined,
    precoAlvo: Number(data.precoAlvo) || 0,
    ativo: data.ativo !== false,
    criadoEm: toMillisSeguro(data.criadoEm),
    atualizadoEm: toMillisSeguro(data.atualizadoEm) || toMillisSeguro(data.criadoEm),
    ultimoPrecoAvisado:
      typeof data.ultimoPrecoAvisado === 'number' ? data.ultimoPrecoAvisado : null,
    ultimoAvisoEm: data.ultimoAvisoEm ? toMillisSeguro(data.ultimoAvisoEm) : null,
  };
}

/**
 * Cria (ou atualiza, se já existir para o mesmo produto/termo) um alerta de preço.
 * Limites: 30 alertas ativos por usuário.
 */
export async function criarAlerta(
  uid: string,
  dados: { tipo?: unknown; ofertaId?: unknown; termo?: unknown; precoAlvo?: unknown }
): Promise<{ id: string; atualizado: boolean }> {
  const db = getAdminDb();
  const tipo = dados.tipo === 'busca' ? 'busca' : dados.tipo === 'produto' ? 'produto' : null;
  if (!tipo) throw new AlertaError('Tipo de alerta inválido.', 400);
  const precoAlvo = parsePrecoAlvo(dados.precoAlvo);
  const agora = new Date();

  const existentesSnap = await db.collection('alertasPreco').where('uid', '==', uid).limit(100).get();
  const existentes = existentesSnap.docs.map((doc) => ({ id: doc.id, ref: doc.ref, ...(doc.data() || {}) })) as any[];
  const ativos = existentes.filter((a) => a.ativo !== false).length;

  if (tipo === 'produto') {
    const ofertaId = typeof dados.ofertaId === 'string' ? dados.ofertaId.trim() : '';
    if (!ofertaId) throw new AlertaError('Oferta obrigatória para alerta de produto.', 400);

    const ofertaSnap = await db.collection('ofertas').doc(ofertaId).get();
    if (!ofertaSnap.exists) throw new AlertaError('Oferta não encontrada.', 404);
    const oferta = ofertaSnap.data() || {};
    const agoraMs = agora.getTime();
    if (oferta.ativa === false) throw new AlertaError('Esta oferta não está mais ativa.', 400);
    if (toMillisSeguro(oferta.dataCriacao) > agoraMs) {
      throw new AlertaError('Esta oferta ainda não foi publicada.', 400);
    }
    if (estaExpirada(oferta as any, agoraMs)) throw new AlertaError('Esta oferta já expirou.', 400);

    const existente = existentes.find((a) => a.tipo === 'produto' && a.ofertaId === ofertaId);
    if (existente) {
      const reativando = existente.ativo === false;
      if (reativando && ativos >= MAX_ALERTAS_ATIVOS) {
        throw new AlertaError(`Limite de ${MAX_ALERTAS_ATIVOS} alertas ativos atingido.`, 400);
      }
      await existente.ref.update({
        precoAlvo,
        ativo: true,
        atualizadoEm: agora,
      });
      return { id: existente.id as string, atualizado: true };
    }
    if (ativos >= MAX_ALERTAS_ATIVOS) {
      throw new AlertaError(`Limite de ${MAX_ALERTAS_ATIVOS} alertas ativos atingido.`, 400);
    }

    const ref = await db.collection('alertasPreco').add({
      uid,
      tipo: 'produto',
      ofertaId,
      precoAlvo,
      ativo: true,
      criadoEm: agora,
      atualizadoEm: agora,
      ultimoPrecoAvisado: null,
      ultimoAvisoEm: null,
    });
    return { id: ref.id, atualizado: false };
  }

  // tipo === 'busca' (Pedido: "quero X até R$ Y")
  const termo = String(dados.termo ?? '').trim().slice(0, 80);
  if (termo.length < 2) throw new AlertaError('Informe um termo com pelo menos 2 caracteres.', 400);
  const tokens = tokenizarTermo(termo);
  if (tokens.length === 0) throw new AlertaError('Termo inválido.', 400);
  const termoNormalizado = normalizarTexto(termo);

  const existente = existentes.find(
    (a) => a.tipo === 'busca' && normalizarTexto(a.termo) === termoNormalizado
  );
  if (existente) {
    const reativando = existente.ativo === false;
    if (reativando && ativos >= MAX_ALERTAS_ATIVOS) {
      throw new AlertaError(`Limite de ${MAX_ALERTAS_ATIVOS} alertas ativos atingido.`, 400);
    }
    await existente.ref.update({
      precoAlvo,
      termo,
      tokens,
      ativo: true,
      atualizadoEm: agora,
    });
    return { id: existente.id as string, atualizado: true };
  }
  if (ativos >= MAX_ALERTAS_ATIVOS) {
    throw new AlertaError(`Limite de ${MAX_ALERTAS_ATIVOS} alertas ativos atingido.`, 400);
  }

  const ref = await db.collection('alertasPreco').add({
    uid,
    tipo: 'busca',
    termo,
    tokens,
    precoAlvo,
    ativo: true,
    criadoEm: agora,
    atualizadoEm: agora,
    ultimoPrecoAvisado: null,
    ultimoAvisoEm: null,
  });
  return { id: ref.id, atualizado: false };
}

/** Lista os alertas do usuário (mais recentes primeiro), com dados atuais das ofertas. */
export async function listarAlertas(uid: string): Promise<AlertaPreco[]> {
  const db = getAdminDb();
  const snapshot = await db.collection('alertasPreco').where('uid', '==', uid).limit(100).get();
  const alertas = snapshot.docs
    .map((doc) => serializarAlerta(doc.id, doc.data() || {}))
    .sort((a, b) => b.criadoEm - a.criadoEm);

  const idsOfertas = Array.from(
    new Set(alertas.filter((a) => a.tipo === 'produto' && a.ofertaId).map((a) => a.ofertaId as string))
  );
  if (idsOfertas.length > 0) {
    try {
      const agoraMs = Date.now();
      const ofertasPorId = new Map<string, AlertaPreco['oferta']>();
      for (let i = 0; i < idsOfertas.length; i += 200) {
        const refs = idsOfertas.slice(i, i + 200).map((id) => db.collection('ofertas').doc(id));
        const snaps = await db.getAll(...refs);
        for (const snap of snaps) {
          if (!snap.exists) continue;
          const data = snap.data() || {};
          ofertasPorId.set(snap.id, {
            titulo: data.titulo || 'Oferta',
            preco: Number(data.preco) || 0,
            imagemUrl: data.imagemUrl || '',
            slug: data.slug || undefined,
            ativa: data.ativa !== false,
            expirada: estaExpirada(data as any, agoraMs),
          });
        }
      }
      for (const alerta of alertas) {
        if (alerta.tipo === 'produto' && alerta.ofertaId) {
          alerta.oferta = ofertasPorId.get(alerta.ofertaId) || null;
        }
      }
    } catch (error) {
      console.error('[alertas] Falha ao carregar ofertas dos alertas:', error);
    }
  }
  return alertas;
}

/** Pausa/retoma ou altera o preço-alvo de um alerta do usuário. */
export async function atualizarAlerta(
  uid: string,
  id: string,
  dados: { ativo?: unknown; precoAlvo?: unknown }
): Promise<AlertaPreco> {
  if (!id) throw new AlertaError('ID obrigatório.', 400);
  const db = getAdminDb();
  const ref = db.collection('alertasPreco').doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.uid !== uid) {
    throw new AlertaError('Alerta não encontrado.', 404);
  }
  const update: Record<string, any> = { atualizadoEm: new Date() };
  if (dados.ativo !== undefined) {
    const ativo = Boolean(dados.ativo);
    if (ativo && snap.data()?.ativo === false) {
      const existentesSnap = await db.collection('alertasPreco').where('uid', '==', uid).limit(100).get();
      const ativos = existentesSnap.docs.filter((doc) => doc.data()?.ativo !== false).length;
      if (ativos >= MAX_ALERTAS_ATIVOS) {
        throw new AlertaError(`Limite de ${MAX_ALERTAS_ATIVOS} alertas ativos atingido.`, 400);
      }
    }
    update.ativo = ativo;
  }
  if (dados.precoAlvo !== undefined) update.precoAlvo = parsePrecoAlvo(dados.precoAlvo);
  await ref.update(update);
  return serializarAlerta(id, { ...(snap.data() || {}), ...update });
}

/** Remove um alerta do usuário. */
export async function removerAlerta(uid: string, id: string): Promise<void> {
  if (!id) throw new AlertaError('ID obrigatório.', 400);
  const ref = getAdminDb().collection('alertasPreco').doc(id);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.uid !== uid) {
    throw new AlertaError('Alerta não encontrado.', 404);
  }
  await ref.delete();
}

export interface ResultadoProcessamentoAlertas {
  avaliados: number;
  notificados: number;
  erros: number;
}

/**
 * Avalia alertas ativos contra as ofertas públicas (mudanças do sync + ofertas
 * recém-publicadas, o que cobre o drip) e grava notificações in-app.
 * Nunca lança exceção: erros são contados e logados para não derrubar o sync.
 */
export async function processarAlertas(
  mudancas: SyncMudanca[] = [],
  opts: { agora?: number } = {}
): Promise<ResultadoProcessamentoAlertas> {
  const resultado: ResultadoProcessamentoAlertas = { avaliados: 0, notificados: 0, erros: 0 };
  try {
    const db = getAdminDb();
    const agoraMs = opts.agora ?? Date.now();
    const alertasSnap = await db.collection('alertasPreco').where('ativo', '==', true).limit(500).get();
    if (alertasSnap.empty) return resultado;

    const alertas = alertasSnap.docs.map((doc) => ({
      id: doc.id,
      ref: doc.ref,
      ...(doc.data() || {}),
    })) as any[];

    const alertasPorOferta = new Map<string, any[]>();
    const alertasBusca: any[] = [];
    for (const alerta of alertas) {
      if (alerta.tipo === 'produto' && alerta.ofertaId) {
        const lista = alertasPorOferta.get(alerta.ofertaId) || [];
        lista.push(alerta);
        alertasPorOferta.set(alerta.ofertaId, lista);
      } else if (alerta.tipo === 'busca' && Array.isArray(alerta.tokens) && alerta.tokens.length > 0) {
        alertasBusca.push(alerta);
      }
    }
    if (alertasPorOferta.size === 0 && alertasBusca.length === 0) return resultado;

    // Candidatos: documentos das mudanças + ofertas públicas recentes.
    const ids = new Set<string>();
    for (const mudanca of Array.isArray(mudancas) ? mudancas : []) {
      const id = mudanca?.docId || mudanca?.id;
      if (id) ids.add(id);
    }
    try {
      const recentesSnap = await db
        .collection('ofertas')
        .where('dataCriacao', '<=', new Date(agoraMs))
        .orderBy('dataCriacao', 'desc')
        .limit(LIMITE_OFERTAS_RECENTES)
        .get();
      for (const doc of recentesSnap.docs) ids.add(doc.id);
    } catch (error) {
      console.error('[alertas] Falha ao buscar ofertas recentes:', error);
    }
    if (ids.size === 0) return resultado;

    const idLista = Array.from(ids).slice(0, 400);
    const ofertas: { id: string; data: Record<string, any> }[] = [];
    for (let i = 0; i < idLista.length; i += 200) {
      const refs = idLista.slice(i, i + 200).map((id) => db.collection('ofertas').doc(id));
      const snaps = await db.getAll(...refs);
      for (const snap of snaps) {
        if (!snap.exists) continue;
        const data = snap.data() || {};
        const dataCriacao = toMillisSeguro(data.dataCriacao);
        const preco = Number(data.preco) || 0;
        if (data.ativa === false || preco <= 0) continue;
        if (dataCriacao > agoraMs) continue;
        if (estaExpirada(data as any, agoraMs)) continue;
        ofertas.push({ id: snap.id, data });
      }
    }
    ofertas.sort((a, b) => toMillisSeguro(b.data.dataCriacao) - toMillisSeguro(a.data.dataCriacao));

    const notificadosPorUsuario = new Map<string, number>();
    const notificadosPorAlerta = new Map<string, number>();

    const criarNotificacao = async (params: {
      uid: string;
      tipo: TipoAlerta;
      alertaId: string;
      oferta: { id: string; data: Record<string, any> };
      precoAlvo: number;
      docId?: string;
      mensagem: string;
    }): Promise<string | null> => {
      const { uid, tipo, alertaId, oferta, precoAlvo, docId, mensagem } = params;
      const preco = Number(oferta.data.preco) || 0;
      const notifRef = docId
        ? db.collection('usuarios').doc(uid).collection('notificacoes').doc(docId)
        : db.collection('usuarios').doc(uid).collection('notificacoes').doc();
      if (docId) {
        const existente = await notifRef.get();
        if (existente.exists) return null;
      }
      await notifRef.set({
        titulo: oferta.data.titulo || 'Oferta encontrada',
        mensagem,
        ofertaId: oferta.id,
        ofertaTitulo: oferta.data.titulo || 'Oferta',
        ofertaPreco: preco,
        ofertaImagem: oferta.data.imagemUrl || '',
        ofertaSlug: oferta.data.slug || '',
        precoAlvo,
        tipo,
        alertaId,
        lida: false,
        criadoEm: new Date(agoraMs),
      });
      return notifRef.id;
    };

    // Alertas de produto: avisa quando o preço atual <= alvo e menor que o último avisado.
    for (const oferta of ofertas) {
      const lista = alertasPorOferta.get(oferta.id);
      if (!lista) continue;
      const preco = Number(oferta.data.preco) || 0;
      for (const alerta of lista) {
        if (resultado.notificados >= MAX_NOTIFICACOES_EXECUCAO) break;
        resultado.avaliados++;
        const alvo = Number(alerta.precoAlvo) || 0;
        if (preco > alvo) continue;
        const ultimo = typeof alerta.ultimoPrecoAvisado === 'number' ? alerta.ultimoPrecoAvisado : null;
        if (ultimo !== null && preco >= ultimo) continue;
        const uid = String(alerta.uid || '');
        if (!uid) continue;
        const doUsuario = notificadosPorUsuario.get(uid) || 0;
        if (doUsuario >= MAX_AVISOS_POR_USUARIO) continue;
        try {
          const precoFmt = preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const alvoFmt = alvo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const id = await criarNotificacao({
            uid,
            tipo: 'produto',
            alertaId: alerta.id,
            oferta,
            precoAlvo: alvo,
            mensagem: `O preço caiu para ${precoFmt} (sua meta era ${alvoFmt}).`,
          });
          if (!id) continue;
          alerta.ultimoPrecoAvisado = preco;
          alerta.ultimoAvisoEm = new Date(agoraMs);
          await alerta.ref.update({
            ultimoPrecoAvisado: preco,
            ultimoAvisoEm: new Date(agoraMs),
            atualizadoEm: new Date(agoraMs),
          });
          resultado.notificados++;
          notificadosPorUsuario.set(uid, doUsuario + 1);
        } catch (error) {
          resultado.erros++;
          console.error('[alertas] Erro ao notificar alerta de produto:', error);
        }
      }
    }

    // Alertas de busca/pedido: título contém todos os tokens, preço <= alvo, sem duplicar oferta.
    for (const alerta of alertasBusca) {
      const uid = String(alerta.uid || '');
      if (!uid) continue;
      const alvo = Number(alerta.precoAlvo) || 0;
      const tokens: string[] = Array.isArray(alerta.tokens) ? alerta.tokens : [];
      for (const oferta of ofertas) {
        if (resultado.notificados >= MAX_NOTIFICACOES_EXECUCAO) break;
        const preco = Number(oferta.data.preco) || 0;
        if (preco > alvo) continue;
        if (!tituloContemTokens(oferta.data.titulo, tokens)) continue;
        resultado.avaliados++;
        if ((notificadosPorAlerta.get(alerta.id) || 0) >= MAX_AVISOS_POR_ALERTA_BUSCA) continue;
        if ((notificadosPorUsuario.get(uid) || 0) >= MAX_AVISOS_POR_USUARIO) continue;
        try {
          const precoFmt = preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const alvoFmt = alvo.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          const id = await criarNotificacao({
            uid,
            tipo: 'busca',
            alertaId: alerta.id,
            oferta,
            precoAlvo: alvo,
            docId: `${alerta.id}_${oferta.id}`.slice(0, 1400),
            mensagem: `Encontramos "${oferta.data.titulo}" por ${precoFmt} (seu limite era ${alvoFmt}).`,
          });
          if (!id) continue;
          resultado.notificados++;
          notificadosPorAlerta.set(alerta.id, (notificadosPorAlerta.get(alerta.id) || 0) + 1);
          notificadosPorUsuario.set(uid, (notificadosPorUsuario.get(uid) || 0) + 1);
        } catch (error) {
          resultado.erros++;
          console.error('[alertas] Erro ao notificar alerta de busca:', error);
        }
      }
    }

    return resultado;
  } catch (error) {
    resultado.erros++;
    console.error('[alertas] Falha ao processar alertas:', error);
    return resultado;
  }
}

/** Lista as últimas 50 notificações do usuário e o total de não lidas. */
export async function listarNotificacoes(
  uid: string
): Promise<{ naoLidas: number; notificacoes: Notificacao[] }> {
  const db = getAdminDb();
  const coll = db.collection('usuarios').doc(uid).collection('notificacoes');
  const snapshot = await coll.orderBy('criadoEm', 'desc').limit(50).get();
  const notificacoes = snapshot.docs.map((doc) => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      titulo: data.titulo || 'Oferta encontrada',
      mensagem: data.mensagem || '',
      ofertaId: data.ofertaId || '',
      ofertaTitulo: data.ofertaTitulo || '',
      ofertaPreco: Number(data.ofertaPreco) || 0,
      ofertaImagem: data.ofertaImagem || '',
      ofertaSlug: data.ofertaSlug || undefined,
      precoAlvo: Number(data.precoAlvo) || 0,
      tipo: data.tipo === 'busca' ? 'busca' : 'produto',
      alertaId: data.alertaId || '',
      lida: Boolean(data.lida),
      criadoEm: toMillisSeguro(data.criadoEm),
    } as Notificacao;
  });

  let naoLidas = 0;
  try {
    const countSnap = await coll.where('lida', '==', false).count().get();
    naoLidas = countSnap.data().count;
  } catch {
    naoLidas = notificacoes.filter((n) => !n.lida).length;
  }
  return { naoLidas, notificacoes };
}

/** Marca uma notificação (ou todas, quando id ausente) como lida. */
export async function marcarLidas(uid: string, id?: string): Promise<number> {
  const db = getAdminDb();
  const coll = db.collection('usuarios').doc(uid).collection('notificacoes');
  const agora = new Date();

  if (id) {
    const ref = coll.doc(id);
    const snap = await ref.get();
    if (!snap.exists) return 0;
    if (snap.data()?.lida === true) return 0;
    await ref.update({ lida: true, lidaEm: agora });
    return 1;
  }

  const naoLidasSnap = await coll.where('lida', '==', false).limit(400).get();
  if (naoLidasSnap.empty) return 0;
  let alteradas = 0;
  for (let i = 0; i < naoLidasSnap.docs.length; i += 400) {
    const batch = db.batch();
    for (const doc of naoLidasSnap.docs.slice(i, i + 400)) {
      batch.update(doc.ref, { lida: true, lidaEm: agora });
      alteradas++;
    }
    await batch.commit();
  }
  return alteradas;
}
