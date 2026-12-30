import { NextResponse } from 'next/server';
import { autenticarTokenApi } from '@/lib/api-token-auth';
import { processarMensagemMcp, rpcError } from '@/lib/mcp-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Servidor MCP (Model Context Protocol) via HTTP, JSON-RPC 2.0 em JSON (sem SSE).
 * Auth: Authorization: Bearer brt_live_... (escopo read).
 */
export async function POST(request: Request) {
  const auth = await autenticarTokenApi(request);
  if (!auth.ok) return auth.response;

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(rpcError(null, -32700, 'Parse error'), {
      status: 400,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return NextResponse.json(rpcError(null, -32600, 'Invalid Request'), {
        status: 400,
        headers: { 'Cache-Control': 'no-store' },
      });
    }
    const respostas = (await Promise.all(payload.map((mensagem) => processarMensagemMcp(mensagem)))).filter(
      (resposta): resposta is NonNullable<typeof resposta> => resposta !== null
    );
    if (respostas.length === 0) {
      return new Response(null, { status: 202 });
    }
    return NextResponse.json(respostas, { headers: { 'Cache-Control': 'no-store' } });
  }

  const resposta = await processarMensagemMcp(payload);
  if (!resposta) {
    return new Response(null, { status: 202 });
  }
  return NextResponse.json(resposta, { headers: { 'Cache-Control': 'no-store' } });
}

export async function GET() {
  return NextResponse.json(
    { error: 'Use POST com JSON-RPC 2.0 (MCP sem SSE).' },
    { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } }
  );
}
