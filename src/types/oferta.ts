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
}
