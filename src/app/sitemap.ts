import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/site';
import { isFirebaseAdminConfigured, getAdminDb } from '@/lib/firebase-admin';
import { normalizeCategory } from '@/lib/categories';
import { cupomEstaValido, slugLoja } from '@/lib/coupons';
import { estaExpirada } from '@/lib/offer-validity';

export const dynamic = 'force-dynamic';
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getSiteUrl();
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: 'hourly', priority: 1 },
    { url: `${base}/busca`, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${base}/cupons`, changeFrequency: 'hourly', priority: 0.8 },
    { url: `${base}/faq`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${base}/termos`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${base}/privacidade`, changeFrequency: 'yearly', priority: 0.2 },
  ];

  if (!isFirebaseAdminConfigured()) return staticRoutes;

  try {
    const snapshot = await getAdminDb()
      .collection('ofertas')
      .where('dataCriacao', '<=', new Date())
      .orderBy('dataCriacao', 'desc')
      .limit(1000)
      .get();
    const categories = new Set<string>();
    const storeSlugs = new Set<string>();
    const offers: MetadataRoute.Sitemap = [];
    const agora = Date.now();

    snapshot.docs.forEach((doc) => {
      const data = doc.data();
      if (data.ativa === false) return;
      if (estaExpirada(data as any, agora)) return;
      if (data.slug) {
        offers.push({
          url: `${base}/p/${data.slug}`,
          lastModified: data.dataCriacao?.toDate ? data.dataCriacao.toDate() : undefined,
          changeFrequency: 'daily',
          priority: 0.7,
        });
      }
      if (cupomEstaValido(data as any, agora)) {
        const lojaSlug = slugLoja(data.loja);
        if (lojaSlug) storeSlugs.add(lojaSlug);
      }
      categories.add(normalizeCategory(data.categoria).slug);
    });

    const categoryRoutes: MetadataRoute.Sitemap = Array.from(categories).map((slug) => ({
      url: `${base}/categoria/${slug}`,
      changeFrequency: 'daily',
      priority: 0.6,
    }));

    const storeRoutes: MetadataRoute.Sitemap = Array.from(storeSlugs).map((slug) => ({
      url: `${base}/cupons/${slug}`,
      changeFrequency: 'daily',
      priority: 0.5,
    }));

    return [...staticRoutes, ...categoryRoutes, ...storeRoutes, ...offers];
  } catch (error) {
    console.error('Erro ao gerar sitemap:', error);
    return staticRoutes;
  }
}
