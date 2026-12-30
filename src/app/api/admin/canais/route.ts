import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { CANAL_TELEGRAM } from '@/lib/canal-queue';
import {
  configTelegramPublica,
  diaNoFuso,
  dentroJanelaHorario,
  enviarMensagemTeste,
  getTelegramConfig,
  proximaAberturaJanela,
} from '@/lib/telegram';
import { toMillisSeguro } from '@/lib/price-trust';

export const dynamic = 'force-dynamic';

function paraIso(valor: unknown): string | null {
  const ms = toMillisSeguro(valor);
  return ms > 0 ? new Date(ms).toISOString() : null;
}

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  try {
    const db = getAdminDb();
    const agora = new Date();
    const agoraMs = agora.getTime();
    const config = getTelegramConfig();

    const [estadoSnap, enviosSnap] = await Promise.all([
      db.collection('canais').doc(CANAL_TELEGRAM).get(),
      db.collection('enviosCanal').where('canal', '==', CANAL_TELEGRAM).limit(100).get(),
    ]);

    const estadoRaw = (estadoSnap.exists ? estadoSnap.data() || {} : {}) as Record<string, any>;
    const diaAtual = diaNoFuso(agora);
    const mesmoDia = estadoRaw.dia === diaAtual;
    const enviadosHoje = mesmoDia ? Math.max(0, Number(estadoRaw.enviadosHoje) || 0) : 0;
    const simuladosHoje = mesmoDia ? Math.max(0, Number(estadoRaw.simuladosHoje) || 0) : 0;
    const reaisHoje = Math.max(0, enviadosHoje - simuladosHoje);
    const ultimoEnvioEm = paraIso(estadoRaw.ultimoEnvioEm);
    const ultimoEnvioMs = toMillisSeguro(estadoRaw.ultimoEnvioEm);
    const janelaAberta = dentroJanelaHorario(agora, config);
    const proximaJanela = janelaAberta ? null : proximaAberturaJanela(agora, config)?.toISOString() ?? null;
    const proximoEnvioMs = ultimoEnvioMs > 0 ? ultimoEnvioMs + config.intervaloMin * 60_000 : 0;

    const ultimosEnvios = enviosSnap.docs
      .map((doc) => {
        const data = (doc.data() || {}) as Record<string, any>;
        return {
          id: doc.id,
          ofertaId: typeof data.ofertaId === 'string' ? data.ofertaId : '',
          titulo: typeof data.titulo === 'string' ? data.titulo : '',
          status: typeof data.status === 'string' ? data.status : 'desconhecido',
          tentativas: Math.max(0, Number(data.tentativas) || 0),
          erro: typeof data.erro === 'string' ? data.erro : null,
          modoTeste: Boolean(data.modoTeste),
          criadoEm: paraIso(data.criadoEm),
          ultimaTentativaEm: paraIso(data.ultimaTentativaEm),
          enviadoEm: paraIso(data.enviadoEm),
          messageId: typeof data.messageId === 'number' ? data.messageId : null,
        };
      })
      .sort((a, b) => {
        const msA = new Date(a.ultimaTentativaEm || a.criadoEm || 0).getTime() || 0;
        const msB = new Date(b.ultimaTentativaEm || b.criadoEm || 0).getTime() || 0;
        return msB - msA;
      })
      .slice(0, 20);

    return NextResponse.json(
      {
        agora: agora.toISOString(),
        telegram: {
          config: configTelegramPublica(config),
          estado: {
            dia: mesmoDia ? estadoRaw.dia : diaAtual,
            enviadosHoje,
            simuladosHoje,
            reaisHoje,
            totalEnviados: Math.max(0, Number(estadoRaw.totalEnviados) || 0),
            ultimoEnvioEm,
          },
          restantesHoje: Math.max(0, config.maxPorDia - enviadosHoje),
          janelaAberta,
          proximaJanela,
          proximoEnvioPermitidoEm:
            proximoEnvioMs > agoraMs ? new Date(proximoEnvioMs).toISOString() : null,
          ultimosEnvios,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    console.error('[admin/canais] Erro ao carregar canal Telegram:', error);
    return NextResponse.json({ error: 'Erro ao carregar o canal Telegram.' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof NextResponse) return admin;

  let body: any = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (body?.acao !== 'testar') {
    return NextResponse.json({ error: 'Ação inválida. Use { "acao": "testar" }.' }, { status: 400 });
  }

  const resultado = await enviarMensagemTeste();
  if (!resultado.ok) {
    return NextResponse.json({ error: resultado.erro || 'Falha no teste do Telegram.' }, { status: resultado.statusHttp || 400 });
  }
  return NextResponse.json({
    ok: true,
    simulado: Boolean(resultado.simulado),
    messageId: resultado.messageId ?? null,
  });
}
