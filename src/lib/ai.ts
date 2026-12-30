import { getAdminDb } from './firebase-admin';

/**
 * Integração opcional de IA para reescrever títulos de ofertas.
 * Fica desligada por padrão (AI_TITLES_ENABLED=false) e nunca quebra o sync:
 * qualquer erro, timeout ou resposta inválida retorna null e o título limpo
 * por regras é mantido.
 */

const DEFAULT_AI_MAX_PER_RUN = 15;
const DEFAULT_AI_MAX_CALLS_PER_DAY = 200;
const AI_TIMEOUT_MS = 8000;

type ProvedorIA = 'gemini' | 'openai';

interface ConfigIA {
  provedor: ProvedorIA;
  chave: string;
  modelo: string;
}

export function aiTitlesEnabled(): boolean {
  return String(process.env.AI_TITLES_ENABLED || '').trim().toLowerCase() === 'true';
}

export function getAiMaxPerRun(): number {
  const raw = Number(process.env.AI_MAX_PER_RUN);
  if (!Number.isFinite(raw) || raw < 0) return DEFAULT_AI_MAX_PER_RUN;
  return Math.min(Math.floor(raw), 100);
}

export function getAiMaxCallsPerDay(): number {
  const raw = Number(process.env.AI_MAX_CALLS_PER_DAY);
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_AI_MAX_CALLS_PER_DAY;
  return Math.min(Math.floor(raw), 5000);
}

function resolverConfigIA(): ConfigIA | null {
  if (!aiTitlesEnabled()) return null;

  const gemini = (process.env.GEMINI_API_KEY || '').trim();
  const openai = (process.env.OPENAI_API_KEY || '').trim();
  const modeloExplicito = (process.env.AI_MODEL || '').trim();

  const prefereOpenAI = Boolean(modeloExplicito && /^(gpt|o[134]|chatgpt)/i.test(modeloExplicito));
  const prefereGemini = Boolean(modeloExplicito && /^gemini/i.test(modeloExplicito));

  if (prefereOpenAI && openai) {
    return { provedor: 'openai', chave: openai, modelo: modeloExplicito };
  }
  if (prefereGemini && gemini) {
    return { provedor: 'gemini', chave: gemini, modelo: modeloExplicito };
  }
  if (gemini) {
    return { provedor: 'gemini', chave: gemini, modelo: modeloExplicito || 'gemini-2.5-flash' };
  }
  if (openai) {
    return { provedor: 'openai', chave: openai, modelo: modeloExplicito || 'gpt-4o-mini' };
  }
  return null;
}

/** Retorna true quando a IA está ligada e há chave configurada. */
export function aiDisponivel(): boolean {
  return resolverConfigIA() !== null;
}

function diaAtualSaoPaulo(): string {
  try {
    const partes = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const valor = (tipo: string) => partes.find((parte) => parte.type === tipo)?.value || '';
    return `${valor('year')}-${valor('month')}-${valor('day')}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Consome 1 chamada da cota diária (config/aiUsage) de forma atômica.
 * Retorna false se a cota do dia acabou ou se não foi possível ler/gravar.
 */
export async function consumirCotaIA(): Promise<boolean> {
  const limite = getAiMaxCallsPerDay();
  if (limite <= 0) return false;
  const hoje = diaAtualSaoPaulo();

  try {
    const db = getAdminDb();
    const ref = db.collection('config').doc('aiUsage');
    const permitido = await db.runTransaction(async (transacao) => {
      const snap = await transacao.get(ref);
      const dados = snap.exists ? snap.data() || {} : {};
      const usadasHoje = dados.data === hoje ? Number(dados.chamadas) || 0 : 0;
      if (usadasHoje >= limite) return false;
      transacao.set(
        ref,
        {
          data: hoje,
          chamadas: usadasHoje + 1,
          atualizadoEm: new Date(),
        },
        { merge: true }
      );
      return true;
    });
    return permitido === true;
  } catch (error) {
    console.error(
      '[ai] Falha ao consumir cota diária:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    return false;
  }
}

/** Remove emojis, quebras de linha, cercas de markdown e aspas da resposta da IA. */
export function limparRespostaIA(resposta: string): string | null {
  if (typeof resposta !== 'string') return null;
  let texto = resposta
    .replace(/```[a-z]*/gi, ' ')
    .replace(/[\uD800-\uDFFF]/g, '')
    .replace(/[\u2600-\u27BF\uFE0F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  texto = texto.replace(/^(?:t[ií]tulo|title)\s*:\s*/i, '').trim();
  texto = texto.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '').trim();
  texto = texto.replace(/[.;]+$/g, '').trim();

  if (!texto) return null;
  if (/^(desculpe|sorry|n[aã]o\s+posso|como\s+uma\s+ia)/i.test(texto)) return null;
  if (texto.length < 3 || texto.length > 80) return null;
  return texto;
}

function montarPromptTitulo(titulo: string): string {
  return [
    'Você reescreve títulos de ofertas de produtos para um site de promoções no Brasil.',
    'Regras:',
    '- Escreva em português do Brasil, em uma única linha, com no máximo 80 caracteres.',
    '- Mantenha marca, modelo, quantidade, medida (peso/volume) e voltagem exatamente como no título original.',
    '- Não invente informações, acessórios ou características que não estejam no título original.',
    '- Não use emojis, aspas, ponto final, hashtags ou frases de marketing (promoção, frete grátis, oferta).',
    '- Responda apenas com o título reescrito, sem explicações.',
    `Título original: ${titulo}`,
  ].join('\n');
}

async function chamarGemini(config: ConfigIA, prompt: string): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.modelo
  )}:generateContent?key=${encodeURIComponent(config.chave)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 120 },
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!response.ok) {
    console.error(`[ai] Gemini respondeu ${response.status}`);
    return '';
  }
  const data: any = await response.json();
  const texto = data?.candidates?.[0]?.content?.parts
    ?.map((parte: any) => (typeof parte?.text === 'string' ? parte.text : ''))
    .join('');
  return typeof texto === 'string' ? texto : '';
}

async function chamarOpenAI(config: ConfigIA, prompt: string): Promise<string> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.chave}`,
    },
    body: JSON.stringify({
      model: config.modelo,
      temperature: 0.2,
      max_tokens: 120,
      messages: [
        {
          role: 'system',
          content:
            'Você reescreve títulos de ofertas de produtos em português do Brasil. Responda apenas com o título, sem explicações.',
        },
        { role: 'user', content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(AI_TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!response.ok) {
    console.error(`[ai] OpenAI respondeu ${response.status}`);
    return '';
  }
  const data: any = await response.json();
  const texto = data?.choices?.[0]?.message?.content;
  return typeof texto === 'string' ? texto : '';
}

/**
 * Gera um título reescrito por IA (até 80 caracteres) respeitando a cota diária.
 * Retorna null quando a IA está desligada/sem chave, a cota acabou ou houve erro.
 */
export async function gerarTituloIA(titulo: string): Promise<string | null> {
  const tituloBase = String(titulo || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!tituloBase) return null;

  const config = resolverConfigIA();
  if (!config) return null;

  try {
    const temCota = await consumirCotaIA();
    if (!temCota) return null;

    const prompt = montarPromptTitulo(tituloBase);
    const bruto =
      config.provedor === 'gemini'
        ? await chamarGemini(config, prompt)
        : await chamarOpenAI(config, prompt);
    return limparRespostaIA(bruto);
  } catch (error) {
    console.error(
      '[ai] Falha ao gerar título:',
      error instanceof Error ? error.message : 'erro desconhecido'
    );
    return null;
  }
}
