import React from 'react';
import { InstitutionalLayout, institutionalMetadata } from '../institucional';

export const metadata = institutionalMetadata(
  'Termos de Uso',
  'Conheça as regras para utilização do site Baratinho.',
  '/termos'
);

export default function TermosPage() {
  return (
    <InstitutionalLayout title="Termos de Uso" description="Ao utilizar o Baratinho você concorda com as regras abaixo.">
      <h2>1. Sobre o serviço</h2>
      <p>
        O Baratinho é um agregador de ofertas e cupons. Não realizamos vendas, não processamos pagamentos e não somos
        responsáveis pela entrega, garantia ou atendimento dos produtos anunciados.
      </p>
      <h2>2. Links de afiliados</h2>
      <p>
        Parte dos links publicados são links de afiliados. Podemos receber uma comissão das lojas parceiras, sem custo adicional
        para você. Isso não influencia o preço exibido no site da loja.
      </p>
      <h2>3. Preços e disponibilidade</h2>
      <p>
        As informações são atualizadas automaticamente, mas podem conter atrasos ou imprecisões. O preço e as condições válidos
        são sempre os exibidos na loja no momento da compra.
      </p>
      <h2>4. Conteúdo enviado por usuários</h2>
      <p>
        Comentários publicados são de responsabilidade de quem os escreve. Reservamo-nos o direito de remover conteúdos
        ofensivos, spam ou que violem a legislação.
      </p>
      <h2>5. Alterações</h2>
      <p>
        Estes termos podem ser atualizados a qualquer momento. Recomendamos consultá-los periodicamente.
      </p>
    </InstitutionalLayout>
  );
}
