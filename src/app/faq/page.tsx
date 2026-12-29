import React from 'react';
import { InstitutionalLayout, institutionalMetadata } from '../institucional';

export const metadata = institutionalMetadata(
  'Perguntas Frequentes',
  'Tire suas dúvidas sobre como funcionam as ofertas e cupons do Baratinho.',
  '/faq'
);

export default function FaqPage() {
  return (
    <InstitutionalLayout title="Perguntas Frequentes" description="Tudo o que você precisa saber para economizar com o Baratinho.">
      <h2>O Baratinho vende produtos?</h2>
      <p>
        Não. Somos um site de curadoria de ofertas. Ao clicar em &ldquo;Pegar Promoção&rdquo;, você é redirecionado para a loja
        parceira, onde a compra é finalizada com segurança.
      </p>
      <h2>Como os preços são atualizados?</h2>
      <p>
        Monitoramos periodicamente os feeds das lojas parceiras. Ainda assim, preços e disponibilidade podem mudar sem aviso —
        confira sempre o valor final na página da loja antes de comprar.
      </p>
      <h2>Os cupons são válidos?</h2>
      <p>
        Publicamos apenas cupons informados pelas lojas parceiras, mas eles podem expirar ou ter regras específicas. Verifique
        as condições no site da loja.
      </p>
      <h2>Como salvo minhas ofertas favoritas?</h2>
      <p>
        Faça login com sua conta Google e clique no coração das ofertas que quiser guardar. Elas aparecem na aba &ldquo;Salvos&rdquo;
        e na página do seu perfil.
      </p>
      <h2>Vocês recebem comissão?</h2>
      <p>
        Sim. Alguns links são links de afiliados. Isso não muda o preço que você paga e nos ajuda a manter o site no ar.
      </p>
    </InstitutionalLayout>
  );
}
