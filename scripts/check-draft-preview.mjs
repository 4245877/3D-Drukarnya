// Exercise Astro's actual private preview over HTTP; no browser is required.
import assert from 'node:assert/strict';
import { dev } from 'astro';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { CATEGORIES } from '../src/data/categories.mjs';
import { SITE_ORIGIN, BASE_PATH } from '../src/data/site.config.mjs';
import { buildProductOffer } from '../src/utils/product-offer.mjs';

const root = new URL('../', import.meta.url);
const directory = new URL('src/data/products/', root);
const products = await Promise.all((await readdir(directory)).filter((name) => name.endsWith('.json'))
  .map(async (name) => JSON.parse(await readFile(new URL(name, directory), 'utf8'))));
const drafts = products.filter((product) => product.publicationStatus === 'draft');
// The owner approved these with a guide price only: no Offer, whatever else
// their data says. The rule is theirs alone and does not reach later products.
const guidePriced = new Set(['P40', 'P41', 'P42', 'P43', 'P44', 'P45', 'P46', 'P47', 'P48', 'P49']);
process.env.PUBLIC_CATALOG_PREVIEW_DRAFTS = '1';
const server = await dev({
  root: fileURLToPath(root),
  server: { host: '127.0.0.1', port: 4323 },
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
  for (const product of products) {
    const isDraft = product.publicationStatus === 'draft';
    assert.ok(catalog.includes(`data-product-sku="${product.sku}"`), product.sku);
    assert.equal(sitemap.includes(`products/${product.slug}/`), !isDraft, product.sku);
    const html = await get(`products/${product.slug}/`);
    assert.match(html, /name="robots" content="noindex/);
    // Cards of related products below may be drafts as well: only the page's own parts count.
    const own = html.split('class="product-card"')[0];
    assert.equal(own.includes('Чернетка · продаж ще не відкрито'), isDraft, product.sku);
    const label = isDraft ? 'Орієнтовна ціна' : product.priceType === 'from' ? 'Ціна від' : 'Ціна';
    assert.equal(own.match(/product-page__price-label"[^>]*>\s*([^<]+?)\s*</)?.[1], label, product.sku);
    const price = own.slice(own.indexOf('product-page__price-label')).match(/class="product-price[^"]*"[^>]*>\s*([^<]+?)\s*</)?.[1] ?? '';
    assert.equal(price.replace(/&#?\w+;|\D/g, ''), String(product.price), product.sku);
    assert.equal(html.includes('data-order-cta'), !isDraft, product.sku);
    assert.equal(/<a[^>]*class="[^"]*product-recap__button/.test(html), !isDraft, product.sku);
    assert.equal(/<a[^>]*class="[^"]*product-buybar__button/.test(html), !isDraft, product.sku);
    const ld = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
      .flatMap((match) => JSON.parse(match[1])['@graph'] ?? []);
    const node = ld.find((item) => item['@type'] === 'Product');
    assert.ok(node, product.sku);
    const offer = isDraft || guidePriced.has(product.sku) ? undefined : buildProductOffer(product, { url: '' });
    // Without permission there is no Offer at all, not even an empty one.
    if (offer) assert.deepEqual([node.offers?.['@type'], node.offers?.price], ['Offer', product.price], `${product.sku}: Offer`);
    else assert.equal('offers' in node, false, `${product.sku}: an Offer that must not be there`);
    // Only a finished part's weight is a weight; a slicer's material use is not.
    const weight = product.weightIsMaterialUse ? undefined : product.weightGrams;
    assert.equal(node.weight?.value, weight, product.sku);
    assert.equal(node.additionalProperty?.find(({ name }) => name === 'Вага')?.value, weight, product.sku);
    // The dev server adds attributes to every tag.
    assert.equal(/<dt[^>]*>Вага<\/dt>/.test(html), weight !== undefined, product.sku);
    assert.equal(html.includes('Орієнтовна витрата матеріалу'), Boolean(product.weightIsMaterialUse), product.sku);
    assert.equal(node.image.length, product.images.length, product.sku);
    for (const image of product.images) {
      assert.ok(html.includes(escape(image)), `${product.sku}: missing gallery image ${image}`);
    }
    if (product.images.length > 1) {
      assert.equal([...html.matchAll(/data-gallery-thumb(?:\s|>)/g)].length, product.images.length, product.sku);
    }
    // The photo itself shows a lighter copy; its link keeps the original.
    const main = html.match(/<a[^>]*href="([^"]+)"[^>]*data-gallery-open/);
    assert.ok(main, `${product.sku}: no cover`);
    const expectedCover = product.images[0].startsWith('https:') ? product.images[0] :
      `${SITE_ORIGIN}${BASE_PATH}${product.images[0].replace(/^\/+/, '')}`;
    assert.equal(main[1], escape(expectedCover), `${product.sku}: cover order`);
  }
  for (const category of CATEGORIES) {
    const html = await get(`catalog/${category.slug}/`);
    const items = products.filter((product) => product.category === category.name);
    for (const item of items) assert.ok(html.includes(`products/${item.slug}/`), `${category.slug}: ${item.sku}`);
  }
  console.log(`OK: ${products.length} preview cards and product pages (${drafts.length} draft(s)${drafts.length ? `: ${drafts.map(({ sku }) => sku).join(', ')}` : ''}), ${CATEGORIES.length} categories, prices, Offers, covers, gallery order, sitemap and order buttons.`);
} finally {
  await server.stop();
}
