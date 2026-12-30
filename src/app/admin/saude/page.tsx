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
  LayoutDashboard,
  Loader2,
  Play,
  PlusCircle,
  RefreshCw,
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
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [atualizando, setAtualizando] = useState(false);
  const [sincronizando, setSincronizando] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<Record<string, { ok: boolean; texto: string }>>({});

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
      const res = await authFetch('/api/admin/sync-status');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erro ao carregar status do sync.');
      setDados(data);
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
