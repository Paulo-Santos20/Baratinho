"use client";

import React from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

interface PricePoint {
  mes: string;
  valor: number;
  isAtual?: boolean;
}

function formatarMoeda(valor: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor);
}

interface TooltipPayload {
  value?: number;
  payload?: PricePoint;
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: TooltipPayload[] }) {
  if (active && payload && payload.length) {
    const ponto = payload[0];
    return (
      <div className="bg-slate-900 text-white p-3 rounded-xl shadow-xl text-xs font-bold border border-slate-700">
        <p className="mb-1 text-slate-400">{ponto.payload?.mes}</p>
        <p className="text-sm font-black text-red-400">{formatarMoeda(Number(ponto.value) || 0)}</p>
      </div>
    );
  }
  return null;
}

export default function PriceChart({ dataGrafico }: { dataGrafico: PricePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={dataGrafico} margin={{ top: 15, right: 15, left: 5, bottom: 10 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
        <XAxis
          dataKey="mes"
          axisLine={false}
          tickLine={false}
          tick={{ fontSize: 12, fontWeight: 700, fill: '#94a3b8' }}
          dy={10}
        />
        <YAxis hide domain={['auto', 'auto']} />
        <Tooltip content={<CustomTooltip />} cursor={{ stroke: '#ffe4e6', strokeWidth: 2 }} />
        <Line
          type="monotone"
          dataKey="valor"
          stroke="#e11d48"
          strokeWidth={4}
          dot={{ r: 5, fill: '#e11d48', stroke: '#fff', strokeWidth: 2 }}
          activeDot={{ r: 8, fill: '#be123c', stroke: '#fff', strokeWidth: 2 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
