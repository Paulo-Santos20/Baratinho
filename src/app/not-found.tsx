import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { AlertCircle } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />
      <div className="flex flex-col items-center justify-center pt-40 pb-20 text-center px-4">
        <AlertCircle size={64} className="text-slate-300 mb-6" strokeWidth={1.5} />
        <h1 className="text-3xl font-black text-slate-800 mb-2">Página não encontrada</h1>
        <p className="text-slate-500 mb-8">Essa oferta pode ter expirado ou o link está incorreto.</p>
        <Link
          href="/"
          className="bg-orange-500 text-white font-bold py-4 px-8 rounded-2xl hover:bg-orange-600 transition-all shadow-lg shadow-orange-200"
        >
          Voltar para o Início
        </Link>
      </div>
    </div>
  );
}
