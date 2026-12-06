import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  // La API de la demo no se indexa; las paginas si.
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' } };
}
