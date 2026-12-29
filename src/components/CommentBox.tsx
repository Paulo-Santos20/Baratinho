"use client";

import React, { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { UserCircle, CheckCircle2, MessageSquareOff, Trash2, Loader2 } from 'lucide-react';
import { getFirebaseDb } from '@/lib/firebase';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';
import { authFetch } from '@/lib/api-client';
import { isAdminEmail } from '@/lib/admin-email';

interface Comentario {
  id: string;
  texto: string;
  usuarioId: string;
  usuarioNome: string;
  usuarioFoto: string;
  dataCriacao: number;
}

export default function CommentBox({ dealId }: { dealId: string }) {
  const { user, signInWithGoogle } = useAuth();

  const [comentario, setComentario] = useState('');
  const [comentariosLista, setComentariosLista] = useState<Comentario[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mensagemSucesso, setMensagemSucesso] = useState(false);
  const [erro, setErro] = useState('');
  const [carregando, setCarregando] = useState(true);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!dealId) return;
    setCarregando(true);

    let unsubscribe = () => {};
    try {
      const q = query(collection(getFirebaseDb(), 'ofertas', dealId, 'comentarios'), orderBy('dataCriacao', 'desc'));

      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
        const lista = snapshot.docs.map((doc) => {
          const data = doc.data();
          let criadoEm = Date.now();
          if (data.dataCriacao?.toMillis) criadoEm = data.dataCriacao.toMillis();
          else if (data.dataCriacao?._seconds) criadoEm = data.dataCriacao._seconds * 1000;
          else if (data.dataCriacao) criadoEm = new Date(data.dataCriacao).getTime() || Date.now();
          return {
            id: doc.id,
            texto: data.texto || '',
            usuarioId: data.usuarioId || '',
            usuarioNome: data.usuarioNome || 'Usuário',
            usuarioFoto: data.usuarioFoto || '',
            dataCriacao: criadoEm,
          } as Comentario;
        });
        setComentariosLista(lista);
        setCarregando(false);
      },
      (error) => {
          console.error('Erro ao carregar comentários:', error);
          setCarregando(false);
        }
      );
    } catch (error) {
      console.error('Erro ao carregar comentários:', error);
      setCarregando(false);
    }

    return () => unsubscribe();
  }, [dealId]);

  useEffect(() => {
    return () => {
      if (successTimer.current) clearTimeout(successTimer.current);
    };
  }, []);

  const handlePublicar = async () => {
    if (!user) {
      await signInWithGoogle();
      return;
    }
    const texto = comentario.trim();
    if (texto.length < 2) {
      setErro('Escreva um comentário com pelo menos 2 caracteres.');
      return;
    }

    setIsSubmitting(true);
    setErro('');

    try {
      const response = await authFetch('/api/comentarios', {
        method: 'POST',
        body: JSON.stringify({ dealId, texto }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'Erro ao publicar comentário.');
      }

      setComentario('');
      setMensagemSucesso(true);
      if (successTimer.current) clearTimeout(successTimer.current);
      successTimer.current = setTimeout(() => setMensagemSucesso(false), 4000);
    } catch (error: any) {
      console.error('Erro ao salvar comentário:', error);
      setErro(error?.message || 'Ocorreu um erro ao publicar. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemover = async (commentId: string) => {
    if (!user) return;
    if (!window.confirm('Remover este comentário?')) return;
    try {
      const response = await authFetch(`/api/comentarios?dealId=${encodeURIComponent(dealId)}&commentId=${encodeURIComponent(commentId)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Falha ao remover');
    } catch (error) {
      console.error('Erro ao remover comentário:', error);
      setErro('Não foi possível remover o comentário.');
    }
  };

  const formatarData = (timestamp: number) => {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(timestamp));
  };

  const isAdmin = isAdminEmail(user?.email);

  return (
    <div className="flex flex-col gap-8">
      <div>
        {mensagemSucesso && (
          <div className="mb-4 flex items-center gap-2 text-green-700 bg-green-50 p-4 rounded-2xl border border-green-100 animate-in slide-in-from-bottom-2 fade-in duration-300">
            <CheckCircle2 size={24} className="flex-shrink-0" />
            <span className="font-bold">Seu comentário foi publicado com sucesso!</span>
          </div>
        )}
        {erro && (
          <div role="alert" className="mb-4 text-sm font-medium text-red-600 bg-red-50 p-3 rounded-xl border border-red-100">
            {erro}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-4">
          {user?.photoURL ? (
            <img
              src={user.photoURL}
              alt={user.displayName || 'Perfil'}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full border-2 border-orange-100 shadow-sm object-cover flex-shrink-0"
            />
          ) : (
            <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center flex-shrink-0 text-slate-400">
              <UserCircle size={28} strokeWidth={2} />
            </div>
          )}

          <div className="flex-1">
            <textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              disabled={isSubmitting}
              maxLength={1000}
              aria-label="Escreva seu comentário"
              placeholder={user ? `E aí, ${user.displayName?.split(' ')[0] || 'amigo'}, o que achou dessa pechincha?` : 'Faça login para deixar sua opinião sobre essa oferta.'}
              className="w-full bg-slate-50 border border-slate-100 rounded-2xl p-4 outline-none focus:bg-white focus:border-orange-500 transition-all resize-none min-h-[100px] text-slate-700 font-medium disabled:opacity-60"
            />
            <div className="flex items-center justify-between mt-3 gap-3">
              <span className="text-xs text-slate-400 font-medium">{comentario.length}/1000</span>
              {user ? (
                <button
                  onClick={handlePublicar}
                  disabled={isSubmitting || comentario.trim().length < 2}
                  className="bg-slate-900 text-white font-bold px-6 py-3 rounded-xl hover:bg-slate-800 transition-colors shadow-lg shadow-slate-200 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : null}
                  {isSubmitting ? 'Publicando...' : 'Publicar Comentário'}
                </button>
              ) : (
                <button
                  onClick={() => signInWithGoogle()}
                  className="bg-orange-500 text-white font-bold px-6 py-3 rounded-xl hover:bg-orange-600 transition-colors shadow-lg shadow-orange-200"
                >
                  Entrar com Google para Comentar
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-6 pt-4 border-t border-slate-100">
        {carregando ? (
          <div className="flex justify-center py-8 text-slate-400">
            <Loader2 className="animate-spin" size={28} />
          </div>
        ) : comentariosLista.length > 0 ? (
          comentariosLista.map((cmt) => (
            <div key={cmt.id} className="flex gap-4 group">
              <img
                src={cmt.usuarioFoto || 'https://placehold.co/100x100'}
                alt={cmt.usuarioNome}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full border border-slate-200 flex-shrink-0 mt-1 object-cover"
              />
              <div className="flex-1 bg-slate-50 rounded-2xl p-4 border border-slate-100 group-hover:border-slate-200 transition-colors">
                <div className="flex items-center justify-between mb-2 gap-2">
                  <span className="font-bold text-slate-800 text-sm">{cmt.usuarioNome}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-slate-400 whitespace-nowrap">{formatarData(cmt.dataCriacao)}</span>
                    {user && (user.uid === cmt.usuarioId || isAdmin) && (
                      <button
                        onClick={() => handleRemover(cmt.id)}
                        aria-label="Remover comentário"
                        title="Remover comentário"
                        className="text-slate-300 hover:text-red-500 transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-slate-600 text-sm leading-relaxed whitespace-pre-wrap break-words">{cmt.texto}</p>
              </div>
            </div>
          ))
        ) : (
          <div className="flex flex-col items-center justify-center py-8 text-center text-slate-400">
            <MessageSquareOff size={40} strokeWidth={1.5} className="mb-3 text-slate-300" />
            <p className="font-medium text-sm">Seja o primeiro a avaliar esta oferta!</p>
          </div>
        )}
      </div>
    </div>
  );
}
