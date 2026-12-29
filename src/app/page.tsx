import React from 'react';
import HomeFeed from '@/components/HomeFeed';
import { getRecentOffers, type OfertaSerializada } from '@/lib/offers-server';

export const dynamic = 'force-dynamic';

export default async function BaratinhoHome() {
  let initialDeals: OfertaSerializada[] = [];
  try {
    initialDeals = await getRecentOffers(120);
  } catch (error) {
    console.error('Erro ao carregar ofertas iniciais (home):', error);
  }
  return <HomeFeed initialDeals={initialDeals} />;
}
