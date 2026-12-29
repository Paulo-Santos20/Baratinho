export function getSiteUrl(): string {
  const url = process.env.NEXT_PUBLIC_SITE_URL || 'https://baratinho.vercel.app';
  return url.replace(/\/+$/, '');
}

export const SITE_NAME = 'Baratinho';

export function formatBRL(value?: number | null): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value) || 0);
}

export function getWhatsappUrl(): string {
  return process.env.NEXT_PUBLIC_WHATSAPP_GROUP_URL || '#';
}
