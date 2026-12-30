"use client";

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  KeyRound,
  LayoutDashboard,
  Loader2,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch } from '@/lib/api-client';
import { getAdminEmail } from '@/lib/admin-email';

const ADMIN_EMAIL = getAdminEmail();

interface TokenAdmin {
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

export default function TokensApiAdminPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const isAdmin = user?.email?.toLowerCase() === ADMIN_EMAIL;

  const [tokens, setTokens] = useState<TokenAdmin[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [atualizando, setAtualizando] = useState(false);
  const [erro, setErro] = useState('');
  const [nome, setNome] = useState('');
  const [criando, setCriando] = useState(false);
  const [tokenCriado, setTokenCriado] = useState<string | null>(null);
  const [copiou, setCopiou] = useState(false);
  const [revogandoId, setRevogandoId] = useState<string | null>(null);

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
      const res = await authFetch('/api/admin/tokens');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erro ao carregar tokens.');
      setTokens(Array.isArray(data.tokens) ? data.tokens : []);
    } catch (error: any) {
      console.error('Erro ao carregar tokens da API:', error);
      setErro(error?.message || 'Erro ao carregar tokens.');
    } finally {
      setCarregando(false);
      setAtualizando(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) carregar();
  }, [isAdmin, carregar]);

  const criar = async (e: React.FormEvent) => {
    e.preventDefault();
    const nomeLimpo = nome.trim();
    if (!nomeLimpo) {
      setErro('Informe um nome para identificar o token.');
      return;
    }
    setCriando(true);
    setErro('');
    setTokenCriado(null);
    setCopiou(false);
    try {
      const res = await authFetch('/api/admin/tokens', {
        method: 'POST',
        body: JSON.stringify({ nome: nomeLimpo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erro ao criar token.');
      setTokenCriado(data.token);
      setNome('');
      await carregar(true);
    } catch (error: any) {
      setErro(error?.message || 'Erro ao criar token.');
    } finally {
      setCriando(false);
    }
  };

  const copiarToken = async () => {
    if (!tokenCriado) return;
    try {
      await navigator.clipboard.writeText(tokenCriado);
      setCopiou(true);
      window.setTimeout(() => setCopiou(false), 2500);
    } catch {
      setErro('Não foi possível copiar automaticamente. Selecione o token e copie manualmente.');
    }
  };

  const revogar = async (token: TokenAdmin) => {
    if (!window.confirm(`Revogar o token "${token.nome}" (${token.prefixo})? Ele deixará de funcionar imediatamente.`)) {
      return;
    }
    setRevogandoId(token.id);
    setErro('');
    try {
      const res = await authFetch(`/api/admin/tokens?id=${encodeURIComponent(token.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Erro ao revogar token.');
      await carregar(true);
    } catch (error: any) {
      setErro(error?.message || 'Erro ao revogar token.');
    } finally {
      setRevogandoId(null);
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
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4 flex-wrap">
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
              href="/admin/saude"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <Activity size={18} /> Saúde do Sync
            </Link>
            <div className="hidden sm:flex items-center gap-2 text-emerald-400 font-bold text-sm bg-emerald-400/10 px-3 py-1.5 rounded-full">
              <ShieldCheck size={18} /> Admin
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h1 className="text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2">
              <KeyRound className="text-orange-500" size={30} /> Tokens da API
            </h1>
            <p className="text-slate-500 mt-1">
              Tokens com escopo <strong>read</strong> para a API v1 e o servidor MCP. O valor completo aparece só na criação.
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

        {tokenCriado && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 space-y-3">
            <p className="font-black text-emerald-800 text-sm">
              Token criado! Copie agora — ele não será exibido novamente.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <code className="flex-1 bg-white border border-emerald-200 rounded-xl px-4 py-3 text-xs sm:text-sm font-mono text-slate-800 break-all select-all">
                {tokenCriado}
              </code>
              <button
                type="button"
                onClick={copiarToken}
                className="inline-flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm px-4 py-3 rounded-xl transition-colors"
              >
                {copiou ? <Check size={16} /> : <Copy size={16} />} {copiou ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <button
              type="button"
              onClick={() => setTokenCriado(null)}
              className="text-xs font-bold text-emerald-700 hover:text-emerald-900 underline"
            >
              Já copiei, ocultar token
            </button>
          </div>
        )}

        <form onSubmit={criar} className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6">
          <h2 className="text-lg font-black text-slate-900 tracking-tight mb-1">Criar novo token</h2>
          <p className="text-sm text-slate-500 mb-4">
            Escopo somente leitura (<code>read</code>). Use um nome para lembrar onde o token está configurado.
          </p>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              maxLength={80}
              placeholder="Ex.: MCP Claude Desktop, integração site..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium outline-none focus:ring-2 focus:ring-orange-400"
            />
            <button
              type="submit"
              disabled={criando}
              className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm px-5 py-3 rounded-xl transition-colors disabled:opacity-60 shadow-sm"
            >
              {criando ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />}
              {criando ? 'Criando...' : 'Criar token'}
            </button>
          </div>
        </form>

        <section className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">Tokens cadastrados</h2>
              <p className="text-sm text-slate-500">Apenas hash SHA-256 e prefixo ficam salvos no Firestore.</p>
            </div>
            <span className="text-xs font-black uppercase tracking-wider text-slate-400">
              {tokens.length} token{tokens.length !== 1 ? 's' : ''}
            </span>
          </div>

          {carregando ? (
            <div className="p-8 flex justify-center">
              <Loader2 className="animate-spin text-orange-500" size={28} />
            </div>
          ) : tokens.length === 0 ? (
            <div className="p-8 text-center text-slate-500 text-sm">
              Nenhum token criado ainda.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {tokens.map((token) => (
                <li key={token.id} className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-slate-800 truncate">{token.nome}</span>
                      <span className="text-xs font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded-lg">
                        {token.prefixo}
                      </span>
                      <span className="text-[10px] font-black uppercase tracking-wider bg-violet-50 text-violet-700 border border-violet-100 px-2 py-0.5 rounded-full">
                        {token.escopo}
                      </span>
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                          token.ativo
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        {token.ativo ? 'Ativo' : 'Revogado'}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>
                        <strong className="text-slate-600">Criado:</strong> {formatarDataHora(token.criadoEm)}
                        {token.criadoPor ? ` · ${token.criadoPor}` : ''}
                      </span>
                      <span>
                        <strong className="text-slate-600">Último uso:</strong> {formatarDataHora(token.ultimoUsoEm)}
                      </span>
                      <span>
                        <strong className="text-slate-600">Revogado:</strong> {formatarDataHora(token.revogadoEm)}
                      </span>
                    </div>
                  </div>
                  {token.ativo && (
                    <button
                      type="button"
                      onClick={() => revogar(token)}
                      disabled={revogandoId === token.id}
                      className="inline-flex items-center justify-center gap-2 text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-100 font-bold text-xs px-3 py-2 rounded-xl transition-colors disabled:opacity-50 shrink-0"
                    >
                      {revogandoId === token.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                      Revogar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 sm:p-6 text-sm text-slate-600 space-y-2">
          <h2 className="font-black text-slate-900">Como usar</h2>
          <p>
            Envie o token no cabeçalho <code className="bg-slate-100 px-1.5 py-0.5 rounded">Authorization: Bearer brt_live_...</code>{' '}
            para <code className="bg-slate-100 px-1.5 py-0.5 rounded">/api/v1/ofertas</code>,{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">/api/v1/ofertas/[slug]</code>,{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">/api/v1/cupons</code>,{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">/api/v1/status</code> e{' '}
            <code className="bg-slate-100 px-1.5 py-0.5 rounded">/api/mcp</code>.
          </p>
          <p className="text-xs text-slate-400">
            Limite de 60 requisições por minuto por token (em memória, por instância serverless). Tokens revogados retornam 401.
          </p>
        </div>
      </div>
    </div>
  );
}
