export function slugify(text: string): string {
  return String(text)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^\w-]+/g, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function generateSlug(text: string): string {
  return slugify(text) || 'oferta';
}

/**
 * Gera um slug único combinando o título com um sufixo curto e estável.
 * Evita colisões entre produtos de fontes diferentes com o mesmo nome.
 */
export function buildUniqueSlug(text: string, seed?: string): string {
  const base = generateSlug(text).slice(0, 80);
  const suffix = seed ? slugify(seed).slice(-40) : Math.floor(Math.random() * 100000).toString(36);
  return `${base}-${suffix}`;
}
