// The catalog grows without rewriting the checks, and the checks notice what
// must not happen. Everything runs in throwaway copies of the shop with one new
// product and one draft added under numbers that nobody has taken; the checkout,
// its dist/ and its data stay as they are.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computePriceFromWeight } from '../src/data/pricing.config.mjs';
import { PUBLISHED_PRODUCTS } from './published-products.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const place = await mkdtemp(path.join(tmpdir(), 'tanmek-drafts-'));
const links = [];
const products = 'src/data/products';
const data = (sku) => `${products}/product-${sku.slice(1)}.json`;

const names = await readdir(path.join(root, products));
const texts = await Promise.all(names.map((name) => readFile(path.join(root, products, name), 'utf8')));
const existing = texts.map((text) => JSON.parse(text));
const shared = existing.find(({ sku }) => sku === 'P40').images[0];

// The next numbers whose article, file, address and title are all free.
const taken = new Set([...names, ...Object.keys(PUBLISHED_PRODUCTS), ...Object.values(PUBLISHED_PRODUCTS),
  ...existing.flatMap(({ sku, slug, title }) => [sku, slug, title.toLowerCase()])]);
let number = 1;
function example(slug, title) {
  for (; ; number++) {
    const own = { sku: `P${number}`, slug: `${slug}-${number}`, title: `${title} ${number}`, shortDescription: `${title} ${number}, лише в тимчасовій копії каталогу.` };
    if ([own.sku, path.basename(data(own.sku)), own.slug, own.title.toLowerCase()].some((name) => taken.has(name))) continue;
    number++;
    return own;
  }
}
const added = {
  ...example('perevirka-novyi-tovar', 'Перевірка: новий товар'),
  description: 'Опис товару для перевірки.',
  // Dear enough to stand among the eight products of the first screen.
  merchandisingPriority: 365, featured: true, familyId: 'perevirka', publicationStatus: 'published',
  commercialRightsStatus: 'approved', photoRightsStatus: 'approved',
  weightGrams: 100, weightIsMaterialUse: true, price: computePriceFromWeight(100), priceType: 'exact',
  category: 'Аксесуари для стійок', material: 'PETG',
  images: [`https://media.printables.com/media/prints/${990000 + number}/images/1_new/front.jpg`],
};
const draft = {
  ...example('perevirka-chernetka', 'Перевірка: чернетка'),
  description: 'Опис чернетки для перевірки.',
  merchandisingPriority: 366, featured: true, familyId: 'perevirka', publicationStatus: 'draft', draftReasons: ['Ще не зважено.'],
  commercialRightsStatus: 'review_required', photoRightsStatus: 'review_required',
  price: 300, priceType: 'from', publishOffer: false, category: 'Аксесуари для стійок', material: 'PETG',
  // Two photos of its own and one that a product on sale shows as well.
  images: [`https://media.printables.com/media/prints/${990000 + number}/images/2_own/secret.jpg`, shared,
    `https://makerworld.bblmw.com/makerworld/model/${990000 + number}/design/secret.jpg?x-oss-process=image/resize,w_1000/format,webp`],
};

// What every copy holds, counted here by the files and their own words rather
// than by the selection that the site and its checks share.
const total = names.length + 2;
const hidden = texts.filter((text) => /"publicationStatus"\s*:\s*"draft"/.test(text)).length + 1;
const kept = new RegExp(`\\(${total - hidden} products on sale, ${hidden} draft\\(s\\) kept private: (?:P\\d+, )*${draft.sku}\\b`);
const previewed = new RegExp(`${total} preview cards and product pages \\(${hidden} draft\\(s\\): (?:P\\d+, )*${draft.sku}\\b`);
const leaked = (where) => new RegExp(`draft ${draft.sku} leaked into ${where}`);

/** A copy of the shop with both of them; a defect changes one of its files. */
async function shop(name, { file, change } = {}) {
  const dir = path.join(place, name);
  // public/ is copied as well: written through a link, a file would get into the shop.
  for (const part of ['src', 'scripts', 'tests', 'public', 'astro.config.mjs', 'package.json', 'tsconfig.json']) {
    await cp(path.join(root, part), path.join(dir, part), { recursive: true });
  }
  const link = async (part) => {
    await symlink(path.join(root, part), path.join(dir, part), 'junction');
    links.push(path.join(dir, part));
  };
  // A folder of its own, so that nothing is written into the real one.
  await mkdir(path.join(dir, 'node_modules'));
  for (const entry of await readdir(path.join(root, 'node_modules'), { withFileTypes: true })) {
    if (!entry.isFile() && !['.astro', '.vite', '.cache'].includes(entry.name)) await link(path.join('node_modules', entry.name));
  }
  // Never over a record that is already there.
  for (const item of [added, draft]) await writeFile(path.join(dir, data(item.sku)), JSON.stringify(item, null, 2), { flag: 'wx' });
  if (file) await breakFile(dir, file, change);
  return dir;
}

async function breakFile(dir, file, change) {
  const target = path.join(dir, file);
  if (!change) return unlink(target);
  const before = await readFile(target, 'utf8'), after = change(before);
  assert.notEqual(after, before, `${file}: the defect changed nothing`);
  await writeFile(target, after);
}

function run(dir, args, preview) {
  const env = { ...process.env, PUBLIC_CATALOG_PREVIEW_DRAFTS: '1', NO_COLOR: '1' };
  delete env.FORCE_COLOR;
  if (!preview) delete env.PUBLIC_CATALOG_PREVIEW_DRAFTS;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: dir, env, timeout: 120000 });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => { output += text; });
    child.on('error', reject).on('close', (status) => resolve({ status, output }));
  });
}
const build = (dir, preview) => run(dir, ['node_modules/astro/bin/astro.mjs', 'build'], preview);
const check = (dir) => run(dir, ['scripts/check-build.mjs']);
const tests = (dir, file) => run(dir, ['--test', '--test-reporter=tap', `tests/${file}.test.mjs`]);
async function passes(result, label, expected) {
  const { status, output } = await result;
  assert.equal(status, 0, `${label} failed:\n${output.slice(-4000)}`);
  if (expected) assert.match(output, expected, label);
}
const edit = (fields) => (text) => JSON.stringify({ ...JSON.parse(text), ...fields }, null, 2);
const protect = (slug) => (text) => text.replace('export const PUBLISHED_PRODUCTS = {', `$&\n  ${added.sku}: '${slug}',`);
const addresses = 'scripts/published-products.mjs';

/** Waits for every job even when one fails: the copies are removed only after all of them. */
async function together(...jobs) {
  const failed = (await Promise.allSettled(jobs)).find(({ status }) => status === 'rejected');
  if (failed) throw failed.reason;
}

const missed = [];
async function detects(name, act, ...expected) {
  const { status, output } = await act();
  const silent = expected.filter((message) => !message.test(output));
  if (status !== 0 && silent.length === 0) console.log(`DETECTED: ${name}`);
  else { missed.push(name); console.error(`MISSED: ${name} (exit ${status}, no ${silent.join(', ')})\n${output.slice(-4000)}`); }
}

try {
  // Growth itself: one copy per job, because each build owns its dist/.
  const [grown, plain, seen] = [await shop('grown'), await shop('plain'), await shop('seen')];
  await together(
    (async () => {
      await passes(run(grown, ['scripts/validate-data.mjs']), 'validate:data', new RegExp(`OK: ${total} product file`));
      await passes(run(grown, ['scripts/recalculate-prices.mjs', '--check']), 'prices:check');
      // Includes a production build with the preview switch inherited.
      await passes(run(grown, ['--test', 'tests/*.test.mjs']), 'npm test');
      await passes(check(grown), 'check:build after a build with the preview switch', kept);
      const page = await readFile(path.join(grown, 'dist/products', added.slug, 'index.html'), 'utf8');
      const offer = JSON.parse(page.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'].find((node) => node['@type'] === 'Product').offers;
      assert.deepEqual([offer['@type'], offer.price], ['Offer', added.price]);
      console.log(`OK: a new product (${added.sku}) and a draft (${draft.sku}) pass every check without a change to them`);
      // Its address may be protected later; the rules of the first 53 stay theirs.
      await breakFile(grown, addresses, protect(added.slug));
      await passes(tests(grown, 'product-data'), 'the data with one more protected address');
      await passes(check(grown), 'check:build with one more protected address', kept);
      console.log('OK: a new protected address leaves the rules of P1–P53 alone');
    })(),
    (async () => {
      await passes(build(plain), 'astro build');
      await passes(check(plain), 'check:build', kept);
      const pages = await readdir(path.join(plain, 'dist/products'));
      assert.equal(pages.length, total - hidden);
      assert.deepEqual([pages.includes(added.slug), pages.includes(draft.slug)], [true, false]);
      console.log('OK: an ordinary production build keeps the draft private');
      // The published files alone: nothing but a photo, a number or a name.
      const { photoSources } = await import('../src/utils/photo-sources.mjs');
      const guide = 'dist/guides/homelab-starter-rack/index.html';
      for (const [name, file, piece, message] of [
        ['a light copy of its photo on a guide', guide, `<img src="${photoSources(draft.images[0]).frame.large}" alt="">`, leaked('guides/.*photo .*/thumbs/inside/1920x1440')],
        ['its photo in structured data', 'dist/catalog/index.html', `<script type="application/json">{"image":"${draft.images[2]}"}</script>`, leaked('catalog/.*photo https://makerworld')],
        ['its address in the sitemap', 'dist/sitemap.xml', `<!-- https://example.com/products/${draft.slug}/ -->`, leaked('sitemap\\.xml: address')],
        ['its article number in the catalog', 'dist/index.html', `<i data-product-sku="${draft.sku}"></i>`, leaked('index\\.html: article number')],
        ['its name in indented structured data', 'dist/sla/index.html', `<script type="application/ld+json">${JSON.stringify({ name: draft.title }, null, 2)}</script>`, leaked('sla/index\\.html: name')],
      ]) {
        const before = await readFile(path.join(plain, file), 'utf8');
        await writeFile(path.join(plain, file), before + piece);
        await detects(`draft leak: ${name}`, () => check(plain), message);
        await writeFile(path.join(plain, file), before);
      }
      await passes(check(plain), 'the restored build', kept);
    })(),
    passes(run(seen, ['scripts/check-draft-preview.mjs'], true), 'the private preview', previewed)
      .then(() => console.log('OK: the private preview shows the draft, marked, without an Offer or an order')),
  );

  await together(
    (async () => {
      const dir = await shop('switch', { file: 'src/utils/draft-preview.ts', change: (text) => text.replace('import.meta.env.DEV &&', '') });
      await passes(build(dir, true), 'astro build');
      await detects('draft leak: production obeys the preview switch', () => check(dir), leaked('products/'), leaked('index\\.html'));
    })(),
    (async () => {
      const dir = await shop('selection', { file: 'src/data/publication.mjs', change: (text) => text.replace("return product.publicationStatus !== 'draft';", 'return true;') });
      await passes(build(dir), 'astro build');
      await detects('draft leak: drafts are selected for sale', () => check(dir), leaked('sitemap\\.xml'));
    })(),
    (async () => {
      const dir = await shop('hidden', { file: data('P17'), change: edit({ publicationStatus: 'draft', draftReasons: ['Перевірка.'], publishOffer: false, availability: 'unconfirmed', orderUrl: undefined }) });
      await passes(build(dir), 'astro build');
      await detects('P17 is hidden: the build', () => check(dir), /the published page of P17 is gone/, /P17 left the sitemap/);
      await detects('P17 is hidden: the data', () => tests(dir, 'product-data'), /P17: the published product became a draft/);
    })(),
    (async () => {
      const dir = await shop('offer', { file: 'src/pages/products/[slug].astro', change: (text) => text.replace(/^(\s*)offers,/m, '$1offers: offers ?? {},') });
      await detects('an empty Offer stands where none is allowed', () => run(dir, ['scripts/check-draft-preview.mjs'], true), /P\d+: an Offer that must not be there/);
    })(),
    (async () => {
      for (const [name, defect, file, message] of [
        ['P53 is removed', { file: data('P53') }, 'product-data', /P53: the published product is gone/],
        ['the address of P50 changes', { file: data('P50'), change: edit({ slug: 'nova-adresa' }) }, 'product-data', /P50: published product slug changed/],
        ['P3 falls behind in the catalog', { file: data('P3'), change: edit({ merchandisingPriority: 5 }) }, 'product-data', /not ok .* - merchandising priorities/],
        ['a new product offers a model without permission', { file: data(added.sku), change: edit({ commercialRightsStatus: 'permission_required' }) }, 'product-offer', /not ok .* - no further product publishes an Offer/],
        ['a new price ignores the policy', { file: data(added.sku), change: edit({ price: added.price + 1 }) }, 'product-data', /not ok .* - every calculated price/],
        ['the address of P20 loses its protection', { file: addresses, change: (text) => text.replace(/^  P20: .*$/m, '') }, 'product-data', /P20: its address is no longer protected/],
        ['a later protected address changes', { file: addresses, change: protect(`${added.slug}-old`) }, 'product-data', new RegExp(`${added.sku}: published product slug changed`)],
      ]) {
        const dir = await shop(name.replaceAll(' ', '-'), defect);
        await detects(name, () => tests(dir, file), message);
      }
    })(),
  );
  assert.deepEqual(missed, [], 'some defects went unnoticed');
  console.log('OK: every defect was noticed. Checkout untouched.');
} finally {
  // Links first and by themselves: nothing may be deleted through them.
  for (const link of links) await unlink(link);
  await rm(place, { recursive: true, force: true });
}
