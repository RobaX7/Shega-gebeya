import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Load .env manually (no dotenv dependency).
function loadEnv() {
  try {
    const raw = readFileSync(resolve(process.cwd(), '.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const key = m[1];
      let val = m[2];
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) process.env[key] = val;
    }
  } catch {
    // no .env; rely on process env
  }
}
loadEnv();

const URL_BASE = process.env.VITE_SUPABASE_URL;
const ANON = process.env.VITE_SUPABASE_ANON_KEY;

function slugify(s) {
  const out = String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  return out || 'product';
}
function productSlug(p) {
  return (p.slug && String(p.slug).trim()) ? String(p.slug).trim() : `${slugify(p.name || 'product')}-${p.id}`;
}

const STATIC = [
  { loc: 'https://melaseek.com/', changefreq: 'daily', priority: '1.0' },
  { loc: 'https://melaseek.com/hot-deals', changefreq: 'daily', priority: '0.8' },
  { loc: 'https://melaseek.com/categories', changefreq: 'weekly', priority: '0.8' },
  { loc: 'https://melaseek.com/about', changefreq: 'monthly', priority: '0.6' },
  { loc: 'https://melaseek.com/privacy', changefreq: 'yearly', priority: '0.3' },
  { loc: 'https://melaseek.com/terms', changefreq: 'yearly', priority: '0.3' },
];

async function fetchProducts() {
  if (!URL_BASE || !ANON) {
    console.warn('[sitemap] Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY; skipping product URLs.');
    return [];
  }
  const out = [];
  let offset = 0;
  const limit = 1000;
  while (true) {
    const u = `${URL_BASE}/rest/v1/products?select=id,name,slug,updated_at&is_active=eq.true&is_listed=eq.true&approval_status=eq.approved&limit=${limit}&offset=${offset}`;
    const res = await fetch(u, {
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}` },
    });
    if (!res.ok) {
      console.warn('[sitemap] Supabase request failed:', res.status, await res.text());
      return out;
    }
    const rows = await res.json();
    for (const r of rows) out.push(r);
    if (rows.length < limit) break;
    offset += limit;
  }
  return out;
}

async function main() {
  const products = await fetchProducts();
  const urls = [...STATIC];
  for (const p of products) {
    const lastmod = p.updated_at ? `<lastmod>${new Date(p.updated_at).toISOString().slice(0, 10)}</lastmod>` : '';
    urls.push({
      loc: `https://melaseek.com/product/${productSlug(p)}`,
      changefreq: 'weekly',
      priority: '0.7',
      extra: lastmod,
    });
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url>\n    <loc>${u.loc}</loc>${u.extra ? `\n    ${u.extra}` : ''}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`)
    .join('\n')}\n</urlset>\n`;
  writeFileSync(resolve(process.cwd(), 'public', 'sitemap.xml'), xml);
  console.log(`[sitemap] Wrote ${urls.length} URLs (${products.length} products).`);
}

main().catch((e) => {
  console.warn('[sitemap] Failed:', e?.message || e);
  process.exit(0);
});