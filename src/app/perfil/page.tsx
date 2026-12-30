"use client";

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/AuthContext';
import Navbar from '@/components/Navbar';
import DealCard from '@/components/DealCard';
import {
  Heart,
  Bell,
  BellRing,
  Settings,
  LogOut,
  Loader2,
  HeartCrack,
  ChevronRight,
  Search,
  Plus,
  Trash2,
  Pause,
  Play,
  CheckCheck,
  Target,
  ExternalLink,
} from 'lucide-react';
import {
  authFetch,
  FAVORITES_CHANGED_EVENT,
  notifyNotificationsChanged,
} from '@/lib/api-client';

interface Alerta {
  id: string;
  tipo: 'produto' | 'busca';
  ofertaId?: string | null;
  termo?: string | null;
  precoAlvo: number;
  ativo: boolean;
  criadoEm: number;
  ultimoPrecoAvisado?: number | null;
  ultimoAvisoEm?: number | null;
  oferta?: {
    titulo: string;
    preco: number;
    imagemUrl: string;
    slug?: string;
    ativa: boolean;
    expirada: boolean;
  } | null;
}

interface Notificacao {
  id: string;
  titulo: string;
  mensagem: string;
  ofertaId: string;
  ofertaTitulo: string;
  ofertaPreco: number;
  ofertaImagem: string;
  ofertaSlug?: string;
  precoAlvo: number;
  tipo: 'produto' | 'busca';
  lida: boolean;
  criadoEm: number;
}

function formatarMoeda(valor: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor || 0);
}

function tempoAtras(ms: number): string {
  if (!ms) return '';
  const diff = Math.max(0, Date.now() - ms);
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'Agora mesmo';
  if (min < 60) return `Há ${min} min`;
  const horas = Math.floor(min / 60);
  if (horas < 24) return `Há ${horas} h`;
  const dias = Math.floor(horas / 24);
  return `Há ${dias} dia${dias !== 1 ? 's' : ''}`;
}

export default function PerfilPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState('salvos');
  const [savedDeals, setSavedDeals] = useState<any[]>([]);
  const [isLoadingDeals, setIsLoadingDeals] = useState(true);
  const [erro, setErro] = useState('');

  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [naoLidas, setNaoLidas] = useState(0);
  const [isLoadingAlertas, setIsLoadingAlertas] = useState(true);
  const [erroAlertas, setErroAlertas] = useState('');
  const [sucessoAlertas, setSucessoAlertas] = useState('');
  const [pedidoTermo, setPedidoTermo] = useState('');
  const [pedidoPreco, setPedidoPreco] = useState('');
  const [salvandoAlerta, setSalvandoAlerta] = useState(false);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/');
    }
  }, [user, loading, router]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'alertas') setActiveTab('alertas');
      if (params.get('tab') === 'configuracoes') setActiveTab('configuracoes');
    } catch {
      /* ignora */
    }
    const abrirAlertas = () => setActiveTab('alertas');
    window.addEventListener('baratinho:open-alertas', abrirAlertas);
    return () => window.removeEventListener('baratinho:open-alertas', abrirAlertas);
  }, []);

  const fetchSavedDeals = useCallback(async () => {
    if (!user) return;
    setIsLoadingDeals(true);
    setErro('');
    try {
      const response = await authFetch('/api/favoritos');
      if (!response.ok) throw new Error('Falha ao carregar ofertas salvas.');
      const data = await response.json();
      setSavedDeals(data.ofertas || []);
    } catch (error) {
      console.error('Erro ao buscar salvos:', error);
      setErro('Não foi possível carregar suas ofertas salvas. Tente novamente.');
    } finally {
      setIsLoadingDeals(false);
    }
  }, [user]);

  const fetchAlertas = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authFetch('/api/alertas');
      if (!res.ok) throw new Error('Falha ao carregar alertas.');
      const data = await res.json();
      setAlertas(Array.isArray(data?.alertas) ? data.alertas : []);
    } catch (error) {
      console.error('Erro ao buscar alertas:', error);
      setErroAlertas('Não foi possível carregar seus alertas. Tente novamente.');
    } finally {
      setIsLoadingAlertas(false);
    }
  }, [user]);

  const fetchNotificacoes = useCallback(async () => {
    if (!user) return;
    try {
      const res = await authFetch('/api/notificacoes');
      if (!res.ok) throw new Error('Falha ao carregar notificações.');
      const data = await res.json();
      setNotificacoes(Array.isArray(data?.notificacoes) ? data.notificacoes : []);
      setNaoLidas(Math.max(0, Number(data?.naoLidas) || 0));
    } catch (error) {
      console.error('Erro ao buscar notificações:', error);
    }
  }, [user]);

  useEffect(() => {
    if (user) fetchSavedDeals();
  }, [user, fetchSavedDeals]);

  useEffect(() => {
    if (user) {
      fetchAlertas();
      fetchNotificacoes();
    }
  }, [user, fetchAlertas, fetchNotificacoes]);

  useEffect(() => {
    const handler = () => fetchSavedDeals();
    window.addEventListener(FAVORITES_CHANGED_EVENT, handler);
    return () => window.removeEventListener(FAVORITES_CHANGED_EVENT, handler);
  }, [fetchSavedDeals]);

  const handleLogout = async () => {
    await logout();
    router.push('/');
  };

  const criarPedido = async (e: React.FormEvent) => {
    e.preventDefault();
    setErroAlertas('');
    setSucessoAlertas('');
    const termo = pedidoTermo.trim();
    const valor = parseFloat(String(pedidoPreco || '').replace(',', '.'));
    if (termo.length < 2) {
      setErroAlertas('Informe o que você procura (mínimo 2 letras).');
      return;
    }
    if (!Number.isFinite(valor) || valor <= 0) {
      setErroAlertas('Informe um preço máximo válido.');
      return;
    }
    setSalvandoAlerta(true);
    try {
      const res = await authFetch('/api/alertas', {
        method: 'POST',
        body: JSON.stringify({ tipo: 'busca', termo, precoAlvo: valor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível criar o pedido.');
      setPedidoTermo('');
      setPedidoPreco('');
      setSucessoAlertas(data?.atualizado ? 'Pedido atualizado!' : 'Pedido criado! Vamos te avisar quando aparecer.');
      await Promise.all([fetchAlertas(), fetchNotificacoes()]);
    } catch (error: any) {
      setErroAlertas(error?.message || 'Não foi possível criar o pedido.');
    } finally {
      setSalvandoAlerta(false);
    }
  };

  const alternarAlerta = async (alerta: Alerta) => {
    setErroAlertas('');
    try {
      const res = await authFetch('/api/alertas', {
        method: 'PATCH',
        body: JSON.stringify({ id: alerta.id, ativo: !alerta.ativo }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível atualizar o alerta.');
      setAlertas((atual) =>
        atual.map((a) =>
          a.id === alerta.id ? { ...a, ativo: !alerta.ativo, precoAlvo: data?.alerta?.precoAlvo ?? a.precoAlvo } : a
        )
      );
      setSucessoAlertas(alerta.ativo ? 'Alerta pausado.' : 'Alerta reativado.');
    } catch (error: any) {
      setErroAlertas(error?.message || 'Não foi possível atualizar o alerta.');
    }
  };

  const alterarMeta = async (alerta: Alerta) => {
    setErroAlertas('');
    if (typeof window === 'undefined') return;
    const resposta = window.prompt('Novo preço-alvo (R$):', String(alerta.precoAlvo).replace('.', ','));
    if (resposta === null) return;
    const valor = parseFloat(resposta.replace(',', '.'));
    if (!Number.isFinite(valor) || valor <= 0) {
      setErroAlertas('Preço-alvo inválido.');
      return;
    }
    try {
      const res = await authFetch('/api/alertas', {
        method: 'PATCH',
        body: JSON.stringify({ id: alerta.id, precoAlvo: valor }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível alterar a meta.');
      await fetchAlertas();
      setSucessoAlertas('Meta atualizada.');
    } catch (error: any) {
      setErroAlertas(error?.message || 'Não foi possível alterar a meta.');
    }
  };

  const removerAlerta = async (alerta: Alerta) => {
    setErroAlertas('');
    if (typeof window !== 'undefined' && !window.confirm('Remover este alerta?')) return;
    try {
      const res = await authFetch(`/api/alertas?id=${encodeURIComponent(alerta.id)}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Não foi possível remover o alerta.');
      setAlertas((atual) => atual.filter((a) => a.id !== alerta.id));
      setSucessoAlertas('Alerta removido.');
    } catch (error: any) {
      setErroAlertas(error?.message || 'Não foi possível remover o alerta.');
    }
  };

  const marcarLida = async (id: string) => {
    try {
      const res = await authFetch('/api/notificacoes', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      if (!res.ok) return;
      setNotificacoes((atual) => atual.map((n) => (n.id === id ? { ...n, lida: true } : n)));
      setNaoLidas((atual) => Math.max(0, atual - 1));
      notifyNotificationsChanged();
      fetchNotificacoes();
    } catch (error) {
      console.error('Erro ao marcar notificação como lida:', error);
    }
  };

  const marcarTodas = async () => {
    try {
      const res = await authFetch('/api/notificacoes', {
        method: 'POST',
        body: JSON.stringify({ todas: true }),
      });
      if (!res.ok) return;
      setNotificacoes((atual) => atual.map((n) => ({ ...n, lida: true })));
      setNaoLidas(0);
      notifyNotificationsChanged();
      fetchNotificacoes();
    } catch (error) {
      console.error('Erro ao marcar todas como lidas:', error);
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <Loader2 className="animate-spin text-orange-500" size={40} />
      </div>
    );
  }

  const alertasAtivos = alertas.filter((a) => a.ativo).length;

  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />

      <main className="container mx-auto px-4 pt-24 md:pt-28 pb-24 md:pb-12 max-w-6xl">
        <div className="flex flex-col md:flex-row gap-8">
          <aside className="w-full md:w-80 flex-shrink-0">
            <div className="bg-white rounded-[2rem] p-6 shadow-sm border border-slate-100 mb-6 flex flex-col items-center text-center">
              <div className="w-24 h-24 rounded-full p-1 border-4 border-orange-100 mb-4">
                <img
                  src={user.photoURL || 'https://placehold.co/200x200'}
                  alt={user.displayName || 'Usuário'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover"
                />
              </div>
              <h1 className="text-xl font-black text-slate-800">{user.displayName || 'Usuário'}</h1>
              <p className="text-sm font-medium text-slate-500 mb-6 break-all">{user.email}</p>

              <div className="w-full flex gap-2">
                <div className="flex-1 bg-slate-50 rounded-2xl p-3 border border-slate-100">
                  <span className="block text-2xl font-black text-orange-500">{savedDeals.length}</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Salvos</span>
                </div>
                <div className="flex-1 bg-slate-50 rounded-2xl p-3 border border-slate-100">
                  <span className="block text-2xl font-black text-slate-800">{alertasAtivos}</span>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Alertas</span>
                </div>
              </div>
            </div>

            <nav className="bg-white rounded-[2rem] p-3 shadow-sm border border-slate-100 flex flex-col gap-1">
              <MenuButton
                active={activeTab === 'salvos'}
                onClick={() => setActiveTab('salvos')}
                icon={<Heart size={20} className={activeTab === 'salvos' ? 'fill-orange-500' : ''} />}
                label="Ofertas Salvas"
              />
              <MenuButton
                active={activeTab === 'alertas'}
                onClick={() => setActiveTab('alertas')}
                icon={<Bell size={20} />}
                label={naoLidas > 0 ? `Meus Alertas (${naoLidas})` : 'Meus Alertas'}
              />
              <MenuButton
                active={activeTab === 'configuracoes'}
                onClick={() => setActiveTab('configuracoes')}
                icon={<Settings size={20} />}
                label="Configurações"
              />
              <div className="h-px bg-slate-100 my-2 mx-4"></div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-between p-4 rounded-xl font-bold text-red-500 hover:bg-red-50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <LogOut size={20} /> Sair da conta
                </div>
              </button>
            </nav>
          </aside>

          <div className="flex-grow min-w-0">
            {activeTab === 'salvos' && (
              <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                <div className="flex items-center justify-between mb-6">
                  <h2 className="text-2xl font-black text-slate-800">Minhas Pechinchas</h2>
                </div>

                {erro && (
                  <div role="alert" className="mb-4 p-4 rounded-xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium">
                    {erro}
                  </div>
                )}

                {isLoadingDeals ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {[1, 2, 3].map((n) => (
                      <div key={n} className="h-96 bg-slate-200/60 animate-pulse rounded-[2rem]" />
                    ))}
                  </div>
                ) : savedDeals.length === 0 ? (
                  <div className="bg-white rounded-[2.5rem] p-12 text-center flex flex-col items-center justify-center border border-slate-100 shadow-sm min-h-[400px]">
                    <HeartCrack size={64} className="text-slate-200 mb-6" strokeWidth={1.5} />
                    <h2 className="text-2xl font-black text-slate-800 mb-3">Nenhuma oferta salva</h2>
                    <p className="text-slate-500 font-medium max-w-sm mb-8">
                      Você ainda não guardou nenhuma pechincha. Volte para a página inicial e clique no coração para salvar suas favoritas aqui.
                    </p>
                    <button
                      onClick={() => router.push('/')}
                      className="bg-slate-900 text-white font-bold py-3.5 px-8 rounded-2xl hover:bg-slate-800 transition-colors"
                    >
                      Explorar Ofertas
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {savedDeals.map((deal) => (
                      <DealCard key={deal.id} deal={deal} />
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'alertas' && (
              <div className="space-y-6 animate-in fade-in">
                <div>
                  <h2 className="text-2xl font-black text-slate-800">Meus Alertas</h2>
                  <p className="text-sm text-slate-500 font-medium mt-1">
                    {alertasAtivos} ativo{alertasAtivos !== 1 && 's'} · avisamos por aqui mesmo quando o preço cair ou aparecer o que você procura.
                  </p>
                </div>

                {erroAlertas && (
                  <div role="alert" className="p-4 rounded-xl bg-red-50 border border-red-100 text-red-600 text-sm font-medium">
                    {erroAlertas}
                  </div>
                )}
                {sucessoAlertas && (
                  <div role="status" className="p-4 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 text-sm font-medium">
                    {sucessoAlertas}
                  </div>
                )}

                {/* NOVO PEDIDO */}
                <form onSubmit={criarPedido} className="bg-white rounded-[2rem] p-6 border border-slate-100 shadow-sm">
                  <h3 className="font-black text-slate-800 flex items-center gap-2 mb-1">
                    <Search size={18} className="text-orange-500" /> Novo pedido
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mb-4">
                    Diga o que você procura e até quanto quer pagar. Ex.: &ldquo;air fryer&rdquo; até R$ 300.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="text"
                      value={pedidoTermo}
                      onChange={(e) => setPedidoTermo(e.target.value)}
                      placeholder="Ex: air fryer, fone bluetooth..."
                      aria-label="Termo do pedido"
                      className="flex-1 px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium outline-none focus:ring-2 focus:ring-orange-400"
                    />
                    <div className="relative sm:w-40">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">R$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={pedidoPreco}
                        onChange={(e) => setPedidoPreco(e.target.value)}
                        placeholder="300,00"
                        aria-label="Preço máximo do pedido"
                        className="w-full pl-10 pr-3 py-3 rounded-xl border border-slate-200 bg-white text-sm font-bold outline-none focus:ring-2 focus:ring-orange-400"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={salvandoAlerta}
                      className="bg-orange-500 text-white font-black px-5 py-3 rounded-xl hover:bg-orange-600 transition-colors flex items-center justify-center gap-2 disabled:opacity-60 whitespace-nowrap"
                    >
                      {salvandoAlerta ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                      Criar pedido
                    </button>
                  </div>
                </form>

                {/* AVISOS RECENTES */}
                <div className="bg-white rounded-[2rem] p-6 border border-slate-100 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <h3 className="font-black text-slate-800 flex items-center gap-2">
                      <BellRing size={18} className="text-orange-500" /> Avisos recentes
                      {naoLidas > 0 && (
                        <span className="text-[10px] font-black bg-red-500 text-white px-2 py-0.5 rounded-full">
                          {naoLidas} não lida{naoLidas !== 1 && 's'}
                        </span>
                      )}
                    </h3>
                    {naoLidas > 0 && (
                      <button
                        type="button"
                        onClick={marcarTodas}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-orange-600 bg-slate-50 hover:bg-orange-50 border border-slate-200 px-3 py-2 rounded-xl transition-colors"
                      >
                        <CheckCheck size={14} /> Marcar todas como lidas
                      </button>
                    )}
                  </div>

                  {isLoadingAlertas ? (
                    <div className="space-y-2">
                      {[1, 2].map((n) => (
                        <div key={n} className="h-16 bg-slate-100 rounded-2xl animate-pulse" />
                      ))}
                    </div>
                  ) : notificacoes.length === 0 ? (
                    <p className="text-sm text-slate-400 font-medium py-6 text-center">
                      Nenhum aviso ainda. Assim que uma oferta bater sua meta, você verá aqui.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {notificacoes.map((n) => {
                        const href = n.ofertaSlug
                          ? `/p/${n.ofertaSlug}`
                          : `/busca?q=${encodeURIComponent(n.ofertaTitulo || n.titulo)}`;
                        return (
                          <div
                            key={n.id}
                            className={`flex items-start gap-3 p-3 rounded-2xl border transition-colors ${
                              n.lida ? 'border-slate-100 bg-white' : 'border-orange-200 bg-orange-50/60'
                            }`}
                          >
                            {n.ofertaImagem && (
                              <img
                                src={n.ofertaImagem}
                                alt={n.ofertaTitulo || 'Oferta'}
                                loading="lazy"
                                className="w-12 h-12 rounded-xl object-contain bg-white border border-slate-100 flex-shrink-0 p-0.5"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              <Link
                                href={href}
                                onClick={() => {
                                  if (!n.lida) marcarLida(n.id);
                                }}
                                className="text-sm font-bold text-slate-800 hover:text-orange-600 transition-colors line-clamp-2"
                              >
                                {n.titulo}
                              </Link>
                              <p className="text-xs text-slate-500 font-medium mt-0.5">{n.mensagem}</p>
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                {tempoAtras(n.criadoEm)}
                                {!n.lida ? ' · Nova' : ''}
                              </span>
                            </div>
                            {!n.lida && (
                              <button
                                type="button"
                                onClick={() => marcarLida(n.id)}
                                aria-label="Marcar aviso como lido"
                                title="Marcar como lido"
                                className="p-2 text-orange-500 hover:bg-orange-100 rounded-xl transition-colors flex-shrink-0"
                              >
                                <CheckCheck size={16} />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* ALERTAS CADASTRADOS */}
                <div className="bg-white rounded-[2rem] p-6 border border-slate-100 shadow-sm">
                  <h3 className="font-black text-slate-800 flex items-center gap-2 mb-4">
                    <Target size={18} className="text-orange-500" /> Alertas cadastrados
                  </h3>

                  {isLoadingAlertas ? (
                    <div className="space-y-2">
                      {[1, 2].map((n) => (
                        <div key={n} className="h-20 bg-slate-100 rounded-2xl animate-pulse" />
                      ))}
                    </div>
                  ) : alertas.length === 0 ? (
                    <div className="text-center py-10">
                      <Bell size={48} className="text-slate-200 mx-auto mb-4" strokeWidth={1.5} />
                      <h4 className="text-lg font-black text-slate-700 mb-1">Nenhum alerta cadastrado</h4>
                      <p className="text-sm text-slate-500 font-medium max-w-sm mx-auto">
                        Crie um pedido acima ou abra a página de um produto e clique em &ldquo;Avise-me quando baixar&rdquo;.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {alertas.map((alerta) => {
                        const ehProduto = alerta.tipo === 'produto';
                        const linkProduto =
                          ehProduto && alerta.oferta?.slug && alerta.oferta.ativa && !alerta.oferta.expirada
                            ? `/p/${alerta.oferta.slug}`
                            : null;
                        return (
                          <div
                            key={alerta.id}
                            className={`flex flex-col sm:flex-row sm:items-center gap-3 p-4 rounded-2xl border ${
                              alerta.ativo ? 'border-slate-200 bg-slate-50/40' : 'border-slate-100 bg-slate-50 opacity-75'
                            }`}
                          >
                            <div
                              className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                                ehProduto ? 'bg-orange-50 text-orange-500' : 'bg-blue-50 text-blue-500'
                              }`}
                            >
                              {ehProduto ? <BellRing size={18} /> : <Search size={18} />}
                            </div>
                            <div className="min-w-0 flex-1">
                              {ehProduto ? (
                                <>
                                  <p className="text-sm font-bold text-slate-800 line-clamp-1">
                                    {alerta.oferta?.titulo || 'Produto indisponível'}
                                  </p>
                                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                                    {alerta.oferta
                                      ? `Preço atual: ${formatarMoeda(alerta.oferta.preco)} · `
                                      : 'Oferta não encontrada · '}
                                    Alvo: <strong className="text-slate-700">{formatarMoeda(alerta.precoAlvo)}</strong>
                                  </p>
                                </>
                              ) : (
                                <>
                                  <p className="text-sm font-bold text-slate-800 break-words">
                                    Pedido: &ldquo;{alerta.termo}&rdquo;
                                  </p>
                                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                                    Até <strong className="text-slate-700">{formatarMoeda(alerta.precoAlvo)}</strong>
                                  </p>
                                </>
                              )}
                              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                                <span
                                  className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${
                                    alerta.ativo ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-200 text-slate-500'
                                  }`}
                                >
                                  {alerta.ativo ? 'Ativo' : 'Pausado'}
                                </span>
                                {alerta.ultimoAvisoEm ? (
                                  <span className="text-[10px] font-bold text-slate-400">
                                    Último aviso: {tempoAtras(alerta.ultimoAvisoEm)}
                                  </span>
                                ) : null}
                                {linkProduto && (
                                  <Link
                                    href={linkProduto}
                                    className="text-[10px] font-bold text-orange-600 hover:underline inline-flex items-center gap-0.5"
                                  >
                                    Ver oferta <ExternalLink size={10} />
                                  </Link>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => alterarMeta(alerta)}
                                className="text-xs font-bold text-slate-600 bg-white border border-slate-200 px-3 py-2 rounded-xl hover:border-orange-300 hover:text-orange-600 transition-colors"
                              >
                                Alterar meta
                              </button>
                              <button
                                type="button"
                                onClick={() => alternarAlerta(alerta)}
                                aria-label={alerta.ativo ? 'Pausar alerta' : 'Reativar alerta'}
                                title={alerta.ativo ? 'Pausar alerta' : 'Reativar alerta'}
                                className="p-2 text-slate-500 bg-white border border-slate-200 rounded-xl hover:border-orange-300 hover:text-orange-600 transition-colors"
                              >
                                {alerta.ativo ? <Pause size={16} /> : <Play size={16} />}
                              </button>
                              <button
                                type="button"
                                onClick={() => removerAlerta(alerta)}
                                aria-label="Remover alerta"
                                title="Remover alerta"
                                className="p-2 text-slate-400 bg-white border border-slate-200 rounded-xl hover:border-red-200 hover:text-red-600 transition-colors"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'configuracoes' && (
              <div className="bg-white rounded-[2.5rem] p-8 border border-slate-100 shadow-sm animate-in fade-in">
                <h2 className="text-2xl font-black text-slate-800 mb-6">Configurações da Conta</h2>
                <div className="space-y-6 max-w-md">
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">Nome de Exibição</label>
                    <input
                      type="text"
                      disabled
                      value={user.displayName || ''}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-600 font-medium outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-bold text-slate-700 mb-2">E-mail Cadastrado</label>
                    <input
                      type="email"
                      disabled
                      value={user.email || ''}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-slate-600 font-medium outline-none"
                    />
                  </div>
                  <p className="text-xs text-slate-400 font-medium mt-4">
                    Sua conta está vinculada de forma segura através do Google. Não é possível alterar a senha por aqui.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}

function MenuButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center justify-between p-4 rounded-xl font-bold transition-all ${
        active ? 'bg-orange-50 text-orange-600' : 'text-slate-600 hover:bg-slate-50'
      }`}
    >
      <div className="flex items-center gap-3">
        {icon} {label}
      </div>
      <ChevronRight size={16} className={active ? 'text-orange-500' : 'text-slate-300'} />
    </button>
  );
}
