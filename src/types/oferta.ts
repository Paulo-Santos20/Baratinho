import type { DescontoStatus } from '@/lib/price-trust';
import type { PrecoUnidade } from '@/lib/product-match';

export interface PrecoHistoricoEntry {
  preco: number;
  data: number | string;
}

export interface Oferta {
  id: string;
  /** Título exibido: limpo por regras ou reescrito por IA (quando AI_TITLES_ENABLED). */
  titulo: string;
  /** Título bruto recebido da fonte, preservado para auditoria. */
  tituloOriginal?: string | null;
  /** Título reescrito por IA (opcional; só existe quando a IA estava ligada na criação). */
  tituloIA?: string | null;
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
  /** GTIN/EAN do produto (8, 12, 13 ou 14 dígitos), quando a fonte informar. */
  gtin?: string | null;
  /** Chave de agrupamento entre lojas: `gtin:...` ou `titulo:<hash>`. */
  chaveProduto?: string | null;
  /** Preço unitário calculado a partir do título (R$/kg, R$/L ou R$/un). */
  precoUnidade?: PrecoUnidade | null;
}
