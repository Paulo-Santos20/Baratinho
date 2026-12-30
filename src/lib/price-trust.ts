/**
 * Confiança de preço e nota da oferta (0–100).
 *
 * Módulo puro (sem banco, sem server-only) para ser usado tanto no servidor
 * (SSR/serialização/sync) quanto no cliente (HomeFeed, DealCard).
 *
 * Ideia adaptada do projeto open source Pega Oferta (MIT):
 * - veredito de desconto (conferido / informado / preço de sempre / sem desconto)
 * - nota 0–100 baseada em fatos (preço, confiança, popularidade, frescor)
 *
 * Regra de ouro: nunca inventar desconto. Sem histórico suficiente, a oferta
 * aparece como "informado", nunca como "conferido".
 */

export interface PrecoHistoricoEntrada {
  preco: number;
  data: unknown;
}

export interface CupomReportes {
  funcionou?: number;
  naoFuncionou?: number;
}

export interface OfertaTrustInput {
  preco: number;
  precoAntigo?: number | null;
  cupom?: string | null;
  cupomStatus?: string | null;
  cupomValidade?: unknown;
  lojaVerificada?: boolean;
  origem?: string | null;
  hot?: boolean;
  likesCount?: number;
  comentarios?: number;
  dataCriacao?: unknown;
  primeiraVistaEm?: unknown;
  precoHistorico?: PrecoHistoricoEntrada[];
  cupomReportes?: CupomReportes | null;
}

export type DescontoStatus = 'conferido' | 'informado' | 'preco_de_sempre' | 'sem_desconto';

export interface DescontoInfo {
  status: DescontoStatus;
  /** Desconto exibido (o anunciado pela loja, ou a queda real observada quando não há preço antigo). */
  descontoPct: number;
  /** % abaixo do preço comum (mediana histórica), quando há histórico. */
  abaixoDoComumPct: number;
  /** Preço comum (mediana histórica); 0 quando não há dados suficientes. */
  comum: number;
  menor: number;
  maior: number;
  /** Há quantos dias acompanhamos este produto. */
  dias: number;
  leituras: number;
  historicoFirme: boolean;
  ehMenorHistorico: boolean;
  /** Queda real observada entre sincronizações. */
  quedaObservada: boolean;
  motivos: string[];
  /** Frase curta para UI. */
  resumo: string;
}

export interface NotaParte {
  nome: 'Preço' | 'Confiança' | 'Popularidade' | 'Frescor';
  pontos: number;
  max: number;
  texto: string;
}

export interface NotaOferta {
  nota: number;
  partes: NotaParte[];
}

export interface TrustResult {
  desconto: DescontoInfo;
  nota: NotaOferta;
}

const MS_DIA = 86_400_000;
const MS_HORA = 3_600_000;
const FONTES_OFICIAIS = new Set(['lomadee', 'admitad', 'awin', 'mercadolivre', 'shopee']);

export function toMillisSeguro(valor: unknown): number {
  if (!valor) return 0;
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : 0;
  if (valor instanceof Date) return valor.getTime();
  if (typeof valor === 'string') {
    const p = new Date(valor).getTime();
    return Number.isFinite(p) ? p : 0;
  }
  if (typeof valor === 'object') {
    const o = valor as any;
    if (typeof o.toMillis === 'function') {
      try {
        return o.toMillis();
      } catch {
        return 0;
      }
    }
    if (typeof o.toDate === 'function') {
      try {
        return o.toDate().getTime();
      } catch {
        return 0;
      }
    }
    if (typeof o._seconds === 'number') return o._seconds * 1000;
    if (typeof o.seconds === 'number') return o.seconds * 1000;
  }
  return 0;
}

function arredondar2(v: number): number {
  return Math.round(v * 100) / 100;
}

function pctDe(antigo: number, atual: number): number {
  if (!(antigo > atual) || atual <= 0) return 0;
  return Math.round((1 - atual / antigo) * 100);
}

function formatarReais(v: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v).replace(/\u00a0/g, ' ');
}

export interface ResumoHistorico {
  leituras: number;
  dias: number;
  primeira: number;
  menor: number;
  maior: number;
  comum: number;
  estavel: boolean;
  historicoFirme: boolean;
  maiorAnterior: number;
}

/**
 * Resume o histórico real de preços de uma oferta.
 * `precoHistorico` guarda os pontos de mudança (e o inicial); o preço atual
 * entra na série caso ainda não esteja lá.
 */
export function resumirHistorico(oferta: OfertaTrustInput, agora = Date.now()): ResumoHistorico {
  const pontos: { preco: number; data: number }[] = [];
  for (const entrada of Array.isArray(oferta.precoHistorico) ? oferta.precoHistorico : []) {
    const preco = Number(entrada?.preco) || 0;
    const data = toMillisSeguro(entrada?.data);
    if (preco > 0 && data > 0) pontos.push({ preco, data });
  }
  pontos.sort((a, b) => a.data - b.data);

  const precoAtual = Number(oferta.preco) || 0;
  const dataCriacao = toMillisSeguro(oferta.dataCriacao);
  const ultimo = pontos[pontos.length - 1];
  if (precoAtual > 0) {
    if (!ultimo || ultimo.preco !== precoAtual) {
      const dataAtual = dataCriacao > 0 && dataCriacao <= agora ? dataCriacao : agora;
      pontos.push({ preco: precoAtual, data: Math.max(dataAtual, ultimo?.data || 0) });
    }
  }

  const primeiraVista = toMillisSeguro(oferta.primeiraVistaEm);
  const candidatos = [primeiraVista, pontos[0]?.data || 0, dataCriacao > 0 && dataCriacao <= agora ? dataCriacao : 0]
    .filter((v) => v > 0);
  const primeira = candidatos.length ? Math.min(...candidatos) : 0;
  const dias = primeira > 0 ? Math.max(0, Math.floor((agora - primeira) / MS_DIA)) : 0;

  const precos = pontos.map((p) => p.preco).filter((p) => p > 0).sort((a, b) => a - b);
  const leituras = precos.length;
  if (leituras === 0) {
    return {
      leituras: 0,
      dias,
      primeira,
      menor: 0,
      maior: 0,
      comum: 0,
      estavel: false,
      historicoFirme: false,
      maiorAnterior: 0,
    };
  }

  const meio = Math.floor(leituras / 2);
  const comum = leituras % 2 === 1 ? precos[meio] : (precos[meio - 1] + precos[meio]) / 2;
  const menor = precos[0];
  const maior = precos[leituras - 1];
  const estavel = menor === maior;
  const historicoFirme = dias >= 7 && (leituras >= 3 || estavel);

  // Maior preço observado ANTES do preço atual (indica queda real entre syncs).
  let maiorAnterior = 0;
  if (precoAtual > 0) {
    for (const p of pontos) {
      if (p.preco > precoAtual && p.preco > maiorAnterior) maiorAnterior = p.preco;
    }
  }

  return {
    leituras,
    dias,
    primeira,
    menor,
    maior,
    comum: arredondar2(comum),
    estavel,
    historicoFirme,
    maiorAnterior,
  };
}

export function avaliarDesconto(oferta: OfertaTrustInput, agora = Date.now()): DescontoInfo {
  const preco = Number(oferta.preco) || 0;
  const precoAntigo = Number(oferta.precoAntigo) || 0;
  const anunciado = precoAntigo > preco && preco > 0;
  const h = resumirHistorico(oferta, agora);

  const quedaObservada = preco > 0 && h.maiorAnterior > preco;
  const descontoRealPct = anunciado ? pctDe(precoAntigo, preco) : 0;
  const descontoPct = anunciado
    ? descontoRealPct
    : quedaObservada
      ? pctDe(h.maiorAnterior, preco)
      : 0;
  const abaixoDoComumPct = h.comum > preco && preco > 0 ? Math.max(0, Math.round((1 - preco / h.comum) * 100)) : 0;
  const ehMenorHistorico = preco > 0 && h.menor > 0 && preco <= h.menor;
  const motivos: string[] = [];

  let status: DescontoStatus;
  let resumo: string;

  if (!anunciado && !quedaObservada) {
    status = 'sem_desconto';
    resumo = 'Sem desconto anunciado';
    motivos.push('O preço atual não está acima de nenhum preço anterior conhecido.');
  } else if (quedaObservada) {
    status = 'conferido';
    if (anunciado) {
      motivos.push(
        `Desconto de ${descontoRealPct}% conferido: o preço caiu de ${formatarReais(h.maiorAnterior)} para ${formatarReais(preco)} desde que começamos a acompanhar.`
      );
    } else {
      motivos.push(
        `O preço caiu de ${formatarReais(h.maiorAnterior)} para ${formatarReais(preco)} desde que começamos a acompanhar.`
      );
    }
    resumo = ehMenorHistorico
      ? `Menor preço em ${h.dias || 1} ${(h.dias || 1) === 1 ? 'dia' : 'dias'} de acompanhamento`
      : `Queda real de ${descontoPct}% observada`;
  } else if (h.historicoFirme) {
    if (abaixoDoComumPct >= 5) {
      status = 'conferido';
      resumo = ehMenorHistorico
        ? `Menor preço em ${h.dias} dias (${abaixoDoComumPct}% abaixo do comum)`
        : `${abaixoDoComumPct}% abaixo do preço comum (${formatarReais(h.comum)})`;
      motivos.push(
        `Preço ${abaixoDoComumPct}% abaixo do preço comum dos últimos ${h.dias} dias (${formatarReais(h.comum)}).`
      );
      if (ehMenorHistorico) motivos.push(`É o menor preço registrado (${formatarReais(h.menor)}).`);
    } else {
      status = 'preco_de_sempre';
      resumo = 'Preço de sempre';
      motivos.push(
        `O preço está em ${formatarReais(preco)}, próximo do preço comum dos últimos ${h.dias} dias (${formatarReais(h.comum)}).`
      );
      if (anunciado) {
        motivos.push(`O desconto de ${descontoRealPct}% anunciado pela loja não se confirma no nosso histórico.`);
      }
    }
  } else {
    status = 'informado';
    resumo = anunciado ? `Desconto de ${descontoRealPct}% informado pela loja` : 'Queda de preço recente';
    motivos.push(
      anunciado
        ? `A loja informa desconto de ${descontoRealPct}%. Ainda não temos histórico suficiente para conferir (acompanhamos há ${h.dias} ${h.dias === 1 ? 'dia' : 'dias'}).`
        : `Acompanhamos este produto há ${h.dias} ${h.dias === 1 ? 'dia' : 'dias'}; ainda não há histórico suficiente para classificar o desconto.`
    );
  }

  return {
    status,
    descontoPct,
    abaixoDoComumPct,
    comum: h.comum,
    menor: h.menor,
    maior: h.maior,
    dias: h.dias,
    leituras: h.leituras,
    historicoFirme: h.historicoFirme,
    ehMenorHistorico,
    quedaObservada,
    motivos,
    resumo,
  };
}

export function calcularNota(
  oferta: OfertaTrustInput,
  desconto: DescontoInfo,
  agora = Date.now()
): NotaOferta {
  // Preço (0–40)
  let pontosPreco: number;
  let textoPreco: string;
  if (desconto.status === 'conferido') {
    pontosPreco = Math.min(40, Math.round((Math.min(desconto.descontoPct, 60) / 60) * 32) + (desconto.ehMenorHistorico ? 8 : 0));
    textoPreco = desconto.resumo;
  } else if (desconto.status === 'informado') {
    pontosPreco = Math.min(20, Math.round((Math.min(desconto.descontoPct, 60) / 60) * 20));
    textoPreco = 'Desconto informado, ainda sem histórico para conferir';
  } else if (desconto.status === 'preco_de_sempre') {
    pontosPreco = 6;
    textoPreco = 'Preço de sempre (sem desconto real no histórico)';
  } else {
    pontosPreco = 4;
    textoPreco = 'Sem desconto anunciado';
  }

  // Confiança (0–20)
  const cupomValidadeMs = toMillisSeguro(oferta.cupomValidade);
  const cupomVencido = cupomValidadeMs > 0 && cupomValidadeMs <= agora;
  const cupomAtivo = Boolean(
    oferta.cupom &&
      oferta.cupomStatus !== 'invalido' &&
      oferta.cupomStatus !== 'expirado' &&
      !cupomVencido
  );
  const lojaVerificada = Boolean(oferta.lojaVerificada);
  const origemOficial = FONTES_OFICIAIS.has(String(oferta.origem || '').toLowerCase());
  const pontosConfianca = (lojaVerificada ? 8 : 0) + (origemOficial ? 6 : 0) + (cupomAtivo ? 6 : 0);
  const confiancaItens: string[] = [];
  if (lojaVerificada) confiancaItens.push('loja verificada');
  if (origemOficial) confiancaItens.push('fonte oficial');
  if (cupomAtivo) confiancaItens.push('cupom ativo');
  const textoConfianca = confiancaItens.length ? confiancaItens.join(' · ') : 'Loja ainda não verificada';

  // Popularidade (0–20)
  const likes = Math.max(0, Number(oferta.likesCount) || 0);
  const comentarios = Math.max(0, Number(oferta.comentarios) || 0);
  const pontosPopularidade = Math.min(20, likes * 2 + comentarios * 3);
  const textoPopularidade =
    likes + comentarios > 0
      ? `${likes} ${likes === 1 ? 'curtida' : 'curtidas'} · ${comentarios} ${comentarios === 1 ? 'opinião' : 'opiniões'}`
      : 'Ainda sem curtidas ou opiniões';

  // Frescor (0–15)
  const dataCriacao = toMillisSeguro(oferta.dataCriacao);
  const horas = dataCriacao > 0 ? Math.max(0, (agora - dataCriacao) / MS_HORA) : 0;
  const pontosFrescor = dataCriacao > 0 ? Math.round(15 * Math.max(0, 1 - horas / 72)) : 0;
  const textoFrescor =
    dataCriacao <= 0
      ? 'Data de publicação desconhecida'
      : horas < 1
        ? 'Publicada agora há pouco'
        : horas < 24
          ? `Publicada há ${Math.round(horas)}h`
          : `Publicada há ${Math.floor(horas / 24)} ${Math.floor(horas / 24) === 1 ? 'dia' : 'dias'}`;

  const partes: NotaParte[] = [
    { nome: 'Preço', pontos: pontosPreco, max: 40, texto: textoPreco },
    { nome: 'Confiança', pontos: pontosConfianca, max: 20, texto: textoConfianca },
    { nome: 'Popularidade', pontos: pontosPopularidade, max: 20, texto: textoPopularidade },
    { nome: 'Frescor', pontos: pontosFrescor, max: 15, texto: textoFrescor },
  ];

  const nota = partes.reduce((soma, p) => soma + p.pontos, 0);
  return { nota: Math.max(0, Math.min(100, Math.round(nota))), partes };
}

/** Avalia desconto + nota de uma vez. */
export function avaliarTrust(oferta: OfertaTrustInput, agora = Date.now()): TrustResult {
  const desconto = avaliarDesconto(oferta, agora);
  const nota = calcularNota(oferta, desconto, agora);
  return { desconto, nota };
}

/** Limpa a oferta removendo a referência ao preço atual para uso seguro em fórmulas. */
export function precoValido(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? arredondar2(n) : 0;
}
