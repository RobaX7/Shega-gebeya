import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

function loadEnv() {
  try {
    const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  } catch { /* no .env */ }
}
loadEnv();

const SITE = 'https://melaseek.com';

function slugify(s) {
  const out = String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return out || 'product';
}
function productSlug(p) { return (p.slug && String(p.slug).trim()) ? String(p.slug).trim() : `${slugify(p.name || 'product')}-${p.id}`; }

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const template = readFileSync(resolve(process.cwd(), 'dist', 'index.html'), 'utf8');

// Extract the asset tags (css/js) from the built index.html so prerendered
// pages load the same bundle.
const assetTags = [];
const linkRe = /<link[^>]*>/g;
const scriptRe = /<script[^>]*src=[^>]*><\/script>/g;
for (const m of template.matchAll(linkRe)) {
  if (/rel="stylesheet"|rel="modulepreload"|rel="icon"|rel="manifest"|rel="apple-touch-icon"/.test(m[0])) assetTags.push(m[0]);
}
for (const m of template.matchAll(scriptRe)) assetTags.push(m[0]);

function buildPage({ title, description, canonical, robots, ogImage, jsonLd, body }) {
  const tags = assetTags.join('\n    ');
  const ld = jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : '';
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="${esc(robots || 'index, follow')}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="MelaSeek" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${esc(ogImage || SITE + '/logo.png')}" />
    <meta property="og:locale" content="en_US" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${esc(ogImage || SITE + '/logo.png')}" />
    <meta name="theme-color" content="rgb(246, 245, 242)" />
    ${tags}
    ${ld}
  </head>
  <body class="bg-canvas text-fg antialiased overscroll-none">
    <div id="root"><div class="prerender-fallback" style="position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0">${body || ''}</div></div>
  </body>
</html>
`;
}

function writeFile(route, html) {
  const p = resolve(process.cwd(), 'dist', route, 'index.html');
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, html);
}

async function fetchProducts() {
  const URL_BASE = process.env.VITE_SUPABASE_URL;
  const ANON = process.env.VITE_SUPABASE_ANON_KEY;
  if (!URL_BASE || !ANON) { console.warn('[prerender] missing env'); return []; }
  const out = [];
  let offset = 0;
  const limit = 1000;
  while (true) {
    const u = `${URL_BASE}/rest/v1/products?select=id,name,slug,description,price,thumbnail,images,category_id,approval_status,is_active,is_listed&is_active=eq.true&is_listed=eq.true&approval_status=eq.approved&limit=${limit}&offset=${offset}`;
    const res = await fetch(u, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
    if (!res.ok) { console.warn('[prerender] fetch failed', res.status); break; }
    const rows = await res.json();
    for (const r of rows) out.push(r);
    if (rows.length < limit) break;
    offset += limit;
  }
  return out;
}

async function main() {
  const products = await fetchProducts();

  // Static public pages
  const orgJsonLd = { '@context': 'https://schema.org', '@graph': [{ '@type': 'Organization', '@id': SITE + '/#organization', name: 'MelaSeek', url: SITE + '/', description: 'A global digital marketplace for AI products, game top-ups and digital services.', logo: SITE + '/icons/favicon-512.png' }, { '@type': 'WebSite', '@id': SITE + '/#website', name: 'MelaSeek', url: SITE + '/', publisher: { '@id': SITE + '/#organization' }, inLanguage: 'en' }] };
  const staticPages = [
    { route: '', title: 'MelaSeek | Global Digital Marketplace', description: 'Discover MelaSeek, a global digital marketplace for AI products, game top-ups, digital services and more. Buy worldwide, pay with your wallet.', canonical: SITE + '/', robots: 'index, follow', jsonLd: orgJsonLd, body: '<main><h1>MelaSeek | Global Digital Marketplace</h1><p>Discover AI products, game top-ups and digital services. Buy worldwide, pay with your wallet.</p></main>' },
    { route: 'categories', title: 'Browse Categories | MelaSeek', description: 'Browse all product categories on MelaSeek, the global digital marketplace.', canonical: SITE + '/categories', robots: 'index, follow', body: '<main><h1>Browse categories</h1></main>' },
    { route: 'hot-deals', title: 'Hot Deals | MelaSeek', description: 'Hot deals and discounted digital products on MelaSeek, the global digital marketplace.', canonical: SITE + '/hot-deals', robots: 'index, follow', body: '<main><h1>Hot deals</h1></main>' },
    { route: 'about', title: 'About MelaSeek | Global Digital Marketplace', description: 'MelaSeek is a global digital marketplace for AI products, game top-ups and digital services. Pay your way, shop worldwide.', canonical: SITE + '/about', robots: 'index, follow', body: '<main><h1>About MelaSeek</h1></main>' },
    { route: 'privacy', title: 'Privacy Policy | MelaSeek', description: 'Privacy policy for MelaSeek, the global digital marketplace.', canonical: SITE + '/privacy', robots: 'index, follow', body: '<main><h1>Privacy policy</h1></main>' },
    { route: 'terms', title: 'Terms of Service | MelaSeek', description: 'Terms of service for MelaSeek, the global digital marketplace.', canonical: SITE + '/terms', robots: 'index, follow', body: '<main><h1>Terms of service</h1></main>' },
  ];
  for (const p of staticPages) {
    const html = buildPage({ title: p.title, description: p.description, canonical: p.canonical, robots: p.robots, jsonLd: p.jsonLd, body: p.body });
    if (p.route === '') writeFileSync(resolve(process.cwd(), 'dist', 'index.html'), html);
    else writeFile(p.route, html);
  }

  // Product pages
  const orgLd = { '@context': 'https://schema.org', '@type': 'Organization', name: 'MelaSeek', url: SITE + '/' };
  for (const prod of products) {
    const slug = productSlug(prod);
    const img = prod.thumbnail && prod.thumbnail.startsWith('http') ? prod.thumbnail : (Array.isArray(prod.images) ? prod.images.find((x) => x && x.startsWith('http')) : undefined);
    const desc = (prod.description || '').slice(0, 160) || 'Buy digital products on MelaSeek, the global digital marketplace.';
    const title = `${prod.name} | MelaSeek`;
    const canonical = `${SITE}/product/${slug}`;
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: prod.name,
      description: prod.description || undefined,
      image: img || undefined,
      sku: prod.sku || undefined,
      brand: prod.brand ? { '@type': 'Brand', name: prod.brand } : undefined,
      offers: {
        '@type': 'Offer',
        price: prod.price,
        priceCurrency: 'ETB',
        availability: (prod.stock || 0) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        url: canonical,
      },
    };
    const body = `<main><h1>${esc(prod.name)}</h1><p>${esc(desc)}</p><p>Price: ${esc(prod.price)} ETB</p></main>`;
    const html = buildPage({ title, description: desc, canonical, robots: 'index, follow', ogImage: img, jsonLd, body });
    writeFile(`product/${slug}`, html);
  }

  // 301 redirects from old product URL formats to the clean slug URL.
  const redirectLines = [];
  for (const prod of products) {
    const slug = productSlug(prod);
    const clean = `/product/${slug}`;
    const oldId = `/product/${prod.id}`;
    if (oldId !== clean) redirectLines.push(`${oldId} ${clean} 301`);
    const legacy = `/product/${slugify(prod.name || 'product')}-${prod.id}`;
    if (legacy !== clean && legacy !== oldId) redirectLines.push(`${legacy} ${clean} 301`);
  }
  writeFileSync(resolve(process.cwd(), 'dist', '_redirects'), redirectLines.join('\n') + (redirectLines.length ? '\n' : ''));
  console.log(`[prerender] wrote ${staticPages.length} static pages, ${products.length} product pages and ${redirectLines.length} redirects`);
}

main().catch((e) => { console.warn('[prerender] failed:', e?.message || e); process.exit(0); });
