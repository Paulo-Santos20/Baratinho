import { NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyUser } from '@/lib/admin-auth';
import { toMillisSeguro } from '@/lib/price-trust';
import { cupomExpiradoPorData, deveInvalidarCupom, temCupom } from '@/lib/coupons';

export const dynamic = 'force-dynamic';

interface VotoResultado {
  reportes: { funcionou: number; naoFuncionou: number };
  cupomStatus: 'ativo' | 'expirado' | 'invalido';
  voto: boolean;
}

// POST: vota "funcionou" (true) ou "não funcionou" (false) em um cupom.
// 1 voto por usuário por oferta (subcoleção cupomVotos/{uid}); pode ser alterado.
export async function POST(request: Request) {
  const user = await verifyUser(request);
  if (!user) return NextResponse.json({ error: 'Não autenticado.' }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const dealId = typeof body?.dealId === 'string' ? body.dealId.trim() : '';
    const funcionou = body?.funcionou;

    if (!dealId) return NextResponse.json({ error: 'dealId obrigatório.' }, { status: 400 });
    if (typeof funcionou !== 'boolean') {
      return NextResponse.json({ error: 'Informe se o cupom funcionou (true/false).' }, { status: 400 });
    }

    const db = getAdminDb();
    const ofertaRef = db.collection('ofertas').doc(dealId);
    const votoRef = ofertaRef.collection('cupomVotos').doc(user.uid);
    const agora = Date.now();

    // Validação rápida antes da transação para devolver mensagens claras.
    const snap = await ofertaRef.get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });
    }
    const data = (snap.data() || {}) as Record<string, any>;
    if (!temCupom(data)) {
      return NextResponse.json({ error: 'Esta oferta não tem cupom.' }, { status: 400 });
    }
    if (data.ativa === false) {
      return NextResponse.json({ error: 'Oferta inativa.' }, { status: 400 });
    }
    if (toMillisSeguro(data.dataCriacao) > agora) {
      return NextResponse.json({ error: 'Oferta ainda não publicada.' }, { status: 404 });
    }
    const expiraEm = toMillisSeguro(data.expiraEm);
    if (expiraEm > 0 && expiraEm <= agora) {
      return NextResponse.json({ error: 'Oferta expirada.' }, { status: 404 });
    }

    const resultado = await db.runTransaction<VotoResultado>(async (tx) => {
      const ofertaSnap = await tx.get(ofertaRef);
      if (!ofertaSnap.exists) throw new Error('OFERTA_NAO_ENCONTRADA');
      const votoSnap = await tx.get(votoRef);

      const dados = (ofertaSnap.data() || {}) as Record<string, any>;
      const reportesAtuais = dados.cupomReportes || {};
      let funcionouCount = Math.max(0, Number(reportesAtuais.funcionou) || 0);
      let naoFuncionouCount = Math.max(0, Number(reportesAtuais.naoFuncionou) || 0);

      const votoAnterior: boolean | null = votoSnap.exists ? Boolean(votoSnap.data()?.funcionou) : null;

      if (votoAnterior !== funcionou) {
        if (votoAnterior === true) funcionouCount = Math.max(0, funcionouCount - 1);
        if (votoAnterior === false) naoFuncionouCount = Math.max(0, naoFuncionouCount - 1);
        if (funcionou) funcionouCount += 1;
        else naoFuncionouCount += 1;
      }

      const invalido = deveInvalidarCupom(funcionouCount, naoFuncionouCount);
      let cupomStatus: 'ativo' | 'expirado' | 'invalido';
      if (invalido) cupomStatus = 'invalido';
      else if (cupomExpiradoPorData(dados as any, agora) || dados.cupomStatus === 'expirado') cupomStatus = 'expirado';
      else cupomStatus = 'ativo';

      const agoraData = new Date();
      tx.set(
        votoRef,
        {
          funcionou,
          ...(votoSnap.exists ? {} : { criadoEm: agoraData }),
          atualizadoEm: agoraData,
        },
        { merge: true }
      );
      tx.update(ofertaRef, {
        cupomReportes: { funcionou: funcionouCount, naoFuncionou: naoFuncionouCount },
        cupomStatus,
        cupomUltimaVerificacao: agoraData,
      });

      return {
        reportes: { funcionou: funcionouCount, naoFuncionou: naoFuncionouCount },
        cupomStatus,
        voto: funcionou,
      };
    });

    return NextResponse.json({ success: true, ...resultado });
  } catch (error: any) {
    if (error?.message === 'OFERTA_NAO_ENCONTRADA') {
      return NextResponse.json({ error: 'Oferta não encontrada.' }, { status: 404 });
    }
    console.error('Erro ao registrar voto do cupom:', error);
    return NextResponse.json({ error: 'Erro ao registrar voto.' }, { status: 500 });
  }
}
