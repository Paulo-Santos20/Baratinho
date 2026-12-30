import type { DescontoStatus } from '@/lib/price-trust';

export interface PrecoHistoricoEntry {
  preco: number;
  data: number | string;
}

export interface Oferta {
  id: string;
  titulo: string;
  descricao?: string;
  preco: number;
  precoAntigo?: number | null;
  loja?: string;
  lojaLogoUrl?: string;
  lojaVerificada?: boolean;
  imagemUrl?: string;
  urlAfiliado?: string;
  cupom?: string | null;
  categoria?: string;
  categoriaSlug?: string;
  slug?: string;
  externalId?: string;
  origem?: string;
  dataCriacao: number | { _seconds?: number; toMillis?: () => number } | Date | string;
  ultimaSincronizacao?: number | string | Date;
  precoHistorico?: PrecoHistoricoEntry[];
  hot?: boolean;
  ativa?: boolean;
  likes?: string[];
  likesCount?: number;
  comentarios?: number;
  usuarioPostadorPhoto?: string;
  /** Quando o produto foi visto pela primeira vez (não é resetado quando o preço cai). */
  primeiraVistaEm?: number | { _seconds?: number; toMillis?: () => number } | Date | string;
  /** Mediana histórica de preço (cache; recalculável de precoHistorico). */
  precoComum?: number;
  /** Nota da oferta de 0 a 100 (cache; recalculável). */
  nota?: number;
  /** Veredito do desconto (cache; recalculável). */
  descontoStatus?: DescontoStatus;
  /** Percentual de desconto do veredito (cache; recalculável). */
  descontoPct?: number;
  cupomValidade?: unknown;
  cupomStatus?: string;
  cupomReportes?: { funcionou?: number; naoFuncionou?: number } | null;
  /** Expiração explícita da oferta (fonte ou admin). */
  expiraEm?: unknown;
  /** Calculado na serialização: já passou de expiraEm. */
  expirada?: boolean;
}
