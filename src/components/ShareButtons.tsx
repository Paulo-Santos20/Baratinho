"use client";

import React, { useState, useEffect } from 'react';
import { Share2, Check, Heart, Loader2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch, notifyFavoritesChanged } from '@/lib/api-client';

export default function ShareButtons({
  dealId,
  titulo,
  precoFormatado,
  urlProduto,
  initialLikes = [],
}: {
  dealId: string;
  titulo: string;
  precoFormatado: string;
  urlProduto: string;
  initialLikes?: string[];
}) {
  const [copiado, setCopiado] = useState(false);
  const { user, signInWithGoogle } = useAuth();
  const [salvo, setSalvo] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (user && initialLikes) {
      setSalvo(initialLikes.includes(user.uid));
    } else {
      setSalvo(false);
    }
  }, [user, initialLikes]);

  const link = urlProduto || (typeof window !== 'undefined' ? window.location.href : '');
  const textoCompartilhamento = `🚨 *Pechincha Encontrada!*\n\n${titulo}\n🔥 Por apenas: *${precoFormatado}*\n\nPegue aqui antes que acabe: ${link}`;

  const handleCompartilhar = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'Oferta no Baratinho',
          text: textoCompartilhamento,
          url: link,
        });
        return;
      } catch {
        /* usuário cancelou — segue para o fallback */
      }
    }
    try {
      await navigator.clipboard.writeText(textoCompartilhamento);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch (error) {
      console.error('Não foi possível copiar o link:', error);
    }
  };

  const handleSalvar = async () => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (salvando) return;

    const estadoAnterior = salvo;
    setSalvo(!estadoAnterior);
    setSalvando(true);

    try {
      const response = estadoAnterior
        ? await authFetch(`/api/favoritos?dealId=${encodeURIComponent(dealId)}`, { method: 'DELETE' })
        : await authFetch('/api/favoritos', {
            method: 'POST',
            body: JSON.stringify({ dealId }),
          });
      if (!response.ok) throw new Error('Falha ao atualizar favorito');
      notifyFavoritesChanged();
    } catch (error) {
      console.error('Erro ao favoritar:', error);
      setSalvo(estadoAnterior);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="flex items-center gap-3 w-full mt-4">
      <button
        type="button"
        onClick={handleSalvar}
        disabled={salvando}
        aria-pressed={salvo}
        className={`flex-1 font-bold py-3.5 rounded-2xl transition-all flex items-center justify-center gap-2 active:scale-95 border disabled:opacity-60 ${
          salvo
            ? 'bg-red-50 text-red-500 border-red-100 shadow-sm'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
        }`}
      >
        {salvando ? <Loader2 size={20} className="animate-spin" /> : <Heart size={20} className={salvo ? 'fill-red-500' : ''} />}
        {salvo ? 'Salvo' : 'Salvar'}
      </button>

      <button
        type="button"
        onClick={handleCompartilhar}
        className="flex-1 bg-slate-100 text-slate-700 font-bold py-3.5 rounded-2xl hover:bg-slate-200 transition-all flex items-center justify-center gap-2 active:scale-95"
      >
        {copiado ? <Check size={20} className="text-emerald-500" /> : <Share2 size={20} />}
        {copiado ? 'Copiado!' : 'Compartilhar'}
      </button>
    </div>
  );
}
