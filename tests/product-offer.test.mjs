import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { buildProductOffer } from '../src/utils/product-offer.mjs';

const options = {url: 'https://example.com/product/', name: 'Base version', description: 'Printed parts only'};
test('a measured, documented base configuration has its own exact Offer', () => {
  const offer = buildProductOffer({price: 198, priceType: 'from', weightGrams: 79, priceNote: 'Base panel', availability: 'made_to_order'}, options);
  assert.equal(offer['@type'], 'Offer');
  assert.equal(offer.price, 198);
  assert.equal(offer.description, options.description);
  assert.equal(offer.availability, undefined, 'custom manufacturing must not be marked as stock');
  assert.equal(offer.priceValidUntil, undefined, 'build time is not a commercial expiry date');
  assert.equal(offer.lowPrice, undefined, 'variants must not be modelled as AggregateOffer');
});
test('provisional starting prices and disabled offers are not exact structured prices', () => {
  assert.equal(buildProductOffer({price: 500, priceType: 'from'}, options), undefined);
  assert.equal(buildProductOffer({price: 500, priceType: 'from', weightGrams: 200}, options), undefined);
  assert.equal(buildProductOffer({price: 500, publishOffer: false}, options), undefined);
});
test('exact prices retain confirmed stock status and never invent an expiry', () => {
  const offer = buildProductOffer({price: 500, priceType: 'exact', availability: 'in_stock'}, options);
  assert.equal(offer.price, 500);
  assert.equal(offer.availability, 'https://schema.org/InStock');
  assert.equal(offer.priceValidUntil, undefined);
});
test('no further product publishes an Offer while its commercial permission is unconfirmed', async () => {
  // These already had one when the permissions were reviewed and await the
  // owner's decision; being listed proves no permission. The list may shrink,
  // never grow.
  const awaitingDecision = [
    // review_required, which is also what a missing status means
    'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P11', 'P12', 'P13', 'P15',
    // permission_required
    'P17', 'P18', 'P19', 'P20', 'P24', 'P25', 'P27', 'P30', 'P31', 'P33', 'P34', 'P38',
  ];
  const directory = new URL('../src/data/products/', import.meta.url);
  for (const name of await readdir(directory)) {
    const product = JSON.parse(await readFile(new URL(name, directory), 'utf8'));
    if (['approved', 'attribution_required'].includes(product.commercialRightsStatus)) continue;
    if (buildProductOffer(product, options)) assert.ok(awaitingDecision.includes(product.sku), product.sku);
  }
});
