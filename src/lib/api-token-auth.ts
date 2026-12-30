import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { getAdminDb } from './firebase-admin';
import { toMillisSeguro } from './price-trust';

export const API_TOKEN_PREFIX = 'brt_live_';
export const API_TOKEN_ESCOPO_READ = 'read';

const RATE_LIMIT_TOKEN_POR_MINUTO = 60;
const RATE_LIMIT_IP_POR_MINUTO = 120;
const JANELA_RATE_LIMIT_MS = 60_000;
const INTERVALO_ATUALIZAR_USO_MS = 5 * 60_000;

export interface ApiTokenAutenticado {
  id: string;
  nome: string;
  prefixo: string;
  escopo: string;
  hash: string;
}

export interface ApiTokenPublico {
  id: string;
  nome: string;
  prefixo: string;
  escopo: string;
  ativo: boolean;
  criadoEm: string | null;
  criadoPor: string | null;
  ultimoUsoEm: string | null;
  revogadoEm: string | null;
}

export interface ResultadoCriacaoToken {
  token: string;
  item: ApiTokenPublico;
}

type ResultadoAutenticacao =
  | { ok: true; token: ApiTokenAutenticado }
  | { ok: false; response: NextResponse };

interface JanelaRateLimit {
  contagem: number;
  resetEm: number;
}

// Limite em memória por instância serverless (documentado no README).
const janelasRateLimit = new Map<string, JanelaRateLimit>();

function consumirLimite(chave: string, maximo: number, agora = Date.now()): { permitido: boolean; retryAfter: number } {
  if (janelasRateLimit.size > 5000) {
    for (const [k, v] of janelasRateLimit) {
      if (v.resetEm <= agora) janelasRateLimit.delete(k);
    }
  }
  const atual = janelasRateLimit.get(chave);
  if (!atual || atual.resetEm <= agora) {
    janelasRateLimit.set(chave, { contagem: 1, resetEm: agora + JANELA_RATE_LIMIT_MS });
    return { permitido: true, retryAfter: 0 };
  }
  if (atual.contagem >= maximo) {
    return { permitido: false, retryAfter: Math.max(1, Math.ceil((atual.resetEm - agora) / 1000)) };
  }
  atual.contagem += 1;
  return { permitido: true, retryAfter: 0 };
}

export function hashTokenApi(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function paraIso(valor: unknown): string | null {
  const ms = toMillisSeguro(valor);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

function serializarTokenPublico(id: string, data: Record<string, any>): ApiTokenPublico {
  return {
    id,
    nome: typeof data.nome === 'string' ? data.nome : '',
    prefixo: typeof data.prefixo === 'string' ? data.prefixo : '',
    escopo: typeof data.escopo === 'string' ? data.escopo : API_TOKEN_ESCOPO_READ,
    ativo: data.ativo !== false,
    criadoEm: paraIso(data.criadoEm),
    criadoPor: typeof data.criadoPor === 'string' ? data.criadoPor : null,
    ultimoUsoEm: paraIso(data.ultimoUsoEm),
    revogadoEm: paraIso(data.revogadoEm),
  };
}

function extrairBearer(request: Request): string | null {
  const header = request.headers.get('authorization') || '';
  if (!header.toLowerCase().startsWith('bearer ')) return null;
  return header.slice(7).trim() || null;
}

function obterIp(request: Request): string {
  const encaminhado = request.headers.get('x-forwarded-for') || '';
  const primeiro = encaminhado.split(',')[0]?.trim();
  return primeiro || request.headers.get('x-real-ip')?.trim() || 'desconhecido';
}

/**
 * Valida o token Bearer `brt_live_...` pelo hash SHA-256 no Firestore.
 * Nunca armazena nem compara o token em texto puro; atualiza `ultimoUsoEm`
 * no máximo a cada 5 minutos (best-effort) para não gerar escrita por chamada.
 */
export async function verifyApiToken(request: Request): Promise<ApiTokenAutenticado | null> {
  const token = extrairBearer(request);
  if (!token || !token.startsWith(API_TOKEN_PREFIX) || token.length < API_TOKEN_PREFIX.length + 16) {
    return null;
  }

  const hash = hashTokenApi(token);
  const snapshot = await getAdminDb()
    .collection('apiTokens')
    .where('hash', '==', hash)
    .limit(1)
    .get();
  if (snapshot.empty) return null;

  const doc = snapshot.docs[0];
  const data = (doc.data() || {}) as Record<string, any>;
  if (data.ativo === false) return null;
  if (typeof data.hash !== 'string' || data.hash !== hash) return null;

  const info: ApiTokenAutenticado = {
    id: doc.id,
    nome: typeof data.nome === 'string' ? data.nome : '',
    prefixo: typeof data.prefixo === 'string' ? data.prefixo : '',
    escopo: typeof data.escopo === 'string' ? data.escopo : API_TOKEN_ESCOPO_READ,
    hash,
  };

  const ultimoUsoMs = toMillisSeguro(data.ultimoUsoEm);
  if (!ultimoUsoMs || Date.now() - ultimoUsoMs >= INTERVALO_ATUALIZAR_USO_MS) {
    void doc.ref.update({ ultimoUsoEm: new Date() }).catch(() => {});
  }

  return info;
}

function respostaErro(status: number, error: string, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(
    { error },
    { status, headers: { 'Cache-Control': 'no-store', ...headers } }
  );
}

/**
 * Fluxo completo das rotas /api/v1 e /api/mcp: formato do Bearer, hash no
 * Firestore, escopo `read`, rate limit por token (60/min) e proteção por IP
 * contra tentativas inválidas (120/min, por instância).
 */
export async function autenticarTokenApi(request: Request): Promise<ResultadoAutenticacao> {
  const limiteIp = consumirLimite(`ip:${obterIp(request)}`, RATE_LIMIT_IP_POR_MINUTO);
  if (!limiteIp.permitido) {
    return {
      ok: false,
      response: respostaErro(429, 'Limite de requisições excedido. Tente novamente em instantes.', {
        'Retry-After': String(limiteIp.retryAfter),
      }),
    };
  }

  let token: ApiTokenAutenticado | null = null;
  try {
    token = await verifyApiToken(request);
  } catch (error) {
    console.error('[api-auth] Erro ao validar token:', error);
    return { ok: false, response: respostaErro(500, 'Não foi possível validar o token.') };
  }

  if (!token) {
    return {
      ok: false,
      response: respostaErro(401, 'Token ausente ou inválido.', { 'WWW-Authenticate': 'Bearer' }),
    };
  }

  if (!token.escopo.split(/[\s,]+/).includes(API_TOKEN_ESCOPO_READ)) {
    return { ok: false, response: respostaErro(403, 'Token sem permissão para leitura.') };
  }

  const limiteToken = consumirLimite(`token:${token.hash}`, RATE_LIMIT_TOKEN_POR_MINUTO);
  if (!limiteToken.permitido) {
    return {
      ok: false,
      response: respostaErro(429, 'Limite de 60 requisições por minuto atingido para este token.', {
        'Retry-After': String(limiteToken.retryAfter),
      }),
    };
  }

  return { ok: true, token };
}

export async function criarToken(nome: string, criadoPor?: string | null): Promise<ResultadoCriacaoToken> {
  const nomeLimpo = String(nome || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!nomeLimpo) throw new Error('Informe um nome para o token.');

  const valor = randomBytes(24).toString('base64url');
  const token = `${API_TOKEN_PREFIX}${valor}`;
  const prefixo = `${token.slice(0, 15)}…`;
  const hash = hashTokenApi(token);
  const agora = new Date();

  const db = getAdminDb();
  const ref = await db.collection('apiTokens').add({
    nome: nomeLimpo,
    prefixo,
    hash,
    escopo: API_TOKEN_ESCOPO_READ,
    ativo: true,
    criadoEm: agora,
    criadoPor: criadoPor || null,
    ultimoUsoEm: null,
    revogadoEm: null,
  });

  return {
    token,
    item: serializarTokenPublico(ref.id, {
      nome: nomeLimpo,
      prefixo,
      escopo: API_TOKEN_ESCOPO_READ,
      ativo: true,
      criadoEm: agora,
      criadoPor: criadoPor || null,
      ultimoUsoEm: null,
      revogadoEm: null,
    }),
  };
}

export async function listarTokens(limite = 100): Promise<ApiTokenPublico[]> {
  const teto = Math.max(1, Math.min(200, Math.floor(limite) || 100));
  const snapshot = await getAdminDb()
    .collection('apiTokens')
    .orderBy('criadoEm', 'desc')
    .limit(teto)
    .get();
  return snapshot.docs.map((doc) => serializarTokenPublico(doc.id, (doc.data() || {}) as Record<string, any>));
}

/** Revogação lógica: mantém o registro para auditoria com `ativo: false`. */
export async function revogarToken(id: string): Promise<boolean> {
  const tokenId = String(id || '').trim();
  if (!tokenId) return false;
  try {
    await getAdminDb().collection('apiTokens').doc(tokenId).update({
      ativo: false,
      revogadoEm: new Date(),
    });
    return true;
  } catch (error: any) {
    if (error?.code === 5 || error?.code === 'not-found') return false;
    throw error;
  }
}
