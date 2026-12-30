import React from 'react';
import { BarChart3, CheckCircle2, Info, ShieldAlert, Tag } from 'lucide-react';
import type { DescontoInfo, NotaParte, DescontoStatus } from '@/lib/price-trust';
import { formatBRL } from '@/lib/site';

interface OfferScoreProps {
  nota: number;
  partes: NotaParte[];
  desconto: DescontoInfo;
}

const STATUS_META: Record<
  DescontoStatus,
  { label: string; box: string; icon: React.ReactNode }
> = {
  conferido: {
    label: 'Desconto conferido',
    box: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    icon: <CheckCircle2 size={16} strokeWidth={2.5} />,
  },
  informado: {
    label: 'Desconto informado pela loja',
    box: 'bg-amber-50 text-amber-700 border-amber-100',
    icon: <Info size={16} strokeWidth={2.5} />,
  },
  preco_de_sempre: {
    label: 'Preço de sempre',
    box: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: <Tag size={16} strokeWidth={2.5} />,
  },
  sem_desconto: {
    label: 'Sem desconto anunciado',
    box: 'bg-slate-100 text-slate-600 border-slate-200',
    icon: <Info size={16} strokeWidth={2.5} />,
  },
};

const PART_COLORS: Record<string, string> = {
  Preço: 'bg-emerald-500',
  Confiança: 'bg-sky-500',
  Popularidade: 'bg-orange-500',
  Frescor: 'bg-violet-500',
};

function corNota(nota: number): string {
  if (nota >= 75) return 'text-emerald-600';
  if (nota >= 50) return 'text-orange-500';
  return 'text-slate-500';
}

export default function OfferScore({ nota, partes, desconto }: OfferScoreProps) {
  const meta = STATUS_META[desconto.status] || STATUS_META.sem_desconto;
  const mostrarComum = desconto.leituras >= 2 && desconto.comum > 0;

  return (
    <section
      id="analise"
      className="bg-white rounded-[2.5rem] p-6 md:p-8 border border-slate-100 shadow-sm"
      aria-label="Análise do Baratinho"
    >
      <div className="flex items-start justify-between gap-4 mb-6 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <BarChart3 size={22} className="text-orange-500" strokeWidth={2.5} />
          <div>
            <h2 className="text-lg font-black text-slate-800">Análise do Baratinho</h2>
            <p className="text-xs font-medium text-slate-400">
              Nota calculada com fatos: preço real, confiança, popularidade e frescor.
            </p>
          </div>
        </div>
        <div className="text-right flex-shrink-0">
          <div className={`text-3xl font-black leading-none ${corNota(nota)}`}>{nota}</div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">de 100</div>
        </div>
      </div>

      <div className={`flex items-start gap-3 rounded-2xl border p-4 mb-6 ${meta.box}`}>
        <span className="mt-0.5 flex-shrink-0">{meta.icon}</span>
        <div className="min-w-0">
          <div className="text-sm font-black">{meta.label}</div>
          <p className="text-xs font-medium opacity-90 leading-relaxed">{desconto.resumo}</p>
          {desconto.motivos.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs font-medium opacity-90 list-disc pl-4">
              {desconto.motivos.map((motivo, index) => (
                <li key={index}>{motivo}</li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="space-y-4 mb-6">
        {partes.map((parte) => {
          const pct = parte.max > 0 ? Math.max(0, Math.min(100, (parte.pontos / parte.max) * 100)) : 0;
          return (
            <div key={parte.nome}>
              <div className="flex items-center justify-between gap-3 mb-1.5">
                <span className="text-xs font-black text-slate-700 uppercase tracking-wider">{parte.nome}</span>
                <span className="text-xs font-bold text-slate-500 whitespace-nowrap">
                  {parte.pontos}/{parte.max}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full rounded-full ${PART_COLORS[parte.nome] || 'bg-slate-400'}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-[11px] font-medium text-slate-500 mt-1">{parte.texto}</p>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs font-bold text-slate-500 border-t border-slate-100 pt-4">
        {mostrarComum && (
          <span className="flex items-center gap-1.5">
            <ShieldAlert size={14} className="text-slate-400" />
            Preço comum (mediana): {formatBRL(desconto.comum)}
          </span>
        )}
        {mostrarComum && desconto.abaixoDoComumPct > 0 && (
          <span className="text-emerald-600">{desconto.abaixoDoComumPct}% abaixo do comum</span>
        )}
        {desconto.dias > 0 && (
          <span>
            Acompanhamos há {desconto.dias} {desconto.dias === 1 ? 'dia' : 'dias'}
          </span>
        )}
      </div>
    </section>
  );
}
