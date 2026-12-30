"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Database,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Megaphone,
  Play,
  PlusCircle,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch } from '@/lib/api-client';
import { getAdminEmail } from '@/lib/admin-email';

const ADMIN_EMAIL = getAdminEmail();

type Frescor = 'ok' | 'atrasado' | 'critico' | 'sem_execucao';

interface ResultadoResumo {
  em: string | null;
  ok: boolean;
  duracaoMs: number;
  resumo: string | null;
  erro: string | null;
  bloqueado: boolean;
}

interface FonteStatus {
  fonte: string;
  ultimaExecucao: string | null;
  ultimoSucesso: string | null;
  ultimaFalha: string | null;
  falhasConsecutivas: number;
  bloqueado: boolean;
  bloqueadoAte: string | null;
  ultimoErro: string | null;
  duracaoMs: number | null;
  ultimosResultados: ResultadoResumo[];
  frescor: Frescor;
  proximoPermitidoEm: string | null;
}

interface RespostaStatus {
  agora: string;
  fontes: FonteStatus[];
  contagens: { publicadas: number; agendadas: number; total: number };
  ultimaExecucao: FonteStatus | null;
}

interface TelegramConfigPublica {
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

interface EnvioCanalResumo {
  id: string;
  ofertaId: string;
  titulo: string;
  status: string;
  tentativas: number;
  erro: string | null;
  modoTeste: boolean;
  criadoEm: string | null;
  ultimaTentativaEm: string | null;
  enviadoEm: string | null;
  messageId: number | null;
}

interface RespostaCanais {
  agora: string;
  telegram: {
    config: TelegramConfigPublica;
    estado: {
      dia: string;
      enviadosHoje: number;
      simuladosHoje: number;
      reaisHoje: number;
      totalEnviados: number;
      ultimoEnvioEm: string | null;
    };
    restantesHoje: number;
    janelaAberta: boolean;
    proximaJanela: string | null;
    proximoEnvioPermitidoEm: string | null;
    ultimosEnvios: EnvioCanalResumo[];
  };
}

const STATUS_ENVIO: Record<string, { label: string; classe: string }> = {
  enviado: { label: 'Enviado', classe: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  simulado: { label: 'Simulado', classe: 'bg-sky-50 text-sky-700 border-sky-200' },
  falhou: { label: 'Falhou', classe: 'bg-amber-50 text-amber-700 border-amber-200' },
  erro: { label: 'Erro definitivo', classe: 'bg-red-50 text-red-700 border-red-200' },
};

function formatarHoraConfig(hora: number): string {
  return `${String(hora).padStart(2, '0')}h`;
}

const BADGES: Record<Frescor, { label: string; classe: string }> = {
  ok: { label: 'OK', classe: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  atrasado: { label: 'Atrasado', classe: 'bg-amber-50 text-amber-700 border-amber-200' },
  critico: { label: 'Crítico', classe: 'bg-red-50 text-red-700 border-red-200' },
  sem_execucao: { label: 'Sem execução', classe: 'bg-slate-100 text-slate-600 border-slate-200' },
};

const NOMES: Record<string, string> = {
  awin: 'Awin',
  lomadee: 'Lomadee',
  admitad: 'Admitad',
  mercadolivre: 'Mercado Livre',
  shopee: 'Shopee',
};

function formatarDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function tempoRelativo(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = new Date(iso).getTime();
  if (!Number.isFinite(ms)) return '';
  const diff = Math.max(0, Date.now() - ms);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'agora mesmo';
  if (min < 60) return `há ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `há ${dias} dia${dias !== 1 ? 's' : ''}`;
}

function formatarDuracao(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export default function SaudeSyncAdminPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = user?.email?.toLowerCase() === ADMIN_EMAIL;

  const [dados, setDados] = useState<RespostaStatus | null>(null);
  const [canal, setCanal] = useState<RespostaCanais | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [atualizando, setAtualizando] = useState(false);
  const [sincronizando, setSincronizando] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<Record<string, { ok: boolean; texto: string }>>({});
  const [acaoTelegram, setAcaoTelegram] = useState<'teste' | 'processar' | null>(null);
  const [mensagemTelegram, setMensagemTelegram] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    if (!loading && !isAdmin) {
      router.replace('/');
    }
  }, [loading, isAdmin, router]);

  const carregar = useCallback(async (silencioso = false) => {
    if (silencioso) setAtualizando(true);
    else setCarregando(true);
    setErro('');
    try {
      const [res, resCanal] = await Promise.all([
        authFetch('/api/admin/sync-status'),
        authFetch('/api/admin/canais').catch(() => null),
      ]);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erro ao carregar status do sync.');
      setDados(data);
      if (resCanal) {
        const dataCanal = await resCanal.json().catch(() => null);
        if (resCanal.ok && dataCanal) setCanal(dataCanal);
      }
    } catch (error: any) {
      console.error('Erro ao carregar saúde do sync:', error);
      setErro(error?.message || 'Erro ao carregar status do sync.');
    } finally {
      setCarregando(false);
      setAtualizando(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) carregar();
  }, [isAdmin, carregar]);

  const forcarSync = async (fonte: string) => {
    setSincronizando(fonte);
    setMensagens((prev) => {
      const proximo = { ...prev };
      delete proximo[fonte];
      return proximo;
    });
    try {
      const res = await authFetch(`/api/sync/${fonte}?force=1`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Erro ${res.status} ao sincronizar.`);

      let texto = '';
      if (data?.ignorado) {
        texto = `Ignorado: ${data.motivo || 'sincronização bloqueada'}`;
      } else {
        const partes = [data?.status || data?.message || 'Sincronização concluída.'];
        if (typeof data?.novosProdutos === 'number') partes.push(`novos: ${data.novosProdutos}`);
        if (typeof data?.atualizados === 'number') partes.push(`atualizados: ${data.atualizados}`);
        if (typeof data?.ignorados === 'number') partes.push(`ignorados: ${data.ignorados}`);
        if (typeof data?.desativados === 'number') partes.push(`desativados: ${data.desativados}`);
        if (typeof data?.alertasNotificados === 'number') partes.push(`alertas: ${data.alertasNotificados}`);
        if (Array.isArray(data?.falhas) && data.falhas.length > 0) {
          partes.push(`${data.falhas.length} falha(s) parcial(is)`);
        }
        texto = partes.join(' · ');
      }
      setMensagens((prev) => ({ ...prev, [fonte]: { ok: true, texto } }));
    } catch (error: any) {
      setMensagens((prev) => ({
        ...prev,
        [fonte]: { ok: false, texto: error?.message || 'Falha ao sincronizar.' },
      }));
    } finally {
      setSincronizando(null);
      await carregar(true);
    }
  };

  const enviarTesteTelegram = async () => {
    setAcaoTelegram('teste');
    setMensagemTelegram(null);
    try {
      const res = await authFetch('/api/admin/canais', {
        method: 'POST',
        body: JSON.stringify({ acao: 'testar' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Erro ${res.status} ao testar o Telegram.`);
      setMensagemTelegram({
        ok: true,
        texto: data?.simulado
          ? 'Teste simulado (TELEGRAM_MODO_TESTE=true): nada foi enviado ao Telegram.'
          : `Mensagem de teste enviada ao Telegram${data?.messageId ? ` (id ${data.messageId})` : ''}.`,
      });
    } catch (error: any) {
      setMensagemTelegram({ ok: false, texto: error?.message || 'Falha no teste do Telegram.' });
    } finally {
      setAcaoTelegram(null);
    }
  };

  const processarTelegramAgora = async () => {
    setAcaoTelegram('processar');
    setMensagemTelegram(null);
    try {
      const res = await authFetch('/api/canais/telegram/processar');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || `Erro ${res.status} ao processar o Telegram.`);
      let texto: string;
      if (data?.ignorado) {
        const extra = data?.proximaJanela
          ? ` Próxima janela: ${formatarDataHora(data.proximaJanela)}.`
          : data?.proximoEnvioEm
            ? ` Próximo envio: ${formatarDataHora(data.proximoEnvioEm)}.`
            : '';
        texto = `Ignorado: ${data?.motivo || 'nada a fazer agora.'}${extra}`;
      } else {
        texto = `Enviados: ${data?.enviados ?? 0} · Simulados: ${data?.simulados ?? 0} · Restantes hoje: ${data?.restantesHoje ?? 0}`;
        if (data?.erros) texto += ` · Erros: ${data.erros}`;
      }
      setMensagemTelegram({ ok: !data?.erros, texto });
    } catch (error: any) {
      setMensagemTelegram({ ok: false, texto: error?.message || 'Falha ao processar o Telegram.' });
    } finally {
      setAcaoTelegram(null);
      await carregar(true);
    }
  };

  const tg = canal?.telegram || null;

  if (loading || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-orange-500" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      <div className="bg-slate-900 w-full py-4 px-6 mb-8 shadow-md">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4 flex-wrap">
          <Link href="/" className="text-slate-300 hover:text-white flex items-center gap-2 font-medium transition-colors">
            <ArrowLeft size={20} /> Voltar para o Site
          </Link>
          <div className="flex items-center gap-3 flex-wrap">
            <Link
              href="/admin/nova"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <PlusCircle size={18} /> Nova Oferta
            </Link>
            <Link
              href="/admin/gerenciar"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <LayoutDashboard size={18} /> Gerenciar Ofertas
            </Link>
            <Link
              href="/admin/tokens"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <KeyRound size={18} /> Tokens da API
            </Link>
            <div className="hidden sm:flex items-center gap-2 text-emerald-400 font-bold text-sm bg-emerald-400/10 px-3 py-1.5 rounded-full">
              <ShieldCheck size={18} /> Admin
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <Activity className="text-orange-500" size={30} /> Saúde do Sync
            </h1>
            <p className="text-slate-500 mt-1">
              Frescor, bloqueios por backoff e contadores das ofertas. O botão de sincronizar ignora o bloqueio.
            </p>
          </div>
          <button
            type="button"
            onClick={() => carregar(true)}
            disabled={atualizando || carregando}
            className="inline-flex items-center gap-2 bg-white border border-slate-200 text-slate-700 font-bold text-sm px-4 py-2.5 rounded-xl hover:border-orange-300 hover:text-orange-600 transition-colors disabled:opacity-60 shadow-sm"
          >
            <RefreshCw size={16} className={atualizando ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>

        {erro && (
          <div role="alert" className="p-4 rounded-2xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium">
            {erro}
          </div>
        )}

        {carregando && !dados ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-28 bg-slate-200/60 animate-pulse rounded-3xl" />
            ))}
          </div>
        ) : dados ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                  <Database size={22} />
                </div>
                <div>
                  <div className="text-3xl font-black text-slate-900 leading-none">{dados.contagens.publicadas}</div>
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-1">Publicadas</div>
                </div>
              </div>
              <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center">
                  <Clock size={22} />
                </div>
                <div>
                  <div className="text-3xl font-black text-slate-900 leading-none">{dados.contagens.agendadas}</div>
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-1">Agendadas (drip)</div>
                </div>
              </div>
              <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-orange-50 text-orange-500 flex items-center justify-center">
                  <Activity size={22} />
                </div>
                <div>
                  <div className="text-3xl font-black text-slate-900 leading-none">{dados.contagens.total}</div>
                  <div className="text-[11px] font-black uppercase tracking-wider text-slate-400 mt-1">Total</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {dados.fontes.map((fonte) => {
                const badge = BADGES[fonte.frescor] || BADGES.sem_execucao;
                const msg = mensagens[fonte.fonte];
                const desativada = fonte.fonte === 'shopee';
                const ultimoResumo = fonte.ultimosResultados[fonte.ultimosResultados.length - 1];
                const processando = sincronizando === fonte.fonte;
                return (
                  <div
                    key={fonte.fonte}
                    className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 flex flex-col gap-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="text-xl font-black text-slate-900 tracking-tight">
                          {NOMES[fonte.fonte] || fonte.fonte}
                        </h2>
                        <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">{fonte.fonte}</p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-full border ${badge.classe}`}
                      >
                        {fonte.frescor === 'ok' ? (
                          <CheckCircle2 size={14} />
                        ) : fonte.frescor === 'critico' || fonte.frescor === 'atrasado' ? (
                          <AlertTriangle size={14} />
                        ) : (
                          <Clock size={14} />
                        )}
                        {badge.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Última execução</div>
                        <div className="font-bold text-slate-700">
                          {formatarDataHora(fonte.ultimaExecucao)}
                          {fonte.ultimaExecucao && (
                            <span className="text-slate-400 font-medium"> · {tempoRelativo(fonte.ultimaExecucao)}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Último sucesso</div>
                        <div className="font-bold text-slate-700">
                          {formatarDataHora(fonte.ultimoSucesso)}
                          {fonte.ultimoSucesso && (
                            <span className="text-slate-400 font-medium"> · {tempoRelativo(fonte.ultimoSucesso)}</span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Falhas consecutivas</div>
                        <div className={`font-bold ${fonte.falhasConsecutivas > 0 ? 'text-red-600' : 'text-slate-700'}`}>
                          {fonte.falhasConsecutivas}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Duração</div>
                        <div className="font-bold text-slate-700">{formatarDuracao(fonte.duracaoMs)}</div>
                      </div>
                      {fonte.proximoPermitidoEm && (
                        <div className="col-span-2">
                          <div className="text-[10px] font-black uppercase tracking-wider text-amber-600">
                            Próxima tentativa permitida
                          </div>
                          <div className="font-bold text-amber-700">{formatarDataHora(fonte.proximoPermitidoEm)}</div>
                        </div>
                      )}
                      {fonte.ultimoErro && (
                        <div className="col-span-2">
                          <div className="text-[10px] font-black uppercase tracking-wider text-red-500">Último erro</div>
                          <div className="text-xs font-medium text-red-600 break-words bg-red-50 border border-red-100 rounded-xl px-3 py-2 mt-1">
                            {fonte.ultimoErro}
                          </div>
                        </div>
                      )}
                      {ultimoResumo && (
                        <div className="col-span-2">
                          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                            Último resultado ({fonte.ultimosResultados.length} registro{fonte.ultimosResultados.length !== 1 && 's'})
                          </div>
                          <div className="text-xs font-medium text-slate-500 break-words mt-0.5">
                            {ultimoResumo.ok ? 'OK' : 'Falha'}
                            {ultimoResumo.resumo ? ` · ${ultimoResumo.resumo}` : ''}
                            {!ultimoResumo.ok && ultimoResumo.erro ? ` · ${ultimoResumo.erro}` : ''}
                          </div>
                        </div>
                      )}
                    </div>

                    {msg && (
                      <div
                        role="status"
                        className={`text-sm font-medium rounded-2xl px-4 py-3 border break-words ${
                          msg.ok
                            ? 'bg-emerald-50 border-emerald-100 text-emerald-700'
                            : 'bg-red-50 border-red-100 text-red-600'
                        }`}
                      >
                        {msg.texto}
                      </div>
                    )}

                    <div className="mt-auto flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => forcarSync(fonte.fonte)}
                        disabled={sincronizando !== null || desativada}
                        title={desativada ? 'Integração Shopee desativada' : 'Executa o sync ignorando o bloqueio de backoff'}
                        className="inline-flex items-center gap-2 bg-orange-500 text-white font-black text-sm px-5 py-3 rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-orange-200"
                      >
                        {processando ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        {desativada ? 'Desativada' : processando ? 'Sincronizando...' : 'Sincronizar agora'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {tg && (
              <section
                aria-labelledby="titulo-canal-telegram"
                className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 flex flex-col gap-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                  <div>
                    <h2
                      id="titulo-canal-telegram"
                      className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2"
                    >
                      <Megaphone className="text-sky-500" size={24} /> Canal Telegram
                    </h2>
                    <p className="text-slate-500 text-sm mt-1">
                      Fila drip com filtros de desconto/nota, janela de horário e limite diário (fuso America/Sao_Paulo).
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-full border ${
                        tg.config.enabled
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {tg.config.enabled ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                      {tg.config.enabled ? 'Ativado' : 'Desativado'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-full border ${
                        tg.config.modoTeste
                          ? 'bg-sky-50 text-sky-700 border-sky-200'
                          : 'bg-orange-50 text-orange-700 border-orange-200'
                      }`}
                    >
                      {tg.config.modoTeste ? 'Modo teste' : 'Envio real'}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Enviados hoje</div>
                    <div className="text-2xl font-black text-slate-900 leading-tight">
                      {tg.estado.enviadosHoje}
                      <span className="text-sm font-bold text-slate-400"> / {tg.config.maxPorDia}</span>
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {tg.estado.reaisHoje} reais · {tg.estado.simuladosHoje} simulados
                    </div>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Restantes hoje</div>
                    <div className="text-2xl font-black text-slate-900 leading-tight">{tg.restantesHoje}</div>
                    <div className="text-[11px] font-semibold text-slate-500">Total: {tg.estado.totalEnviados}</div>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Último envio</div>
                    <div className="text-sm font-bold text-slate-700 mt-1">
                      {formatarDataHora(tg.estado.ultimoEnvioEm)}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {tg.estado.ultimoEnvioEm ? tempoRelativo(tg.estado.ultimoEnvioEm) : 'nenhum ainda'}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">Janela de envio</div>
                    <div className={`text-sm font-bold mt-1 ${tg.janelaAberta ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {tg.janelaAberta ? 'Aberta' : 'Fechada'}
                    </div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {formatarHoraConfig(tg.config.horarioInicio)}–{formatarHoraConfig(tg.config.horarioFim)}
                      {tg.proximaJanela ? ` · abre ${formatarDataHora(tg.proximaJanela)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-500 leading-relaxed bg-slate-50/70 border border-slate-100 rounded-2xl px-4 py-3">
                  <span className="font-bold text-slate-600">Regras:</span> desconto mínimo {tg.config.minDesconto}% · nota
                  mínima {tg.config.minNota} · categorias{' '}
                  {tg.config.categorias.length > 0 ? tg.config.categorias.join(', ') : 'todas'} · lojas bloqueadas{' '}
                  {tg.config.lojasBloqueadas.length > 0 ? tg.config.lojasBloqueadas.join(', ') : 'nenhuma'} · intervalo{' '}
                  {tg.config.intervaloMin} min · lote {tg.config.lote} por execução.
                  <br />
                  <span className="font-bold text-slate-600">Configuração:</span> chat{' '}
                  {tg.config.chatIdConfigurado ? tg.config.chatIdPublico || 'configurado' : 'não configurado'} · token{' '}
                  {tg.config.tokenConfigurado ? 'configurado' : 'não configurado'}.
                  {tg.proximoEnvioPermitidoEm && (
                    <>
                      {' '}
                      · próximo envio permitido a partir de {formatarDataHora(tg.proximoEnvioPermitidoEm)}.
                    </>
                  )}
                </div>

                {mensagemTelegram && (
                  <div
                    role="status"
                    className={`text-sm font-medium rounded-2xl px-4 py-3 border break-words ${
                      mensagemTelegram.ok
                        ? 'bg-emerald-50 border-emerald-100 text-emerald-700'
                        : 'bg-red-50 border-red-100 text-red-600'
                    }`}
                  >
                    {mensagemTelegram.texto}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={enviarTesteTelegram}
                      disabled={acaoTelegram !== null || !tg.config.enabled}
                      title={
                        tg.config.enabled
                          ? 'Envia uma mensagem de teste para o chat configurado'
                          : 'Ative TELEGRAM_ENABLED=true para usar o canal'
                      }
                      className="inline-flex items-center gap-2 bg-white border border-slate-200 text-slate-700 font-bold text-sm px-4 py-2.5 rounded-xl hover:border-sky-300 hover:text-sky-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                    >
                      {acaoTelegram === 'teste' ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                      Enviar teste
                    </button>
                    <button
                      type="button"
                      onClick={processarTelegramAgora}
                      disabled={acaoTelegram !== null || !tg.config.enabled}
                      title={
                        tg.config.enabled
                          ? 'Processa a fila respeitando horário, intervalo e limite diário'
                          : 'Ative TELEGRAM_ENABLED=true para usar o canal'
                      }
                      className="inline-flex items-center gap-2 bg-orange-500 text-white font-black text-sm px-5 py-2.5 rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-sm shadow-orange-200"
                    >
                      {acaoTelegram === 'processar' ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <Play size={16} />
                      )}
                      Processar agora
                    </button>
                  </div>
                  {!tg.config.enabled && (
                    <span className="text-xs font-semibold text-slate-400">
                      Defina TELEGRAM_ENABLED=true na Vercel para ativar o canal.
                    </span>
                  )}
                </div>

                <div>
                  <div className="text-[10px] font-black uppercase tracking-wider text-slate-400 mb-2">
                    Últimos envios ({tg.ultimosEnvios.length})
                  </div>
                  {tg.ultimosEnvios.length === 0 ? (
                    <p className="text-xs font-medium text-slate-400">Nenhum envio registrado ainda.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-100 rounded-2xl overflow-hidden">
                      {tg.ultimosEnvios.slice(0, 10).map((envio) => {
                        const badge = STATUS_ENVIO[envio.status] || {
                          label: envio.status,
                          classe: 'bg-slate-100 text-slate-600 border-slate-200',
                        };
                        const quando = envio.enviadoEm || envio.ultimaTentativaEm || envio.criadoEm;
                        return (
                          <li key={envio.id} className="px-4 py-3 bg-white flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-800 truncate">
                                {envio.titulo || envio.ofertaId}
                              </div>
                              <div className="text-[11px] font-medium text-slate-400">
                                {formatarDataHora(quando)} · {envio.tentativas} tentativa
                                {envio.tentativas !== 1 ? 's' : ''}
                                {envio.messageId ? ` · msg ${envio.messageId}` : ''}
                              </div>
                              {envio.erro && (
                                <div className="text-[11px] font-medium text-red-600 break-words mt-0.5">
                                  {envio.erro}
                                </div>
                              )}
                            </div>
                            <span
                              className={`shrink-0 inline-flex items-center text-[10px] font-black px-2 py-1 rounded-full border ${badge.classe}`}
                            >
                              {badge.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {dados.ultimaExecucao && (
              <p className="text-xs text-slate-400 font-medium text-center">
                Última execução registrada: {NOMES[dados.ultimaExecucao.fonte] || dados.ultimaExecucao.fonte} em{' '}
                {formatarDataHora(dados.ultimaExecucao.ultimaExecucao)} · atualizado em {formatarDataHora(dados.agora)}
              </p>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}
