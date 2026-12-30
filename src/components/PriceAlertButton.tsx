"use client";

import React, { useCallback, useEffect, useState } from 'react';
import { Bell, BellRing, Loader2, Trash2, X, Check } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch } from '@/lib/api-client';

interface AlertaExistente {
  id: string;
  precoAlvo: number;
  ativo: boolean;
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
}

function paraNumero(valor: string): number {
  return parseFloat(String(valor || '').replace(',', '.'));
}

export default function PriceAlertButton({
  dealId,
  precoAtual,
  className = '',
}: {
  dealId: string;
  precoAtual: number;
  className?: string;
}) {
  const { user, signInWithGoogle } = useAuth();
  const [aberto, setAberto] = useState(false);
  const [existente, setExistente] = useState<AlertaExistente | null>(null);
  const [precoAlvo, setPrecoAlvo] = useState(() => Math.max(0.01, (Number(precoAtual) || 0) * 0.9).toFixed(2));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const [sucesso, setSucesso] = useState('');

  const carregarExistente = useCallback(async () => {
    if (!user) {
      setExistente(null);
      return;
    }
    try {
      const res = await authFetch('/api/alertas');
      if (!res.ok) return;
      const data = await res.json();
      const lista: any[] = Array.isArray(data?.alertas) ? data.alertas : [];
      const meu = lista.find((a) => a?.tipo === 'produto' && a?.ofertaId === dealId);
      if (meu) {
        setExistente({ id: meu.id, precoAlvo: Number(meu.precoAlvo) || 0, ativo: meu.ativo !== false });
        setPrecoAlvo(String(Number(meu.precoAlvo) || '').replace('.', ','));
      } else {
        setExistente(null);
      }
    } catch (error) {
      console.error('Erro ao carregar alerta do produto:', error);
    }
  }, [dealId, user]);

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
    const valor = paraNumero(precoAlvo);
    if (!Number.isFinite(valor) || valor <= 0) {
      setErro('Informe um preço-alvo válido.');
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
        body: JSON.stringify({ tipo: 'produto', ofertaId: dealId, precoAlvo: valor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível salvar o alerta.');
      setSucesso(data?.atualizado ? 'Alerta atualizado!' : 'Alerta criado! Vamos te avisar por aqui.');
      await carregarExistente();
    } catch (error: any) {
      setErro(error?.message || 'Não foi possível salvar o alerta.');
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
      if (!res.ok) throw new Error(data?.error || 'Não foi possível remover o alerta.');
      setExistente(null);
      setSucesso('Alerta removido.');
    } catch (error: any) {
      setErro(error?.message || 'Não foi possível remover o alerta.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleAbrir}
        className={
          className ||
          'w-full flex items-center justify-center gap-2 border-2 border-slate-200 bg-white text-slate-700 font-black py-3.5 px-4 rounded-[1.25rem] hover:border-orange-300 hover:text-orange-600 transition-colors text-sm active:scale-[0.99]'
        }
      >
        {existente ? (
          <>
            <BellRing size={18} className="text-orange-500" />
            <span>
              {existente.ativo ? 'Alerta ativo' : 'Alerta pausado'} · {formatarMoeda(existente.precoAlvo)}
            </span>
          </>
        ) : (
          <>
            <Bell size={18} /> Avise-me quando baixar
          </>
        )}
      </button>

      {aberto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Alerta de preço"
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
                <BellRing size={28} />
              </div>
              <h2 className="text-xl font-black text-slate-900">Avise-me quando baixar</h2>
              <p className="text-sm text-slate-500 font-medium mt-1">
                Preço atual: <strong className="text-slate-800">{formatarMoeda(precoAtual)}</strong>
              </p>
            </div>

            <label className="block">
              <span className="block text-xs font-black uppercase tracking-wider text-slate-500 mb-1.5">
                Quero ser avisado se chegar a até
              </span>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">R$</span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={precoAlvo}
                  onChange={(e) => setPrecoAlvo(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 bg-white text-slate-800 font-bold outline-none focus:ring-2 focus:ring-orange-400"
                  aria-label="Preço-alvo"
                />
              </div>
              <span className="block text-[11px] text-slate-400 font-medium mt-1.5">
                Sugestão: 10% abaixo do preço atual.
              </span>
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
              {salvando ? <Loader2 size={18} className="animate-spin" /> : <Bell size={18} />}
              {existente ? 'Atualizar alerta' : 'Criar alerta'}
            </button>

            {existente && (
              <button
                type="button"
                onClick={remover}
                disabled={salvando}
                className="w-full bg-red-50 text-red-600 font-bold py-3 rounded-xl hover:bg-red-100 transition-colors disabled:opacity-60 flex items-center justify-center gap-2 text-sm"
              >
                <Trash2 size={16} /> Remover alerta
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
