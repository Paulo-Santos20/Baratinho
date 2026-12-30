import { NextResponse } from 'next/server';
import { getCommitAtual, getSaudeSistema } from '@/lib/health';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/** Saúde pública do sync: nunca expõe segredos ou mensagens de erro completas. */
export async function GET() {
  try {
    const saude = await getSaudeSistema();
    return NextResponse.json(
      { ...saude, commit: getCommitAtual() },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[health] Erro ao consultar saúde do sync:', error);
    return NextResponse.json(
      { ok: false, error: 'Não foi possível consultar a saúde do sistema.' },
      { status: 500 }
    );
  }
}
