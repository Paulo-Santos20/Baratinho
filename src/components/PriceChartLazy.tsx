"use client";

import React from 'react';
import dynamic from 'next/dynamic';

const PriceChart = dynamic(() => import('./PriceChart'), {
  ssr: false,
  loading: () => <div className="w-full h-full bg-slate-50 rounded-2xl animate-pulse" />,
});

interface PricePoint {
  mes: string;
  valor: number;
  isAtual?: boolean;
}

export default function PriceChartLazy({ dataGrafico }: { dataGrafico: PricePoint[] }) {
  return <PriceChart dataGrafico={dataGrafico} />;
}
