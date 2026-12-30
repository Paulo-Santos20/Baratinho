"use client";

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Loader2, Trash2, ArrowLeft, ShieldCheck, ExternalLink, Pencil, Search, X, Save, PlusCircle, Activity, Sparkles, KeyRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { authFetch } from '@/lib/api-client';
import { getAdminEmail } from '@/lib/admin-email';
import { COMMON_CATEGORIES, normalizeCategory } from '@/lib/categories';

const ADMIN_EMAIL = getAdminEmail();

interface OfertaAdmin {
  id: string;
  titulo: string;
  tituloOriginal?: string | null;
  tituloIA?: string | null;
  descricao?: string;
  preco: number;
  precoAntigo?: number | null;
  loja?: string;
  imagemUrl?: string;
  urlAfiliado?: string;
  cupom?: string | null;
  cupomValidade?: string | null;
  cupomStatus?: string | null;
  cupomReportes?: { funcionou?: number; naoFuncionou?: number } | null;
  expiraEm?: string | null;
  categoria?: string;
  ativa?: boolean;
  hot?: boolean;
  dataCriacao?: string;
}

function paraDatetimeLocal(valor?: string | null): string {
  if (!valor) return '';
  const d = new Date(valor);
  if (isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function deDatetimeLocal(valor: string): string | null {
  if (!valor) return null;
  const d = new Date(valor);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export default function GerenciarOfertasAdmin() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const [ofertas, setOfertas] = useState<OfertaAdmin[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [erro, setErro] = useState('');
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<OfertaAdmin | null>(null);
  const [salvandoEdicao, setSalvandoEdicao] = useState(false);
  const [erroEdicao, setErroEdicao] = useState('');
  const [gerandoIAId, setGerandoIAId] = useState<string | null>(null);

  const isAdmin = user?.email?.toLowerCase() === ADMIN_EMAIL;

  useEffect(() => {
    if (!loading && !isAdmin) {
      router.replace('/');
    }
  }, [user, loading, isAdmin, router]);

  const carregarOfertas = useCallback(async () => {
    setIsLoadingData(true);
    setErro('');
    try {
      const res = await authFetch('/api/ofertas');
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Erro ao carregar ofertas.');
      }
      const data = await res.json();
      setOfertas(Array.isArray(data) ? data : []);
    } catch (error: any) {
      console.error('Erro ao carregar:', error);
      setErro(error?.message || 'Erro ao carregar ofertas.');
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) carregarOfertas();
  }, [isAdmin, carregarOfertas]);

  const handleApagar = async (id: string, titulo: string) => {
    if (!window.confirm(`Tem certeza que deseja apagar a oferta:\n"${titulo}"?`)) return;
    try {
      const res = await authFetch(`/api/ofertas?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        setOfertas((prev) => prev.filter((oferta) => oferta.id !== id));
      } else {
        const data = await res.json().catch(() => ({}));
        setErro(data.error || 'Erro ao apagar a oferta.');
      }
    } catch (error) {
      console.error('Erro ao apagar:', error);
      setErro('Erro ao apagar a oferta.');
    }
  };

  const regenerarTituloIA = async (id: string) => {
    setGerandoIAId(id);
    setErro('');
    try {
      const res = await authFetch('/api/ofertas?acao=gerarTitulo', {
        method: 'PATCH',
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar título com IA.');
      await carregarOfertas();
    } catch (error: any) {
      setErro(error?.message || 'Erro ao gerar título com IA.');
    } finally {
      setGerandoIAId(null);
    }
  };

  const salvarEdicao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editando) return;
    setSalvandoEdicao(true);
    setErroEdicao('');
    try {
      const res = await authFetch('/api/ofertas', {
        method: 'PATCH',
        body: JSON.stringify(editando),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Erro ao salvar edição.');
      await carregarOfertas();
      setEditando(null);
    } catch (error: any) {
      setErroEdicao(error?.message || 'Erro ao salvar edição.');
    } finally {
      setSalvandoEdicao(false);
    }
  };

  const filtradas = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return ofertas;
    return ofertas.filter((o) =>
      `${o.titulo || ''} ${o.loja || ''} ${o.categoria || ''}`.toLowerCase().includes(termo)
    );
  }, [ofertas, busca]);

  if (loading || !isAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Loader2 className="animate-spin text-orange-500" size={40} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <div className="bg-slate-900 w-full py-4 px-6 mb-8 shadow-md">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <Link href="/admin/nova" className="text-slate-300 hover:text-white flex items-center gap-2 font-medium transition-colors">
            <ArrowLeft size={20} /> Voltar para Criação
          </Link>
          <div className="flex items-center gap-3">
            <Link
              href="/admin/saude"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <Activity size={18} /> Saúde do Sync
            </Link>
            <Link
              href="/admin/nova"
              className="text-slate-200 hover:text-white flex items-center gap-2 font-bold text-sm bg-white/10 px-3 py-2 rounded-xl transition-colors"
            >
              <PlusCircle size={18} /> Nova Oferta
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
            <h1 className="text-3xl font-black text-slate-900 tracking-tight">Gerenciar Ofertas</h1>
            <p className="text-slate-500 mt-1">Veja, edite e apague produtos do banco de dados.</p>
          </div>
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar título, loja..."
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-medium outline-none focus:ring-2 focus:ring-orange-500"
              />
            </div>
            <span className="bg-orange-100 text-orange-700 font-bold px-4 py-2 rounded-xl border border-orange-200 whitespace-nowrap text-sm">
              {filtradas.length}/{ofertas.length}
            </span>
          </div>
        </div>

        {erro && (
          <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-100 text-red-600 font-medium flex items-center justify-between gap-3">
            {erro}
            <button onClick={() => setErro('')} aria-label="Fechar aviso">
              <X size={18} />
            </button>
          </div>
        )}

        <div className="bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden">
          {isLoadingData ? (
            <div className="p-12 flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="animate-spin mb-4" size={32} />
              <p className="font-medium">Carregando banco de dados...</p>
            </div>
          ) : filtradas.length === 0 ? (
            <div className="p-12 text-center text-slate-500 font-medium">
              {ofertas.length === 0 ? 'Nenhuma oferta encontrada no sistema.' : 'Nenhuma oferta corresponde à busca.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold text-sm uppercase tracking-wider">
                    <th className="p-4">Produto</th>
                    <th className="p-4">Loja</th>
                    <th className="p-4">Categoria</th>
                    <th className="p-4">Preço</th>
                    <th className="p-4">Status</th>
                    <th className="p-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtradas.map((oferta) => (
                    <tr key={oferta.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="p-4 flex items-center gap-4 min-w-[300px]">
                        <img
                          src={oferta.imagemUrl || 'https://placehold.co/100x100?text=Sem+Imagem'}
                          alt={oferta.titulo}
                          loading="lazy"
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 bg-white flex-shrink-0"
                        />
                        <div>
                          <p className="font-bold text-slate-800 line-clamp-2 text-sm">{oferta.titulo}</p>
                          {oferta.tituloIA && (
                            <p className="text-[11px] text-violet-600 mt-0.5 line-clamp-1" title={oferta.tituloIA}>
                              IA: {oferta.tituloIA}
                            </p>
                          )}
                          {oferta.tituloOriginal && oferta.tituloOriginal !== oferta.titulo && (
                            <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1" title={oferta.tituloOriginal}>
                              Original: {oferta.tituloOriginal}
                            </p>
                          )}
                          {oferta.urlAfiliado && (
                            <a
                              href={oferta.urlAfiliado}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              className="text-xs text-orange-500 hover:text-orange-600 font-medium flex items-center gap-1 mt-1"
                            >
                              Ver Link Original <ExternalLink size={12} />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-sm font-bold text-slate-600 whitespace-nowrap">{oferta.loja || '-'}</td>
                      <td className="p-4 text-sm font-medium text-slate-500 whitespace-nowrap">{oferta.categoria || '-'}</td>
                      <td className="p-4 text-sm font-black text-slate-900 whitespace-nowrap">
                        R$ {Number(oferta.preco || 0).toFixed(2).replace('.', ',')}
                      </td>
                      <td className="p-4 whitespace-nowrap">
                        <span
                          className={`text-[10px] font-black px-2.5 py-1 rounded-full uppercase ${
                            oferta.ativa === false ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-600'
                          }`}
                        >
                          {oferta.ativa === false ? 'Inativa' : 'Ativa'}
                        </span>
                        {(oferta.cupom || oferta.cupomStatus) && (
                          <div className="mt-1.5 text-[10px] font-bold text-slate-400">
                            {oferta.cupom ? `Cupom: ${oferta.cupom}` : 'Cupom'}
                            {` · 👍 ${oferta.cupomReportes?.funcionou || 0} 👎 ${oferta.cupomReportes?.naoFuncionou || 0}`}
                            {oferta.cupomStatus ? ` · ${oferta.cupomStatus}` : ''}
                          </div>
                        )}
                        {oferta.expiraEm && (
                          <div className="mt-1 text-[10px] font-bold text-amber-600">
                            Expira: {new Date(oferta.expiraEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => regenerarTituloIA(oferta.id)}
                          disabled={gerandoIAId === oferta.id}
                          className="p-2.5 text-slate-400 hover:text-violet-600 hover:bg-violet-50 rounded-xl transition-all disabled:opacity-50"
                          title="Regenerar título com IA"
                          aria-label={`Regenerar título com IA para ${oferta.titulo}`}
                        >
                          {gerandoIAId === oferta.id ? <Loader2 size={20} className="animate-spin" /> : <Sparkles size={20} />}
                        </button>
                        <button
                          onClick={() => {
                            setErroEdicao('');
                            setEditando({ ...oferta });
                          }}
                          className="p-2.5 text-slate-400 hover:text-orange-600 hover:bg-orange-50 rounded-xl transition-all"
                          title="Editar Oferta"
                          aria-label={`Editar ${oferta.titulo}`}
                        >
                          <Pencil size={20} />
                        </button>
                        <button
                          onClick={() => handleApagar(oferta.id, oferta.titulo)}
                          className="p-2.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all"
                          title="Apagar Oferta"
                          aria-label={`Apagar ${oferta.titulo}`}
                        >
                          <Trash2 size={20} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {editando && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Editar oferta"
          onClick={() => setEditando(null)}
        >
          <form
            onSubmit={salvarEdicao}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-3xl w-full max-w-2xl p-6 md:p-8 shadow-2xl space-y-4 my-8 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-2xl font-black text-slate-900">Editar Oferta</h2>
              <button
                type="button"
                onClick={() => setEditando(null)}
                aria-label="Fechar"
                className="p-2 text-slate-400 hover:text-slate-800 bg-slate-50 rounded-full"
              >
                <X size={20} />
              </button>
            </div>

            {erroEdicao && (
              <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium">
                {erroEdicao}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Field label="Título" className="md:col-span-2">
                <input
                  required
                  value={editando.titulo}
                  onChange={(e) => setEditando({ ...editando, titulo: e.target.value })}
                  className="input-base"
                />
              </Field>
              <Field label="Preço Atual">
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={editando.preco}
                  onChange={(e) => setEditando({ ...editando, preco: Number(e.target.value) })}
                  className="input-base"
                />
              </Field>
              <Field label="Preço Antigo">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={editando.precoAntigo ?? ''}
                  onChange={(e) => setEditando({ ...editando, precoAntigo: e.target.value === '' ? null : Number(e.target.value) })}
                  className="input-base"
                />
              </Field>
              <Field label="Loja">
                <input
                  value={editando.loja || ''}
                  onChange={(e) => setEditando({ ...editando, loja: e.target.value })}
                  className="input-base"
                />
              </Field>
              <Field label="Cupom">
                <input
                  value={editando.cupom || ''}
                  onChange={(e) => setEditando({ ...editando, cupom: e.target.value })}
                  className="input-base uppercase"
                />
              </Field>
              <Field label="Validade do cupom">
                <input
                  type="datetime-local"
                  value={paraDatetimeLocal(editando.cupomValidade)}
                  onChange={(e) => setEditando({ ...editando, cupomValidade: deDatetimeLocal(e.target.value) })}
                  className="input-base"
                />
              </Field>
              <Field label="Status do cupom">
                <select
                  value={editando.cupomStatus || 'ativo'}
                  onChange={(e) => setEditando({ ...editando, cupomStatus: e.target.value })}
                  className="input-base"
                >
                  <option value="ativo">Ativo</option>
                  <option value="expirado">Expirado</option>
                  <option value="invalido">Inválido (reportado)</option>
                </select>
              </Field>
              <Field label="Expira em (opcional)">
                <input
                  type="datetime-local"
                  value={paraDatetimeLocal(editando.expiraEm)}
                  onChange={(e) => setEditando({ ...editando, expiraEm: deDatetimeLocal(e.target.value) })}
                  className="input-base"
                />
              </Field>
              <Field label="Categoria">
                <input
                  list="categorias-edit"
                  value={editando.categoria || ''}
                  onChange={(e) => setEditando({ ...editando, categoria: e.target.value })}
                  className="input-base"
                />
                <datalist id="categorias-edit">
                  {COMMON_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </Field>
              <Field label="Status">
                <select
                  value={editando.ativa === false ? 'false' : 'true'}
                  onChange={(e) => setEditando({ ...editando, ativa: e.target.value === 'true' })}
                  className="input-base"
                >
                  <option value="true">Ativa</option>
                  <option value="false">Inativa</option>
                </select>
              </Field>
              <Field label="URL da Imagem" className="md:col-span-2">
                <input
                  type="url"
                  value={editando.imagemUrl || ''}
                  onChange={(e) => setEditando({ ...editando, imagemUrl: e.target.value })}
                  className="input-base"
                />
              </Field>
              <Field label="Link de Afiliado" className="md:col-span-2">
                <input
                  required
                  type="url"
                  value={editando.urlAfiliado || ''}
                  onChange={(e) => setEditando({ ...editando, urlAfiliado: e.target.value })}
                  className="input-base"
                />
              </Field>
              <Field label="Descrição (HTML simples)" className="md:col-span-2">
                <textarea
                  rows={3}
                  value={editando.descricao || ''}
                  onChange={(e) => setEditando({ ...editando, descricao: e.target.value })}
                  className="input-base resize-none"
                />
              </Field>
            </div>

            <p className="text-xs text-slate-400">Categoria normalizada: {normalizeCategory(editando.categoria).nome}</p>

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditando(null)}
                className="px-5 py-3 rounded-xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={salvandoEdicao}
                className="px-6 py-3 rounded-xl font-black text-white bg-slate-900 hover:bg-slate-800 flex items-center gap-2 disabled:opacity-50"
              >
                {salvandoEdicao ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                Salvar alterações
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Field({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs font-black text-slate-500 uppercase tracking-wider mb-1.5">{label}</span>
      {children}
    </label>
  );
}
