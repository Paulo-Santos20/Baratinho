"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { BellPlus, BellRing, Loader2, Trash2, X, Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch } from '@/lib/api-client';

interface AlertaBusca {
  id: string;
  precoAlvo: number;
  ativo: boolean;
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
}

function normalizar(valor: string): string {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export default function SearchAlertButton({ termo }: { termo: string }) {
  const { user, signInWithGoogle } = useAuth();
  const [aberto, setAberto] = useState(false);
  const [existente, setExistente] = useState<AlertaBusca | null>(null);
  const [precoAlvo, setPrecoAlvo] = useState('300');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const termoLimpo = termo.trim();

  const carregarExistente = useCallback(async () => {
    if (!user || !termoLimpo) {
      setExistente(null);
      return;
    }
    try {
      const res = await authFetch('/api/alertas');
      if (!res.ok) return;
      const data = await res.json();
      const lista: any[] = Array.isArray(data?.alertas) ? data.alertas : [];
      const meu = lista.find((a) => a?.tipo === 'busca' && normalizar(a?.termo || '') === normalizar(termoLimpo));
      if (meu) {
        setExistente({ id: meu.id, precoAlvo: Number(meu.precoAlvo) || 0, ativo: meu.ativo !== false });
        setPrecoAlvo(String(Number(meu.precoAlvo) || '').replace('.', ','));
      } else {
        setExistente(null);
      }
    } catch (error) {
      console.error('Erro ao carregar alerta de busca:', error);
    }
  }, [termoLimpo, user]);

  useEffect(() => {
    carregarExistente();
  }, [carregarExistente]);

  const handleAbrir = async () => {
    setErro('');
    setSucesso('');
    if (!user) {
      const ok = await signInWithGoogle();
      if (!ok) return;
    }
    setAberto(true);
  };

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    setSucesso('');
    const valor = parseFloat(String(precoAlvo || '').replace(',', '.'));
    if (!Number.isFinite(valor) || valor <= 0) {
      setErro('Informe um preço máximo válido.');
      return;
    }
    if (!user) {
      const ok = await signInWithGoogle();
      if (!ok) return;
    }
    setSalvando(true);
    try {
      const res = await authFetch('/api/alertas', {
        method: 'POST',
        body: JSON.stringify({ tipo: 'busca', termo: termoLimpo, precoAlvo: valor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível criar o alerta.');
      setSucesso(data?.atualizado ? 'Pedido atualizado!' : 'Pedido criado! Vamos te avisar quando aparecer.');
      await carregarExistente();
    } catch (error: any) {
      setErro(error?.message || 'Não foi possível criar o alerta.');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async () => {
    if (!existente) return;
    setErro('');
    setSucesso('');
    setSalvando(true);
    try {
      const res = await authFetch(`/api/alertas?id=${encodeURIComponent(existente.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível remover o pedido.');
      setExistente(null);
      setSucesso('Pedido removido.');
    } catch (error: any) {
      setErro(error?.message || 'Não foi possível remover o pedido.');
    } finally {
      setSalvando(false);
    }
  };

  if (termoLimpo.length < 2) return null;

  return (
    <>
      <button
        type="button"
        onClick={handleAbrir}
        className="inline-flex items-center gap-2 bg-white border border-orange-200 text-orange-600 font-bold text-sm px-4 py-2.5 rounded-2xl hover:bg-orange-50 transition-colors shadow-sm"
      >
        {existente ? <BellRing size={16} /> : <BellPlus size={16} />}
        {existente
          ? `Alerta para "${termoLimpo}" · ${formatarMoeda(existente.precoAlvo)}`
          : `Criar alerta para "${termoLimpo}"`}
      </button>

      {aberto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Alerta de busca"
          onClick={() => setAberto(false)}
        >
          <form
            onSubmit={salvar}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[2rem] w-full max-w-sm p-6 sm:p-8 shadow-2xl relative space-y-4"
          >
            <button
              type="button"
              onClick={() => setAberto(false)}
              aria-label="Fechar"
              className="absolute top-4 right-4 p-2 text-slate-400 hover:text-slate-800 bg-slate-50 rounded-full transition-colors"
            >
              <X size={18} strokeWidth={2.5} />
            </button>

            <div className="text-center">
              <div className="bg-orange-50 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-3 text-orange-500 border border-orange-100">
                <BellPlus size={28} />
              </div>
              <h2 className="text-xl font-black text-slate-900">Pedido de oferta</h2>
              <p className="text-sm text-slate-500 font-medium mt-1">
                Avise quando aparecer <strong className="text-slate-800">&ldquo;{termoLimpo}&rdquo;</strong>
              </p>
            </div>

            <label className="block">
              <span className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-1.5">
                Até quanto você quer pagar?
              </span>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">R$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={precoAlvo}
                  onChange={(e) => setPrecoAlvo(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-slate-800 font-bold outline-none focus:ring-2 focus:ring-orange-400"
                  aria-label="Preço máximo"
                />
              </div>
            </label>

            {erro && <p className="text-sm font-bold text-red-600">{erro}</p>}
            {sucesso && (
              <p className="text-sm font-bold text-emerald-600 flex items-center gap-1.5">
                <Check size={16} /> {sucesso}
              </p>
            )}

            <button
              type="submit"
              disabled={salvando}
              className="w-full bg-orange-500 text-white font-black py-3.5 rounded-xl hover:bg-orange-600 transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {salvando ? <Loader2 size={18} className="animate-spin" /> : <BellPlus size={18} />}
              {existente ? 'Atualizar pedido' : 'Criar pedido'}
            </button>

            {existente && (
              <button
                type="button"
                onClick={remover}
                disabled={salvando}
                className="w-full bg-red-50 text-red-600 font-bold py-3 rounded-xl hover:bg-red-100 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 text-sm"
              >
                <Trash2 size={16} /> Remover pedido
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
