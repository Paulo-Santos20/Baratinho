import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import { ArrowLeft } from 'lucide-react';

type Props = {
  title: string;
  description: string;
  children: React.ReactNode;
};

export function InstitutionalLayout({ title, description, children }: Props) {
  return (
    <div className="min-h-screen bg-[#F8FAFC]">
      <Navbar />
      <main className="container mx-auto max-w-3xl px-4 pt-24 md:pt-28 pb-24 md:pb-12">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-500 hover:text-orange-500 mb-6 transition-colors">
          <ArrowLeft size={16} /> Voltar para o início
        </Link>
        <article className="bg-white rounded-[2.5rem] p-6 md:p-10 border border-slate-100 shadow-sm">
          <h1 className="text-3xl md:text-4xl font-black text-slate-900 tracking-tight mb-3">{title}</h1>
          <p className="text-slate-500 font-medium mb-8">{description}</p>
          <div className="space-y-6 text-slate-600 text-sm md:text-base leading-relaxed [&_h2]:text-lg [&_h2]:font-black [&_h2]:text-slate-800 [&_h2]:mt-8 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:mb-2">
            {children}
          </div>
        </article>
      </main>
    </div>
  );
}

export function institutionalMetadata(title: string, description: string, path: string): Metadata {
  const base = (process.env.NEXT_PUBLIC_SITE_URL || 'https://baratinho.vercel.app').replace(/\/+$/, '');
  return {
    title,
    description,
    alternates: { canonical: `${base}${path}` },
  };
}
