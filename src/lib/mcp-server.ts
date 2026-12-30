import 'server-only';
import {
  buscarOfertasPublicas,
  listarCuponsPublicos,
  obterOfertaPublica,
  obterStatusPublico,
} from './public-api';

export const MCP_PROTOCOL_VERSION_PADRAO = '2024-11-05';
export const MCP_SERVER_INFO = { name: 'baratinho', version: '1.0.0' };

export const MCP_TOOLS = [
  {
    name: 'buscar_ofertas',
    description:
      'Busca ofertas públicas ativas do Baratinho por texto, categoria, loja e ordenação. Retorna ofertas paginadas (até 50 por página).',
    inputSchema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Texto para buscar em título, loja e categoria.' },
        query: { type: 'string', description: 'Alias de q (texto para buscar em título, loja e categoria).' },
        categoria: { type: 'string', description: 'Categoria ou slug da categoria (ex.: celulares).' },
        loja: { type: 'string', description: 'Nome ou slug da loja (ex.: Amazon, Mercado Livre).' },
        ordem: {
          type: 'string',
          enum: ['recentes', 'nota', 'menor_preco'],
          description: 'Ordenação: recentes (padrão), nota (Destaques) ou menor_preco.',
        },
        limite: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
        pagina: { type: 'integer', minimum: 1, default: 1 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'obter_oferta',
    description: 'Obtém os detalhes públicos de uma oferta pelo slug, incluindo ofertas do mesmo produto em outras lojas.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: 'Slug da oferta (ex.: ar-condicionado-...).' },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'listar_cupons',
    description: 'Lista os cupons de desconto ativos e válidos no momento (opcionalmente filtrando por loja).',
    inputSchema: {
      type: 'object',
      properties: {
        loja: { type: 'string', description: 'Nome ou slug da loja para filtrar os cupons.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'status_site',
    description: 'Retorna a saúde do sync, o status das fontes e os contadores de ofertas do Baratinho.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
] as const;

type JsonRpcId = string | number | null;

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export function rpcResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, result };
}

export function rpcError(id: JsonRpcId, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: '2.0', id, error: { code, message, ...(data !== undefined ? { data } : {}) } };
}

function extrairId(valor: unknown): JsonRpcId {
  if (typeof valor === 'string' || typeof valor === 'number' || valor === null) return valor;
  return null;
}

function resultadoFerramenta(valor: unknown, isError = false) {
  return {
    content: [{ type: 'text', text: JSON.stringify(valor) }],
    ...(isError ? { isError: true } : {}),
  };
}

async function executarFerramenta(nome: string, args: Record<string, unknown>) {
  if (nome === 'buscar_ofertas') {
    const resultado = await buscarOfertasPublicas({
      q:
        typeof args.q === 'string'
          ? args.q
          : typeof args.query === 'string'
            ? args.query
            : undefined,
      categoria: typeof args.categoria === 'string' ? args.categoria : undefined,
      loja: typeof args.loja === 'string' ? args.loja : undefined,
      ordem: typeof args.ordem === 'string' ? args.ordem : undefined,
      limite:
        typeof args.limite === 'number' || typeof args.limite === 'string' ? args.limite : undefined,
      pagina:
        typeof args.pagina === 'number' || typeof args.pagina === 'string' ? args.pagina : undefined,
    });
    return resultadoFerramenta(resultado);
  }

  if (nome === 'obter_oferta') {
    const slug = typeof args.slug === 'string' ? args.slug.trim() : '';
    if (!slug) return resultadoFerramenta({ error: 'Informe o parâmetro "slug".' }, true);
    const resultado = await obterOfertaPublica(slug);
    if (!resultado) return resultadoFerramenta({ error: 'Oferta não encontrada.' }, true);
    return resultadoFerramenta(resultado);
  }

  if (nome === 'listar_cupons') {
    const resultado = await listarCuponsPublicos(typeof args.loja === 'string' ? args.loja : undefined);
    return resultadoFerramenta(resultado);
  }

  if (nome === 'status_site') {
    const status = await obterStatusPublico();
    return resultadoFerramenta({ api: 'v1', ...status });
  }

  return null;
}

/**
 * Processa uma mensagem JSON-RPC 2.0 do MCP (sem SSE).
 * Retorna null para notificações (o transporte HTTP responde 202 sem corpo).
 */
export async function processarMensagemMcp(mensagem: unknown): Promise<JsonRpcResponse | null> {
  if (!mensagem || typeof mensagem !== 'object' || Array.isArray(mensagem)) {
    return rpcError(null, -32600, 'Invalid Request');
  }

  const msg = mensagem as Record<string, any>;
  const temId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const id = extrairId(msg.id);

  if (!temId) {
    // Notificações (ex.: notifications/initialized) não recebem resposta JSON-RPC.
    return null;
  }

  if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(id, -32600, 'Invalid Request');
  }

  try {
    if (msg.method === 'initialize') {
      const protocolVersion =
        typeof msg.params?.protocolVersion === 'string' && msg.params.protocolVersion.trim()
          ? msg.params.protocolVersion.trim().slice(0, 40)
          : MCP_PROTOCOL_VERSION_PADRAO;
      return rpcResult(id, {
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
      });
    }

    if (msg.method === 'ping') {
      return rpcResult(id, {});
    }

    if (msg.method === 'tools/list') {
      return rpcResult(id, { tools: MCP_TOOLS });
    }

    if (msg.method === 'tools/call') {
      const params = msg.params;
      if (!params || typeof params !== 'object' || typeof params.name !== 'string') {
        return rpcError(id, -32602, 'Invalid params');
      }
      if (!MCP_TOOLS.some((tool) => tool.name === params.name)) {
        return rpcError(id, -32602, `Ferramenta desconhecida: ${params.name}`);
      }
      const args =
        params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
          ? (params.arguments as Record<string, unknown>)
          : {};
      try {
        const resultado = await executarFerramenta(params.name, args);
        if (!resultado) return rpcError(id, -32602, 'Invalid params');
        return rpcResult(id, resultado);
      } catch (error) {
        console.error(`[mcp] Erro ao executar ferramenta ${params.name}:`, error);
        return rpcResult(
          id,
          resultadoFerramenta({ error: 'Falha ao executar a ferramenta.' }, true)
        );
      }
    }

    return rpcError(id, -32601, 'Method not found');
  } catch (error) {
    console.error('[mcp] Erro ao processar mensagem:', error);
    return rpcError(id, -32603, 'Internal error');
  }
}
