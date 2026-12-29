import * as cheerio from 'cheerio';

const ALLOWED_TAGS = new Set([
  'p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li',
  'h1', 'h2', 'h3', 'h4', 'span', 'div', 'blockquote', 'a',
]);

const ALLOWED_ATTRS: Record<string, string[]> = {
  a: ['href', 'title', 'target', 'rel'],
};

/**
 * Sanitiza HTML vindo de feeds de afiliados / admin antes de salvar ou renderizar.
 * Remove scripts, iframes, event handlers e URLs perigosas.
 */
export function sanitizeHtml(input?: string | null): string {
  if (!input) return '';
  const $ = cheerio.load(`<div id="__root">${input}</div>`, null, false);
  const root = $('#__root');

  root.find('script, style, iframe, object, embed, form, input, button, svg, link, meta').remove();

  root.find('*').each((_, el) => {
    const tag = (el as any).tagName?.toLowerCase?.() || '';
    if (!ALLOWED_TAGS.has(tag)) {
      // Mantém o conteúdo dos filhos removendo apenas a tag não permitida
      $(el).replaceWith($(el).contents());
      return;
    }

    const allowed = ALLOWED_ATTRS[tag] || [];
    for (const attr of Object.keys((el as any).attribs || {})) {
      if (!allowed.includes(attr)) $(el).removeAttr(attr);
    }

    if (tag === 'a') {
      const href = ($(el).attr('href') || '').trim();
      if (!/^https?:\/\//i.test(href)) {
        $(el).removeAttr('href');
      } else {
        $(el).attr('target', '_blank');
        $(el).attr('rel', 'noopener noreferrer nofollow');
      }
    }
  });

  return root.html() || '';
}

export function stripHtml(input?: string | null): string {
  if (!input) return '';
  const $ = cheerio.load(input);
  return $.text().replace(/\s+/g, ' ').trim();
}
