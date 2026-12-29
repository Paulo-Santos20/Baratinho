import React from 'react';
import { InstitutionalLayout, institutionalMetadata } from '../institucional';

export const metadata = institutionalMetadata(
  'Política de Privacidade',
  'Saiba quais dados o Baratinho coleta e como eles são utilizados.',
  '/privacidade'
);

export default function PrivacidadePage() {
  return (
    <InstitutionalLayout title="Política de Privacidade" description="Transparência sobre os dados usados no Baratinho.">
      <h2>Dados coletados</h2>
      <p>
        Ao entrar com o Google, armazenamos apenas seu identificador público, nome, e-mail e foto de perfil para exibir seu
        nome em comentários e identificar suas ofertas salvas.
      </p>
      <h2>Como usamos os dados</h2>
      <ul>
        <li>Salvar e listar suas ofertas favoritas;</li>
        <li>Exibir seu nome e foto nos comentários que você publicar;</li>
        <li>Garantir a segurança e prevenir abusos.</li>
      </ul>
      <h2>Cookies e terceiros</h2>
      <p>
        Utilizamos o Firebase (Google) para autenticação e banco de dados. Ao clicar em uma oferta, você acessa um site de
        terceiros com políticas próprias, incluindo parceiros de afiliados, que podem registrar cookies para atribuição de
        comissão.
      </p>
      <h2>Seus direitos</h2>
      <p>
        Você pode solicitar a exclusão dos seus dados entrando em contato pelo e-mail contato@baratinho.com ou simplesmente
        removendo seus comentários e ofertas salvas.
      </p>
    </InstitutionalLayout>
  );
}
