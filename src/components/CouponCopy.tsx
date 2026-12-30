"use client";

import React, { useState } from 'react';
import { Tag, Check, ThumbsUp, ThumbsDown, AlertTriangle, Clock, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch } from '@/lib/api-client';
import { badgeValidade, type CupomStatus } from '@/lib/coupons';

interface CouponCopyProps {
  cupom: string;
  dealId: string;
  status?: CupomStatus;
  validade?: number | null;
  reportes?: { funcionou?: number; naoFuncionou?: number } | null;
}

export default function CouponCopy({ cupom, dealId, status = 'ativo', validade = null, reportes = null }: CouponCopyProps) {
  const { user, signInWithGoogle } = useAuth();
  const [copiado, setCopiado] = useState(false);
  const [statusAtual, setStatusAtual] = useState<CupomStatus>(status);
  const [votos, setVotos] = useState({
    funcionou: Math.max(0, Number(reportes?.funcionou) || 0),
    naoFuncionou: Math.max(0, Number(reportes?.naoFuncionou) || 0),
  });
  const [meuVoto, setMeuVoto] = useState<boolean | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  const badge = badgeValidade({ cupomValidade: validade });

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(cupom);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (err) {
      console.error('Erro ao copiar:', err);
    }
  };

  const votar = async (funcionou: boolean) => {
    if (enviando) return;
    setErro('');
    if (!user) {
      const ok = await signInWithGoogle();
      if (!ok) return;
    }
    setEnviando(true);
    try {
      const res = await authFetch('/api/cupons/reportar', {
        method: 'POST',
        body: JSON.stringify({ dealId, funcionou }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível registrar seu voto.');
      const novos = data?.reportes || {};
      setVotos({
        funcionou: Math.max(0, Number(novos.funcionou) || 0),
        naoFuncionou: Math.max(0, Number(novos.naoFuncionou) || 0),
      });
      if (data?.cupomStatus) setStatusAtual(data.cupomStatus as CupomStatus);
      setMeuVoto(funcionou);
    } catch (err: any) {
      setErro(err?.message || 'Não foi possível registrar seu voto.');
    } finally {
      setEnviando(false);
    }
  };

  if (statusAtual === 'expirado') {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex items-start gap-2.5 mb-6 text-amber-800">
        <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
        <div className="text-xs font-bold leading-relaxed">
          Cupom <span className="line-through">{cupom}</span> expirado
          {validade ? ` em ${new Date(validade).toLocaleDateString('pt-BR')}` : ''}. Confira se há outros cupons ativos na loja.
        </div>
      </div>
    );
  }

  const invalido = statusAtual === 'invalido';

  return (
    <div className="mb-6">
      {invalido ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2.5 mb-2 text-red-700">
          <AlertTriangle size={18} className="flex-shrink-0 mt-0.5" />
          <div className="text-xs font-bold leading-relaxed">
            Este cupom foi marcado como inválido pela comunidade
            {votos.naoFuncionou > 0 ? ` (${votos.naoFuncionou} não funcionou)` : ''}. Se funcionou para você, vote abaixo
            para ajudar outros usuários.
          </div>
        </div>
      ) : (
        <div className="bg-slate-50 border border-dashed border-slate-300 rounded-xl p-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-slate-600 min-w-0">
            <Tag size={16} className="flex-shrink-0" />
            <span className="text-sm font-bold truncate max-w-[120px]">{cupom}</span>
            {badge && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-amber-600 bg-amber-50 border border-amber-100 px-2 py-0.5 rounded-full whitespace-nowrap">
                <Clock size={10} strokeWidth={3} /> {badge}
              </span>
            )}
          </div>
          <button
            onClick={handleCopy}
            className={`flex items-center gap-1 text-xs font-black uppercase tracking-wider transition-colors ${
              copiado ? 'text-green-600' : 'text-orange-500 hover:text-orange-600'
            }`}
          >
            {copiado ? (
              <>
                <Check size={14} strokeWidth={3} /> Copiado!
              </>
            ) : (
              'Copiar'
            )}
          </button>
        </div>
      )}

      {invalido && badge && (
        <div className="flex items-center gap-1 text-[11px] font-bold text-amber-600 mb-2">
          <Clock size={12} /> {badge}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mt-2.5">
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Funcionou?</span>
        <button
          type="button"
          onClick={() => votar(true)}
          disabled={enviando}
          aria-pressed={meuVoto === true}
          className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-60 ${
            meuVoto === true
              ? 'bg-emerald-500 text-white border-emerald-500'
              : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
          }`}
        >
          {enviando && meuVoto !== true ? <Loader2 size={12} className="animate-spin" /> : <ThumbsUp size={12} />}
          Funcionou ({votos.funcionou})
        </button>
        <button
          type="button"
          onClick={() => votar(false)}
          disabled={enviando}
          aria-pressed={meuVoto === false}
          className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-60 ${
            meuVoto === false
              ? 'bg-red-500 text-white border-red-500'
              : 'bg-white text-red-600 border-red-200 hover:bg-red-50'
          }`}
        >
          {enviando && meuVoto !== false ? <Loader2 size={12} className="animate-spin" /> : <ThumbsDown size={12} />}
          Não funcionou ({votos.naoFuncionou})
        </button>
        {invalido && (
          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400">
            <RefreshCw size={11} /> Você pode ajudar a reativar votando
          </span>
        )}
      </div>
      {erro && <p className="text-[11px] font-bold text-red-600 mt-1.5">{erro}</p>}
    </div>
  );
}
