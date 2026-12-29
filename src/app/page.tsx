import React from 'react';
import HomeFeed from '@/components/HomeFeed';
import { getRecentOffers, type OfertaSerializada } from '@/lib/offers-server';

export const dynamic = 'force-dynamic';

export default async function BaratinhoHome() {
  let initialDeals: OfertaSerializada[] = [];
  try {
    initialDeals = await getRecentOffers(240);
  } catch (error) {
    console.error('Erro ao carregar ofertas iniciais (home):', error);
  }
  // Os cards da home não usam descrição nem histórico de preços; remove para aliviar o HTML.
  const slimDeals = initialDeals.map((deal) => ({ ...deal, descricao: '', precoHistorico: [] }));
  return <HomeFeed initialDeals={slimDeals} />;
}
