import type {PortfolioData} from './portfolioConfig.ts';

export interface PortfolioSocialMeta {
  siteName: string;
  title: string;
  description: string;
  canonicalUrl: string;
  imageUrl: string | null;
  categories: string[];
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {}
  return '';
}

export function buildPortfolioSocialMeta(
  portfolio: PortfolioData,
  baseUrl = '',
): PortfolioSocialMeta {
  const {fields, works} = portfolio;
  const siteName = fields.logo.trim() || 'Vante';
  const headline = [fields.l1, fields.l2]
    .map(s => s.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ');

  const title = headline ? `${siteName} — ${headline}` : siteName;

  const botp = fields.botp.replace(/\s+/g, ' ').trim();
  const cap = fields.cap.replace(/\s+/g, ' ').trim();
  let description = botp || cap || 'Interactive 3D motion portfolio.';
  if (botp && cap && botp.length < 90 && !botp.toLowerCase().includes(cap.toLowerCase())) {
    description = `${cap} ${botp}`;
  }
  if (description.length > 165) {
    description = `${description.slice(0, 162).trimEnd()}...`;
  }

  const cleanBase = normalizeBaseUrl(baseUrl);
  const canonicalUrl = cleanBase ? `${cleanBase}/` : '';

  const firstImageWork = works.find(w => w.kind === 'image' && Boolean(w.src));
  let imageUrl: string | null = null;
  if (firstImageWork) {
    if (/^https?:\/\//i.test(firstImageWork.src)) {
      imageUrl = firstImageWork.src;
    } else if (firstImageWork.src.startsWith('/') && cleanBase) {
      imageUrl = `${cleanBase}${firstImageWork.src}`;
    } else if (firstImageWork.src.startsWith('/')) {
      imageUrl = firstImageWork.src;
    }
  }

  const categories = [fields.cat1, fields.cat2, fields.cat3, fields.cat4]
    .map(c => c.trim())
    .filter(Boolean);

  return {
    siteName,
    title,
    description,
    canonicalUrl,
    imageUrl,
    categories,
  };
}

export function renderSocialMetaHtml(meta: PortfolioSocialMeta): string {
  const lines: string[] = [
    `<title>${escapeHtmlAttr(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(meta.description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(meta.siteName)}" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(meta.description)}" />`,
  ];

  if (meta.canonicalUrl) {
    lines.push(`<meta property="og:url" content="${escapeHtmlAttr(meta.canonicalUrl)}" />`);
    lines.push(`<link rel="canonical" href="${escapeHtmlAttr(meta.canonicalUrl)}" />`);
  }
  if (meta.imageUrl) {
    lines.push(`<meta property="og:image" content="${escapeHtmlAttr(meta.imageUrl)}" />`);
  }

  lines.push(`<meta name="twitter:card" content="summary_large_image" />`);
  lines.push(`<meta name="twitter:title" content="${escapeHtmlAttr(meta.title)}" />`);
  lines.push(`<meta name="twitter:description" content="${escapeHtmlAttr(meta.description)}" />`);
  if (meta.imageUrl) {
    lines.push(`<meta name="twitter:image" content="${escapeHtmlAttr(meta.imageUrl)}" />`);
  }

  return lines.join('\n');
}

export function buildStructuredDataJson(meta: PortfolioSocialMeta): string {
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: meta.siteName,
    headline: meta.title,
    description: meta.description,
  };
  if (meta.canonicalUrl) data.url = meta.canonicalUrl;
  if (meta.imageUrl) data.image = meta.imageUrl;
  if (meta.categories.length) data.keywords = meta.categories.join(', ');
  return JSON.stringify(data, null, 2).replace(/</g, '\\u003c');
}

export function injectMetaIntoHtml(html: string, meta: PortfolioSocialMeta): string {
  const tags = [
    renderSocialMetaHtml(meta),
    `<script type="application/ld+json">${buildStructuredDataJson(meta)}</script>`,
  ].join('\n    ');

  let output = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');

  output = output.replace(/<\/head>/i, `    ${tags}\n  </head>`);
  return output;
}
