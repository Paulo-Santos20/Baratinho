"use client";

import React, { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Searchbar from './Searchbar';
import { Menu, UserCircle, LogOut, ShieldAlert, X, Heart, LayoutDashboard, PlusCircle, Bell } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { authFetch, NOTIFICACOES_CHANGED_EVENT } from '@/lib/api-client';
import LogoMark from './LogoMark';

const ADMIN_EMAIL = (process.env.NEXT_PUBLIC_ADMIN_EMAIL || 'crossbrasil2018@gmail.com').toLowerCase();

export default function Navbar() {
  const { user, loading, signInWithGoogle, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [contagem, setContagem] = useState<{ uid: string; total: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isAdmin = user?.email?.toLowerCase() === ADMIN_EMAIL;
  const naoLidas = user && contagem?.uid === user.uid ? contagem.total : 0;

  useEffect(() => {
    if (!user) return;
    let cancelado = false;
    const carregarNaoLidas = async () => {
      try {
        const res = await authFetch('/api/notificacoes?unread=1');
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (!cancelado) {
          setContagem({ uid: user.uid, total: Math.max(0, Number(data?.naoLidas) || 0) });
        }
      } catch {
        /* silencioso: o sininho não pode atrapalhar a navegação */
      }
    };
    carregarNaoLidas();
    const aoFocar = () => carregarNaoLidas();
    const aoMudar = () => carregarNaoLidas();
    window.addEventListener('focus', aoFocar);
    window.addEventListener(NOTIFICACOES_CHANGED_EVENT, aoMudar);
    return () => {
      cancelado = true;
      window.removeEventListener('focus', aoFocar);
      window.removeEventListener(NOTIFICACOES_CHANGED_EVENT, aoMudar);
    };
  }, [user]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false);
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  return (
    <header className="bg-white/80 backdrop-blur-md border-b border-slate-100 fixed top-0 inset-x-0 z-40">
      <div className="container mx-auto px-3 sm:px-4 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4 md:gap-8">

        {/* LOGO */}
        <Link href="/" className="flex items-center gap-2 flex-shrink-0 group" aria-label="Baratinho - Início">
          <LogoMark className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl shadow-sm shadow-orange-500/20 transition-transform group-hover:scale-105" />
          <span className="font-black text-xl sm:text-2xl tracking-tighter text-slate-900 hidden sm:block group-hover:text-orange-500 transition-colors">
            Baratinho<span className="text-orange-500">.</span>
          </span>
        </Link>

        {/* BARRA DE BUSCA (visível também no mobile) */}
        <div className="flex-1 max-w-2xl flex justify-center min-w-0">
          <Suspense fallback={<div className="w-full h-10 sm:h-12 bg-slate-100 rounded-full" />}>
            <Searchbar />
          </Suspense>
        </div>

        {/* MENU DIREITO */}
        <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0" ref={menuRef}>

          {isAdmin && (
            <Link
              href="/admin/nova"
              className="hidden md:flex items-center gap-2 bg-red-50 text-red-600 px-3 py-2 rounded-xl hover:bg-red-100 transition-colors border border-red-100 shadow-sm"
              title="Acessar Painel Admin"
            >
              <ShieldAlert size={20} strokeWidth={2.5} />
              <span className="hidden lg:block text-sm font-bold">Painel Admin</span>
            </Link>
          )}

          {!loading && (
            <>
              {user ? (
                <div className="hidden sm:flex items-center gap-3">
                  <Link
                    href="/perfil?tab=alertas"
                    onClick={() => window.dispatchEvent(new Event('baratinho:open-alertas'))}
                    aria-label={naoLidas > 0 ? `Notificações (${naoLidas} não lidas)` : 'Notificações'}
                    title="Notificações"
                    className="relative p-2.5 text-slate-400 hover:text-orange-500 transition-colors bg-slate-50 rounded-full hover:bg-orange-50"
                  >
                    <Bell size={18} strokeWidth={2.5} />
                    {naoLidas > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center leading-none">
                        {naoLidas > 99 ? '99+' : naoLidas}
                      </span>
                    )}
                  </Link>
                  <Link
                    href="/perfil"
                    className="flex items-center gap-2 bg-slate-50 pl-2 pr-4 py-1.5 rounded-full border border-slate-100 transition-colors hover:bg-slate-100"
                    title="Meu perfil"
                  >
                    <img
                      src={user.photoURL || 'https://placehold.co/100x100'}
                      alt={user.displayName || 'Perfil'}
                      className="w-8 h-8 rounded-full border border-slate-200 shadow-sm"
                      referrerPolicy="no-referrer"
                    />
                    <span className="text-sm font-bold text-slate-700 max-w-[100px] truncate">
                      {user.displayName?.split(' ')[0] || 'Perfil'}
                    </span>
                  </Link>
                  <button
                    onClick={logout}
                    aria-label="Terminar Sessão"
                    className="p-2.5 text-slate-400 hover:text-red-500 transition-colors bg-slate-50 rounded-full hover:bg-red-50"
                    title="Terminar Sessão"
                  >
                    <LogOut size={18} strokeWidth={2.5} />
                  </button>
                </div>
              ) : (
                <button
                  onClick={signInWithGoogle}
                  className="flex items-center gap-2 bg-slate-900 text-white px-3 sm:px-5 py-2.5 rounded-xl font-bold hover:bg-slate-800 transition-colors shadow-md shadow-slate-900/10 text-sm"
                >
                  <UserCircle size={18} strokeWidth={2.5} />
                  <span className="hidden sm:inline">Entrar</span>
                </button>
              )}
            </>
          )}

          <button
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={menuOpen}
            className="md:hidden p-2 text-slate-500 hover:text-orange-500 transition-colors"
          >
            {menuOpen ? <X size={24} strokeWidth={2.5} /> : <Menu size={24} strokeWidth={2.5} />}
          </button>
        </div>
      </div>

      {/* MENU MOBILE */}
      {menuOpen && (
        <div className="md:hidden bg-white border-t border-slate-100 shadow-lg px-4 py-4 space-y-1 animate-in fade-in slide-in-from-top-2 duration-200">
          <MobileLink href="/" icon={<Heart size={18} />} label="Início" onNavigate={() => setMenuOpen(false)} />
          <MobileLink href="/busca?sort=destaques" icon={<ShieldAlert size={18} />} label="Destaques" onNavigate={() => setMenuOpen(false)} />
          <MobileLink href="/cupons" icon={<PlusCircle size={18} />} label="Cupons" onNavigate={() => setMenuOpen(false)} />
          <MobileLink href="/perfil" icon={<UserCircle size={18} />} label="Meu Perfil" onNavigate={() => setMenuOpen(false)} />
          {user && (
            <MobileLink
              href="/perfil?tab=alertas"
              icon={<Bell size={18} />}
              label={naoLidas > 0 ? `Notificações (${naoLidas})` : 'Notificações'}
              onNavigate={() => {
                setMenuOpen(false);
                window.dispatchEvent(new Event('baratinho:open-alertas'));
              }}
            />
          )}
          {isAdmin && (
            <>
              <div className="h-px bg-slate-100 my-2" />
              <MobileLink href="/admin/nova" icon={<PlusCircle size={18} />} label="Nova Oferta (Admin)" onNavigate={() => setMenuOpen(false)} />
              <MobileLink href="/admin/gerenciar" icon={<LayoutDashboard size={18} />} label="Gerenciar Ofertas" onNavigate={() => setMenuOpen(false)} />
            </>
          )}
          {user && (
            <>
              <div className="h-px bg-slate-100 my-2" />
              <button
                onClick={logout}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-bold text-red-500 hover:bg-red-50"
              >
                <LogOut size={18} /> Sair da conta
              </button>
            </>
          )}
        </div>
      )}
    </header>
  );
}

function MobileLink({
  href,
  icon,
  label,
  onNavigate,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
  onNavigate: () => void;
}) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className="flex items-center gap-3 px-3 py-3 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
    >
      {icon} {label}
    </Link>
  );
}
