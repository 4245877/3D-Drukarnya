// Exercise Astro's actual private preview over HTTP; no browser is required.
import assert from 'node:assert/strict';
import { dev } from 'astro';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../src/data/categories.mjs';
import { SITE_ORIGIN, BASE_PATH } from '../src/data/site.config.mjs';

const root = new URL('../', import.meta.url);
const directory = new URL('src/data/products/', root);
const products = await Promise.all((await readdir(directory)).filter((name) => name.endsWith('.json'))
  .map(async (name) => JSON.parse(await readFile(new URL(name, directory), 'utf8'))));
const drafts = products.filter((product) => product.publicationStatus === 'draft');
const additions = products.filter((product) => Number(product.sku.slice(1)) >= 40);
process.env.PUBLIC_CATALOG_PREVIEW_DRAFTS = '1';
const server = await dev({
  root: fileURLToPath(root),
  server: { host: '127.0.0.1', port: 4323 },
  vite: { server: { strictPort: true } },
});
const base = `http://127.0.0.1:${server.address.port}${BASE_PATH}`;
const get = async (path = '') => {
  const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, path);
  return response.text();
};
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

try {
  const catalog = await get();
  assert.equal([...catalog.matchAll(/data-product-sku="P\d+"/g)].length, products.length);
  assert.match(catalog, /name="robots" content="noindex/);
  const sitemap = await get('sitemap.xml');
  for (const product of additions) {
    const draft = product;
    const isDraft = product.publicationStatus === 'draft';
    assert.ok(catalog.includes(`data-product-sku="${product.sku}"`), product.sku);
    assert.equal(sitemap.includes(`products/${product.slug}/`), !isDraft, product.sku);
    const html = await get(`products/${product.slug}/`);
    assert.match(html, /name="robots" content="noindex/);
    assert.equal(html.includes('Чернетка · продаж ще не відкрито'), isDraft, product.sku);
    assert.ok(html.includes(isDraft ? 'Орієнтовна ціна' : 'Ціна від'), product.sku);
    assert.equal(html.includes('data-order-cta'), !isDraft, product.sku);
    assert.equal(/<a[^>]*class="[^"]*product-recap__button/.test(html), !isDraft, product.sku);
    assert.equal(/<a[^>]*class="[^"]*product-buybar__button/.test(html), !isDraft, product.sku);
    const ld = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .flatMap((match) => JSON.parse(match[1])['@graph'] ?? []);
    const node = ld.find((item) => item['@type'] === 'Product');
    assert.ok(node, draft.sku);
    assert.equal(node.offers, undefined, draft.sku);
    // Only a finished part's weight is a weight; a slicer's material use is not.
    const weight = draft.weightIsMaterialUse ? undefined : draft.weightGrams;
    assert.equal(node.weight?.value, weight, draft.sku);
    assert.equal(node.additionalProperty?.find(({ name }) => name === 'Вага')?.value, weight, draft.sku);
    assert.equal(html.includes('<dt>Вага</dt>'), weight !== undefined, draft.sku);
    assert.equal(html.includes('Орієнтовна витрата матеріалу'), Boolean(draft.weightIsMaterialUse), draft.sku);
    assert.equal(node.image.length, draft.images.length, draft.sku);
    for (const image of draft.images) {
      assert.ok(html.includes(escape(image)), `${draft.sku}: missing gallery image ${image}`);
    }
    if (draft.images.length > 1) {
      assert.equal([...html.matchAll(/data-gallery-thumb(?:\s|>)/g)].length, draft.images.length, draft.sku);
    }
    // The photo itself shows a lighter copy; its link keeps the original.
    const main = html.match(/<a[^>]*href="([^"]+)"[^>]*data-gallery-open/);
    assert.ok(main, `${draft.sku}: no cover`);
    const expectedCover = draft.images[0].startsWith('https:') ? draft.images[0] :
      `${SITE_ORIGIN}${BASE_PATH}${draft.images[0].replace(/^\/+/, '')}`;
    assert.equal(main[1], escape(expectedCover), `${draft.sku}: cover order`);
  }
  for (const category of CATEGORIES) {
    const html = await get(`catalog/${category.slug}/`);
    const items = products.filter((product) => product.category === category.name);
    for (const item of items) assert.ok(html.includes(`products/${item.slug}/`), `${category.slug}: ${item.sku}`);
  }
  console.log(`OK: ${products.length} preview cards, ${additions.length} new product pages (${drafts.length} drafts), four categories, covers, gallery order, sitemap and order buttons.`);
} finally {
  await server.stop();
}
