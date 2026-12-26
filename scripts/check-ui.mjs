// Browser QA. playwright-core, a development dependency, drives the Edge or Chrome
// that is already installed; nothing of it reaches the shop. Firefox and WebKit
// need an existing Playwright installation. See docs/FINAL-QA-2026-10-30.md.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
let browserType;
const engine = process.env.TANMEK_BROWSER || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(engine), 'TANMEK_BROWSER must be chromium, firefox or webkit');
// --only=<part of a name> runs the matching scenarios, e.g. the independent ones in WebKit.
const only = process.argv.find((argument) => argument.startsWith('--only='))?.slice('--only='.length);
// --short walks a buyer's key actions through dist/ in about a minute. It serves
// the build itself and answers every outside address here, so that no CDN or
// messenger can fail it. With --only it runs those scenarios instead.
const short = process.argv.includes('--short');
const KEY_ACTIONS = ['mobile menu: keyboard', 'catalog drawer', 'gallery: thumbnails', 'Telegram:', 'product copy', 'SLA request:',
  'denied clipboard', 'late clipboard', 'rack request:', 'navigation, product sections', 'navigation, mobile menu', '404 portrait: the picture'];
try {
  browserType = require(process.env.TANMEK_PLAYWRIGHT_MODULE || 'playwright-core')[engine];
} catch {
  console.error('Playwright is missing. Run npm ci, or set TANMEK_PLAYWRIGHT_MODULE to an existing installation; see docs/FINAL-QA-2026-10-30.md.');
  process.exit(1);
}
const executablePath = process.env.TANMEK_BROWSER_PATH || (engine === 'chromium' ? [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', // Part of the ubuntu-24.04 image that builds the shop.
].find(existsSync) : undefined);
const { BASE_PATH } = await import('../src/data/site.config.mjs');
let server;
if (short && !process.env.TANMEK_PREVIEW_URL) {
  const { preview } = await import('./portrait-preview.mjs');
  server = preview().listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve).once('error', reject); });
}
const base = process.env.TANMEK_PREVIEW_URL || `http://127.0.0.1:${server?.address().port ?? 4321}${BASE_PATH}`;
const output = path.resolve(process.env.TANMEK_UI_OUTPUT || `.contact-qa.tmp/${engine}`);
await mkdir(output, { recursive: true });
const directory = new URL('../src/data/products/', import.meta.url);
const { selectCatalogProducts } = await import('../src/data/publication.mjs');
// What the tested build must show: every product on sale, however many there are.
const catalog = selectCatalogProducts(await Promise.all((await readdir(directory)).filter((name) => name.endsWith('.json'))
  .map(async (name) => JSON.parse(await readFile(new URL(name, directory), 'utf8')))));
const product = catalog.find(({ sku }) => sku === 'P1');
const featuredCount = catalog.filter(({ featured }) => featured).length;
const { CATEGORIES } = await import('../src/data/categories.mjs');
const { photoSources } = await import('../src/utils/photo-sources.mjs');
const productRoute = `products/${product.slug}/`;
const categoryRoute = `catalog/${CATEGORIES[0].slug}/`;
const routes = ['', 'catalog/', categoryRoute, productRoute, 'sla/', '404.html', 'guides/10-inch-vs-19-inch-rack/'];
const widths = [320, 360, 390, 600, 768, 844, 1024, 1280, 1440, 1920, 2560];
const results = [];
const pageErrors = [];
const consoleErrors = [];
const failedRequests = [];
const cancelledFontRequests = [];
const noScriptPages = new WeakSet();
let passed = false;
let linksTakeTab;
const browser = await browserType.launch({ executablePath, headless: true });
// The clipboard of the tests lives in the page: whatever the person at this
// computer has copied is neither read nor replaced. It copies, refuses, or
// waits in window.copying for the test to answer. Each context gets one such
// script, because Playwright does not promise an order for several.
async function openContext(options, clipboard = 'copies') {
  const context = await browser.newContext(options);
  // The routes of a scenario come later and win over this one.
  if (short) await context.route((url) => url.protocol.startsWith('http') && url.origin !== new URL(base).origin, (route) => {
    const type = route.request().resourceType();
    if (type === 'image') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="960"/>' });
    return route.fulfill({ contentType: type === 'stylesheet' ? 'text/css' : 'text/plain', body: '' });
  });
  await context.addInitScript((clipboard) => {
    let text = '';
    const writeText = {
      copies: async (value) => { text = String(value); },
      refuses: async () => { throw new Error('Denied for QA'); },
      waits: (text) => new Promise((copied, refused) => { window.copying = { text, copied, refused }; }),
    }[clipboard];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText, readText: async () => text } });
  }, clipboard);
  return context;
}

function observe(page) {
  page.on('pageerror', (e) => pageErrors.push({ url: page.url(), message: e.message }));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const entry = { url: page.url(), message: m.text() };
    // Gecko also logs NS_BINDING_ABORTED (0x804b0002) for font requests
    // cancelled by navigation/context close. Preserve these diagnostics, but
    // do not mistake a cancellation for a font, network or application error.
    if (/downloadable font: download failed.*status=2152398850/.test(entry.message)) cancelledFontRequests.push(entry);
    else consoleErrors.push(entry);
  });
  page.on('requestfailed', (r) => { if (!['net::ERR_ABORTED', 'NS_BINDING_ABORTED', 'Load request cancelled'].includes(r.failure()?.errorText)) failedRequests.push({ url: r.url(), error: r.failure()?.errorText }); });
  return page;
}
async function scenario(name, run) {
  if (only ? !name.includes(only) : short && !KEY_ACTIONS.some((part) => name.startsWith(part))) return;
  await run();
  results.push(name);
  console.log(`OK: ${name}`);
}
async function go(page, route = '') {
  const response = await page.goto(new URL(route, base).href, { waitUntil: 'networkidle' });
  assert.ok([200, 304].includes(response.status()), `HTTP ${response.status()}: ${route}`);
  // Gecko cannot settle page-evaluated promises when scripting is disabled.
  // Network-idle still waits for the browser's stylesheet/font requests.
  if (!noScriptPages.has(page)) await page.evaluate(() => document.fonts.ready);
}
async function noOverflow(page, label) {
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `horizontal overflow: ${label}`);
}
async function shot(page, name) { await page.screenshot({ path: path.join(output, `${name}.png`) }); }
function luminance(color) {
  const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((n) => Number(n) / 255).map((c) => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
// Messenger links are followed for real, but answered here: nothing is sent.
async function answerChats(context) {
  await context.route('https://t.me/**', (route) => route.fulfill({ contentType: 'text/plain', body: 'QA navigation intercepted; no message sent.' }));
}
async function openedBy(page, act) {
  const [tab] = await Promise.all([page.context().waitForEvent('page'), act()]);
  // Not the load event: a background tab may never report one.
  await tab.waitForURL('https://t.me/**', { waitUntil: 'commit' });
  const url = tab.url();
  await tab.close();
  return url;
}
// Chromium starts a middle-button tab before Playwright can answer for it, and
// the real t.me would be asked. There the address is taken from the press itself.
async function openedByMiddleButton(page, link) {
  if (engine !== 'chromium') return openedBy(page, () => link.click({ button: 'middle' }));
  const [address] = await Promise.all([
    link.evaluate((link) => new Promise((resolve) => {
      addEventListener('auxclick', (event) => { event.preventDefault(); resolve(link.href); }, { once: true });
    })),
    link.click({ button: 'middle' }),
  ]);
  return address;
}
const draftIn = (url) => new URL(url).searchParams.get('text');
// Whether Tab stops at an ordinary link is a setting of the engine, so a page
// that has nothing to do with the shop is asked. Safari skips links until its
// owner turns them on, and Playwright's WebKit may do the same.
async function tabStopsAtLinks() {
  const context = await browser.newContext();
  const probe = await context.newPage();
  await probe.setContent('<button>before</button><a href="#there">link</a><button>after</button>');
  await probe.locator('button').first().focus();
  await probe.keyboard.press('Tab');
  const stop = await probe.evaluate(() => document.activeElement.textContent);
  await context.close();
  assert.ok(stop === 'link' || (engine === 'webkit' && stop === 'after'), `the probe: Tab went to "${stop}"`);
  return stop === 'link';
}
async function scrollToElement(page, selector) {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  await page.waitForTimeout(650);
  await target.evaluate((el) => Promise.all(el.getAnimations()
    .filter((a) => a.effect.getTiming().iterations !== Infinity && a.playState === 'running')
    .map((a) => a.finished.catch(() => {}))));
}

// A wrapper can still be fading in after the element we scrolled to has settled.
async function waitForReveal(page, selector) {
  await page.waitForFunction((selector) => getComputedStyle(document.querySelector(selector)).opacity === '1',
    selector, { timeout: 5000 });
}

try {
  linksTakeTab = await tabStopsAtLinks();
  console.log(`${engine} ${browser.version()}: Tab ${linksTakeTab ? 'stops at' : 'SKIPS'} ordinary links on a page of its own.`);
  const context = await openContext({ reducedMotion: 'reduce' });
  const page = observe(await context.newPage());
  if (!process.argv.includes('--functional-only')) await scenario('responsive layout: 7 pages × 11 widths (320–2560px)', async () => {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      for (const route of routes) {
        await go(page, route);
        await noOverflow(page, `${width}px ${route}`);
        const controls = await page.locator('.site-header a:visible, .site-header button:visible').evaluateAll((els) => els.map((el) => {
          const r = el.getBoundingClientRect(); return { left: r.left, right: r.right };
        }));
        assert.ok(controls.every((r) => r.left >= -1 && r.right <= width + 1), `header bounds: ${width} ${route}`);
        const buttons = await page.locator('.contact-button').evaluateAll((els) => els.filter((el) => el.getClientRects().length).map((el) => {
          const r = el.getBoundingClientRect();
          const label = el.querySelector('.contact-button__label').getBoundingClientRect();
          return { left: r.left, right: r.right, height: r.height, fits: label.right <= r.right && label.left >= r.left };
        }));
        assert.ok(buttons.every((r) => r.left >= -1 && r.right <= width + 1 && r.height >= 44 && r.fits), `messenger bounds: ${width} ${route}`);
        if (route === '') {
          assert.equal(await page.locator('.portrait').count(), 0, 'the portrait belongs on 404');
          const scene = await page.locator('.catalog-hero__aside').evaluate((el) => {
            const area = el.getBoundingClientRect();
            const rack = el.querySelector('.catalog-hero__rack').getBoundingClientRect();
            const style = getComputedStyle(el);
            return {
              dx: rack.x + rack.width / 2 - (area.x + area.width / 2),
              dy: rack.y + rack.height / 2 - (area.y + parseFloat(style.paddingTop) + (area.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)) / 2),
              ratio: rack.width / area.width,
              fits: rack.left >= area.left - 1 && rack.right <= area.right + 1 && rack.top >= area.top && rack.bottom <= area.bottom,
            };
          });
          assert.ok(Math.abs(scene.dx) < 1 && Math.abs(scene.dy) < 1 && scene.ratio >= 0.7 && scene.fits, `rack composition ${width}: ${JSON.stringify(scene)}`);
        }
        if ([320, 390, 1440].includes(width)) {
          const slug = route === '' ? 'home' : route === productRoute ? 'product' : route === categoryRoute ? 'category' : route.replaceAll('/', '-').replace('.html', '');
          await shot(page, `${slug}-${width}`);
          if (route === productRoute) {
            await page.locator('.site-header__contact').click();
            assert.equal(await page.evaluate(() => document.activeElement.id), 'product-contact');
            await shot(page, `contacts-${width}`);
          }
        }
      }
    }
  });

  if (!process.argv.includes('--functional-only')) await scenario('all product pages load with working contact drafts', async () => {
    for (const item of catalog) {
      const response = await context.request.get(new URL(`products/${item.slug}/`, base).href);
      assert.equal(response.status(), 200);
      const html = await response.text();
      assert.ok(html.includes('data-telegram-link') && html.includes('data-viber-link') && html.includes(`артикул ${item.sku}`), item.slug);
    }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await go(page);
  const menuOf = (page) => {
    const burger = page.locator('.site-header__burger');
    const links = page.locator('#site-header-menu a');
    const expanded = (open) => page.waitForFunction((open) => document.querySelector('.site-header__burger').getAttribute('aria-expanded') === String(open), open, { timeout: 5000 });
    return {
      burger, links, expanded,
      openWithKeys: async () => { await burger.focus(); await page.keyboard.press('Enter'); await expanded(true); },
      walk: async () => {
        const count = await links.count();
        assert.ok(count > 0);
        for (let i = 0; i < count; i++) {
          await page.keyboard.press('Tab');
          assert.equal(await links.evaluateAll((els) => els.indexOf(document.activeElement)), i, `Tab ${i + 1}`);
        }
        await expanded(true);
      },
      escape: async () => {
        await page.keyboard.press('Escape'); await expanded(false);
        assert.equal(await burger.evaluate((el) => el === document.activeElement), true, 'Escape returns the focus');
      },
    };
  };
  await scenario('mobile menu: keyboard, Escape, outside click', async () => {
    const { burger, links, expanded, openWithKeys, walk, escape } = menuOf(page);
    await openWithKeys();
    if (linksTakeTab) await walk();
    else {
      // Tab passes the links by, as it does on the probe, so the focus leaves
      // the menu, which closes behind it.
      await page.keyboard.press('Tab'); await expanded(false);
      assert.equal(await links.evaluateAll((els) => els.includes(document.activeElement)), false);
      await openWithKeys(); await links.last().focus();
    }
    await escape();
    await burger.click(); await expanded(true);
    await page.mouse.click(8, 800); await expanded(false);
  });
  // An addition for an engine that skips links: a tabindex, which the shop does
  // not have, makes them stops. This shows the order of the menu and no more; how
  // the menu behaves in a real Safari still has to be seen in Safari.
  if (!linksTakeTab) await scenario('mobile menu: keyboard, IMITATION with a tabindex added by this test (not Safari): the order of the links', async () => {
    const altered = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const imitation = observe(await altered.newPage());
    await go(imitation);
    const { links, openWithKeys, walk, escape } = menuOf(imitation);
    await links.evaluateAll((els) => els.forEach((el) => { el.tabIndex = 0; }));
    await openWithKeys(); await walk(); await escape();
    await altered.close();
  });

  await scenario('catalog drawer after deep scroll: viewport bounds, focus trap, filters, Escape', async () => {
    await page.evaluate(() => scrollTo(0, 3200));
    const trigger = page.locator('[data-catalog-sidebar-open]');
    await trigger.click();
    const drawer = page.locator('[data-catalog-sidebar]');
    // Even a reduced-motion transition needs a rendering frame. Measure the
    // open panel, rather than racing its first style update after the click.
    const inPlace = () => page.waitForFunction(() => document.querySelector('[data-catalog-sidebar]').getBoundingClientRect().left >= -1);
    await inPlace();
    const box = await drawer.boundingBox();
    assert.ok(Math.abs(box.y) < 2 && box.height >= 840 && box.x >= -1, JSON.stringify(box));
    assert.equal(await drawer.getAttribute('aria-modal'), 'true');
    assert.notEqual(await drawer.evaluate((el) => el.tagName), 'ASIDE', 'an aside may not become a dialog');
    const focus = () => page.evaluate(() => {
      const { activeElement } = document, panel = document.querySelector('[data-catalog-sidebar]');
      if (!panel.contains(activeElement)) return activeElement.matches('[data-catalog-sidebar-open]') ? 'trigger' : 'outside';
      const box = activeElement.getBoundingClientRect();
      return box.left >= 0 && getComputedStyle(activeElement).visibility === 'visible' ? activeElement.textContent.trim() || 'close' : 'hidden';
    });
    assert.equal(await focus(), 'close', 'opened with the mouse');
    const stops = await drawer.locator('a, button').count();
    for (const key of ['Tab', 'Shift+Tab']) {
      const lap = [];
      for (let i = 0; i < stops; i++) { await page.keyboard.press(key); lap.push(await focus()); }
      assert.equal(new Set(lap).size, stops, `${key}: ${lap}`);
      assert.ok(lap.at(-1) === 'close' && !lap.some((stop) => ['outside', 'trigger', 'hidden'].includes(stop)), `${key}: ${lap}`);
    }
    // A tap on plain text leaves the focus nowhere, the next Tab stays inside.
    await page.locator('#catalog-sidebar-title').click();
    await page.keyboard.press('Shift+Tab');
    assert.equal(await focus(), await drawer.locator('a').last().evaluate((el) => el.textContent.trim()));
    await page.keyboard.press('Escape');
    assert.equal(await focus(), 'trigger');
    await page.keyboard.press('Enter'); await inPlace();
    assert.equal(await focus(), 'close', 'opened with the keyboard');
    await page.keyboard.press('Escape');
    // Closed or widened before the first frame: nothing comes late.
    const locked = () => page.evaluate(() => document.body.classList.contains('catalog-drawer-open'));
    await trigger.evaluate((el) => { el.click(); document.querySelector('[data-catalog-sidebar-close]').click(); });
    await page.waitForTimeout(200);
    assert.deepEqual([await focus(), await locked()], ['trigger', false], 'closed at once');
    await trigger.click();
    await page.setViewportSize({ width: 1024, height: 844 });
    await page.waitForFunction(() => !document.body.classList.contains('catalog-drawer-open'));
    await inPlace(); // For one frame the widened panel still stands where the closed one was.
    assert.deepEqual(await drawer.evaluate((el) => [el.getAttribute('role'), el.getAttribute('aria-modal'), el.inert, el.getAttribute('aria-labelledby')]), [null, null, false, 'catalog-sidebar-title'], 'a plain named area on a wide page');
    assert.match(await focus(), /^Усі товари/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('[data-catalog-sidebar]').inert);
    assert.deepEqual([await focus(), await locked()], ['trigger', false], '390 → 1024 → 390px');
    await trigger.click();
    await drawer.locator('[data-catalog-filter="featured"]').click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    const featured = await page.locator('[data-catalog-item]:not([hidden])').count();
    assert.equal(featured, featuredCount);
    assert.equal(await page.locator('[data-catalog-item]:not([hidden])[data-catalog-featured="false"]').count(), 0);
    await trigger.click();
    await drawer.locator('[data-catalog-filter="category"]').first().click();
    const categories = await page.locator('[data-catalog-item]:not([hidden])').evaluateAll((els) => [...new Set(els.map((el) => el.dataset.catalogCategory))]);
    assert.equal(categories.length, 1);
    await trigger.click(); await drawer.locator('[data-catalog-filter="all"]').click();
    assert.equal(await page.locator('[data-catalog-item]:not([hidden])').count(), catalog.length);
    await trigger.click(); await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.body.classList.contains('catalog-drawer-open')), false);
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
  });

  await go(page, productRoute);
  await scenario('gallery: thumbnails, dialog, keyboard arrows/Home/End, Escape and focus return', async () => {
    const thumbs = page.locator('[data-gallery-thumb]');
    assert.ok(await thumbs.count() > 1);
    await thumbs.nth(1).click();
    assert.equal(await thumbs.nth(1).getAttribute('aria-current'), 'true');
    const open = page.locator('[data-gallery-open]');
    await open.click();
    assert.equal(await page.locator('[data-gallery-dialog]').evaluate((el) => el.open), true);
    await page.keyboard.press('Home'); assert.equal(await page.locator('[data-gallery-current]').textContent(), '1');
    await page.keyboard.press('ArrowRight'); assert.equal(await page.locator('[data-gallery-current]').textContent(), '2');
    await page.keyboard.press('End'); assert.equal(await page.locator('[data-gallery-current]').textContent(), String(await thumbs.count()));
    await shot(page, 'gallery-mobile');
    await page.keyboard.press('Escape');
    // The dialog reports its closing in a task of its own, in WebKit a frame later.
    await page.waitForFunction(() => document.activeElement.matches('[data-gallery-open]'), null, { timeout: 5000 });
  });

  await scenario('Telegram: seller, Unicode product draft, canonical URL, browser fallback and new tab', async () => {
    const link = page.locator('#product-contact [data-telegram-link]');
    const url = new URL(await link.getAttribute('href'));
    assert.equal(url.href.startsWith('https://t.me/M4245877?'), true);
    const text = url.searchParams.get('text');
    assert.ok(text.includes(product.title) && text.includes(`артикул ${product.sku}`) && text.includes('https://4245877.github.io/3D-Drukarnya/products/'));
    await answerChats(context);
    const popupPromise = page.waitForEvent('popup'); await link.click();
    const popup = await popupPromise; await popup.waitForLoadState();
    assert.equal(new URL(popup.url()).searchParams.get('text'), text); await popup.close();
    assert.equal(await page.locator('#product-contact .contact-browser').getAttribute('href'), 'https://web.telegram.org/k/#@M4245877');
  });

  await scenario('product copy: complete inquiry, clipboard and visible success', async () => {
    const button = page.locator('#product-contact [data-contact-copy]');
    await button.click();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), await button.getAttribute('data-contact-copy'));
    assert.match(await page.locator('#product-contact [data-contact-status]').textContent(), /Скопійовано/);
  });

  await scenario('Viber: encoded native URI, help, keyboard focus, phone copy, Escape and close', async () => {
    const link = page.locator('#product-contact [data-viber-link]');
    assert.equal(await link.getAttribute('href'), 'viber://chat?number=%2B380989073072');
    // Only intercept OS navigation in QA; the site's listener must still run.
    await link.evaluate((el) => el.addEventListener('click', (e) => e.preventDefault()));
    await link.focus(); await page.keyboard.press('Enter');
    const panel = page.locator('[data-viber-support]');
    assert.equal(await panel.isVisible(), true);
    assert.equal(await panel.evaluate((el) => el === document.activeElement), true);
    await panel.locator('[data-contact-copy]').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '+380989073072');
    await shot(page, 'viber-mobile');
    await page.keyboard.press('Escape'); assert.equal(await panel.isVisible(), false);
    assert.equal(await link.evaluate((el) => el === document.activeElement), true);
    await link.click(); await panel.locator('[data-viber-close]').click();
    assert.equal(await panel.isVisible(), false);
  });

  await scenario('mobile buy bar: appears after inquiry, returns to contact and yields to footer', async () => {
    await page.evaluate(() => { const cta = document.querySelector('[data-order-cta]'); scrollTo(0, cta.getBoundingClientRect().bottom + scrollY + 100); });
    await page.waitForFunction(() => document.querySelector('[data-buybar]').classList.contains('is-visible'));
    await shot(page, 'buybar-mobile');
    await page.locator('.product-buybar__button').click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'product-contact');
    await scrollToElement(page, '#contacts');
    await page.waitForFunction(() => !document.querySelector('[data-buybar]').classList.contains('is-visible'));
    await shot(page, 'footer-mobile');
  });

  await go(page, 'sla/');
  await scenario('SLA form: editable draft, Unicode, copy and native validation', async () => {
    await page.locator('#sla-model').fill('https://example.com/miniature?x=1&y=2');
    await page.locator('#sla-size').fill('Висота 50 мм');
    await page.locator('#sla-quantity').fill('3');
    await page.locator('#sla-purpose').fill('Мініатюра під фарбування + дрібні написи');
    const draft = await page.locator('[data-sla-message]').inputValue();
    assert.ok(draft.includes('50 мм') && draft.includes('3 шт.') && draft.includes('?x=1&y=2') && draft.includes('Мініатюра'));
    await page.locator('[data-sla-copy]').click();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), draft);
    await page.locator('#sla-quantity').fill('0');
    assert.equal(await page.locator('[data-sla-form]').evaluate((el) => el.checkValidity()), false);
  });

  const denied = await openContext({ viewport: { width: 320, height: 844 }, reducedMotion: 'reduce' }, 'refuses');
  const fallback = observe(await denied.newPage());
  await scenario('denied clipboard: product, Viber phone and SLA select complete manual text', async () => {
    await go(fallback, productRoute);
    await fallback.locator('#product-contact [data-contact-copy]').click();
    const manual = fallback.locator('#product-contact [data-contact-manual]');
    assert.equal(await manual.isVisible(), true);
    assert.equal(await manual.evaluate((el) => el.selectionEnd - el.selectionStart === el.value.length), true);
    const viber = fallback.locator('#product-contact [data-viber-link]');
    await viber.evaluate((el) => el.addEventListener('click', (e) => e.preventDefault())); await viber.click();
    await fallback.locator('[data-viber-support] [data-contact-copy]').click();
    assert.equal(await fallback.locator('[data-viber-support] [data-contact-manual]').isVisible(), true);
    await go(fallback, 'sla/'); await fallback.locator('[data-sla-copy]').click();
    assert.equal(await fallback.locator('.sla-message-preview').getAttribute('open'), '');
    assert.equal(await fallback.locator('[data-sla-message]').evaluate((el) => el.selectionEnd === el.value.length && el.selectionStart === 0), true);
  });
  await denied.close();

  const orders = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' }, 'waits');
  await answerChats(orders);
  const buyer = observe(await orders.newPage());
  const chat = 'https://t.me/M4245877';
  // The shop puts the plain address back in a task right after the press, which a
  // busy computer may run later than the test's next line.
  const atRest = (link, label) => link.evaluate((link, chat) => new Promise((resolve) => {
    const start = performance.now();
    (function look() { if (link.href === chat || performance.now() - start > 5000) resolve(link.href); else setTimeout(look, 10); })();
  }), chat).then((address) => assert.equal(address, chat, `${label}: the buyer's text stays in the link`));
  await scenario('SLA request: a broken field opens, shows and copies nothing; the bounds give one text', async () => {
    const tabs = [];
    orders.on('page', (tab) => tabs.push(tab));
    await go(buyer, 'sla/');
    const link = buyer.locator('[data-sla-form] [data-telegram-link]');
    const preview = buyer.locator('[data-sla-message]');
    const ways = {
      mouse: () => link.click(),
      keyboard: async () => { await link.focus(); await buyer.keyboard.press('Enter'); },
      'middle button': () => link.click({ button: 'middle' }),
    };
    for (const [field, value] of [['model', 'wrong'], ['quantity', '0'], ['quantity', ''], ['quantity', '1.5'], ['quantity', '10001']]) {
      const input = buyer.locator(`#sla-${field}`), valid = await input.inputValue(), label = `${field} "${value}"`;
      await input.fill(value);
      assert.equal(await preview.inputValue(), '', `${label} is shown as a request`);
      for (const [way, follow] of Object.entries(ways)) {
        await follow();
        assert.equal(await buyer.evaluate(() => document.activeElement.id), `sla-${field}`, `${label}, ${way}: the field is not pointed out`);
      }
      // The context menu copies and opens the address as it is at rest.
      assert.equal(await link.getAttribute('href'), chat, `${label} is left in the link`);
      await buyer.locator('[data-sla-copy]').click();
      assert.equal(await buyer.evaluate(() => window.copying), undefined, `${label} is copied`);
      await input.fill(valid);
    }
    for (const quantity of ['1', '10000']) {
      await buyer.locator('#sla-quantity').fill(quantity);
      const text = await preview.inputValue();
      assert.ok(text.includes(`\nКількість: ${quantity} шт.\n`), text);
      for (const [way, follow] of Object.entries(ways)) {
        const address = way === 'middle button' ? await openedByMiddleButton(buyer, link) : await openedBy(buyer, follow);
        assert.equal(draftIn(address), text, `${quantity}, ${way}`);
        await atRest(link, `${quantity}, ${way}`);
      }
    }
    await buyer.locator('#sla-quantity').fill('');
    assert.equal(await openedBy(buyer, () => buyer.locator('[data-sla-form] a', { hasText: 'Написати без запиту' }).click()), chat);
    assert.equal(tabs.length, engine === 'chromium' ? 5 : 7, 'a broken request opened a chat');
  });

  await scenario('late clipboard answer: an edited SLA request keeps its status, text and focus', async () => {
    const copy = async (answer) => {
      await buyer.waitForFunction(() => window.copying);
      await buyer.evaluate((answer) => { window.copying[answer](); window.copying = undefined; }, answer);
    };
    for (const answer of ['copied', 'refused']) {
      await go(buyer, 'sla/');
      await buyer.locator('#sla-quantity').fill('2');
      await buyer.locator('[data-sla-copy]').click();
      await buyer.locator('#sla-quantity').fill('7');
      const status = await buyer.locator('[data-sla-status]').textContent();
      await copy(answer);
      await buyer.waitForTimeout(100);
      assert.equal(await buyer.locator('[data-sla-status]').textContent(), status, `the old text was ${answer}`);
      assert.equal(await buyer.locator('.sla-message-preview').getAttribute('open'), null);
      assert.equal(await buyer.evaluate(() => document.activeElement.id), 'sla-quantity');
    }
    // The text of a real refusal unfolds first, and only then takes the focus.
    await buyer.emulateMedia({ reducedMotion: 'no-preference' });
    await buyer.locator('#sla-quantity').press('Enter');
    await copy('refused');
    await buyer.waitForFunction(() => {
      const text = document.querySelector('[data-sla-message]');
      return document.activeElement === text && text.value.includes('Кількість: 7 шт.') && text.selectionStart === 0 && text.selectionEnd === text.value.length;
    }, null, { timeout: 5000 });
    // A buyer who is back in the field before that keeps the focus and the keys.
    for (const edit of [false, true]) {
      await go(buyer, 'sla/');
      await buyer.locator('#sla-quantity').fill('2');
      await buyer.locator('[data-sla-copy]').click();
      await buyer.waitForFunction(() => window.copying);
      const [refused, unfolded] = await buyer.evaluate(async (edit) => {
        const quantity = document.querySelector('#sla-quantity');
        window.copying.refused(); window.copying = undefined;
        for (let i = 0; i < 20; i++) await Promise.resolve(); // The answer is handled, no frame has passed.
        const answered = document.querySelector('[data-sla-status]').textContent, { open } = document.querySelector('.sla-message-preview');
        quantity.focus();
        if (edit) { quantity.value = '7'; quantity.dispatchEvent(new Event('input', { bubbles: true })); }
        return [answered, open];
      }, edit);
      assert.match(refused, /не вдалося.*вручну/); assert.equal(unfolded, true);
      await buyer.waitForTimeout(400);
      assert.equal(await buyer.evaluate(() => document.activeElement.id), 'sla-quantity', edit ? 'an edit is interrupted' : 'the focus is taken back');
      await buyer.keyboard.press('End'); await buyer.keyboard.type('5');
      assert.equal(await buyer.locator('#sla-quantity').inputValue(), edit ? '75' : '25');
    }
    await buyer.emulateMedia({ reducedMotion: 'reduce' });
    // The same when the refusal itself is late, on both forms.
    for (const [route, form, button, field] of [
      ['sla/', '[data-sla-form]', '[data-sla-copy]', '[name=size]'],
      ['', '[data-rack-selection]', '[data-contact-copy]', '[name=model]'],
    ]) {
      await go(buyer, route);
      await buyer.locator(`${form} ${field}`).first().fill('A');
      await buyer.locator(`${form} ${button}`).click();
      await buyer.locator(`${form} ${field}`).first().click();
      await copy('refused');
      await buyer.waitForTimeout(100);
      await buyer.keyboard.press('End'); await buyer.keyboard.type('B');
      assert.equal(await buyer.locator(`${form} ${field}`).first().inputValue(), 'AB', `${route || 'home'}: the keys are lost`);
    }
  });

  await scenario('quick repeated presses: each opens its own text, the address at rest holds none (SLA, rack)', async () => {
    for (const [route, form] of [['sla/', '[data-sla-form]'], ['', '[data-rack-selection]']]) {
      await go(buyer, route);
      const link = buyer.locator(`${form} [data-telegram-link]`);
      if (!route) await buyer.locator(`${form} [name=model]`).first().fill('NAS');
      await buyer.locator(`${form} [name=quantity]`).first().fill('2');
      // One task stands for a busy page: no timer runs between the presses.
      const followed = await link.evaluate((link, form) => {
        const quantity = document.querySelector(`${form} [name=quantity]`), addresses = [];
        link.addEventListener('click', (event) => { event.preventDefault(); addresses.push(link.href); });
        for (const value of ['2', '2', '7', '3']) {
          quantity.value = value;
          quantity.dispatchEvent(new Event('input', { bubbles: true }));
          link.click();
        }
        return addresses;
      }, form);
      assert.deepEqual(followed.map((url) => draftIn(url).match(/(\d+) шт/)[1]), ['2', '2', '7', '3']);
      await atRest(link, route || 'home');
    }
  });

  await scenario('rack request: a changed quantity without a device is asked about, never dropped (home, P1, P2)', async () => {
    const second = JSON.parse(await readFile(new URL('../src/data/products/product-2.json', import.meta.url), 'utf8'));
    for (const item of [null, product, second]) {
      await go(buyer, item ? `products/${item.slug}/` : '');
      const rack = buyer.locator('[data-rack-selection]');
      const row = rack.locator('fieldset').nth(1);
      const request = () => rack.evaluate((el) => ({ text: el.querySelector('[data-contact-copy]').dataset.contactCopy, blocked: el.querySelector('[data-contact-actions]').inert }));
      if (item) await rack.locator('[data-rack-toggle]').click();
      await rack.locator('[name=model]').first().fill('NAS');
      await rack.locator('[data-add]').click();
      assert.match((await request()).text, /\n1\. NAS — 1 шт\.\n(?!2\.)/, 'an untouched row is no device');
      for (const quantity of ['2', '', '0']) {
        await row.locator('[name=quantity]').fill(quantity);
        assert.deepEqual(await request(), { text: '', blocked: true }, `${item?.sku ?? 'home'}: quantity "${quantity}" is dropped`);
        assert.equal(await row.locator('[name=model]').getAttribute('aria-invalid'), 'true');
      }
      await row.locator('[name=quantity]').fill('2');
      await row.locator('[name=bySize]').check();
      assert.equal((await request()).blocked, true);
      for (const [side, size] of Object.entries({ width: '210,50', height: '28.125', depth: '120' })) await row.locator(`[name=${side}]`).fill(size);
      const { text } = await request();
      assert.match(text, /\n1\. NAS — 1 шт\.\n2\. 210,50 × 28\.125 × 120 мм \(Ш × В × Г\) — 2 шт\.\n/);
      if (item) assert.ok(text.includes(`артикул ${item.sku}`) && text.includes(`/products/${item.slug}/`), text);
      assert.equal(draftIn(await openedBy(buyer, () => rack.locator('[data-telegram-link]').click())), text);
      await rack.locator('[data-remove]').first().click();
      assert.match((await request()).text, /\n1\. 210,50 [^\n]* — 2 шт\.\n(?!2\.)/, 'the rest is numbered again');
      assert.equal(await rack.locator('[name=name]').evaluate((el) => el === document.activeElement), true);
    }
  });

  await scenario('long request: a plain chat, a hint and the whole text to copy; a short one keeps every character', async () => {
    const exact = 'Рядок 1\nРядок 2 & A+B #3 https://example.com/?a=1&b=2';
    for (const [route, form, field, hint, long] of [
      ['sla/', '[data-sla-form]', '#sla-purpose', '[data-sla-status]', 'Ш'.repeat(1500)],
      ['', '[data-rack-selection]', '[data-wishes]', '[data-hint]', 'Ш'.repeat(700)],
    ]) {
      await go(buyer, route);
      const link = buyer.locator(`${form} [data-telegram-link]`);
      const copied = async () => {
        await buyer.locator(form).locator('[data-sla-copy], [data-contact-copy]').click();
        return buyer.evaluate(() => window.copying.text);
      };
      await buyer.locator(field).fill(long);
      assert.equal(await openedBy(buyer, () => link.click()), chat, `${route || 'home'}: t.me refuses such a link`);
      assert.match(await buyer.locator(hint).textContent(), /довгий\. Скопіюй його повністю/);
      assert.ok((await copied()).includes(long));
      await buyer.locator(field).fill(exact);
      const text = await copied();
      assert.ok(text.includes(exact));
      assert.equal(draftIn(await openedBy(buyer, () => link.click())), text);
      await atRest(link, route || 'home');
    }
  });
  await orders.close();

  await scenario('modules unavailable: SLA contacts and native menu work; their scripts leave no duplicates', async () => {
    const cut = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await answerChats(cut);
    await cut.route('**/_astro/*.js', (route) => route.abort());
    const plain = await cut.newPage(); // Not observed: its refused modules are errors on purpose.
    await go(plain, 'sla/');
    const contact = plain.locator('#sla-order [data-telegram-link]:visible');
    const menu = plain.locator('.site-header__native-menu');
    assert.equal(await contact.count(), 1, 'no way to order');
    assert.equal(await menu.isVisible(), true, 'no navigation');
    assert.equal(await plain.locator('.site-header__burger').isVisible(), false);
    assert.equal(draftIn(await openedBy(plain, () => contact.click())), 'Вітаю! Хочу замовити SLA-друк.');
    await menu.locator('summary').click();
    assert.equal(await menu.locator('nav a:visible').count(), 6);
    await cut.unroute('**/_astro/*.js');
    await go(plain, 'sla/');
    assert.equal(await plain.locator('.site-header__burger').isVisible(), true);
    assert.equal(await contact.count(), 1);
    assert.equal(await plain.locator('.site-header__native-menu, [data-sla-basic]').count(), 0);
    await cut.close();
  });

  await scenario('navigation, product sections: the highlight follows the jump and the address, then the reading', async () => {
    const { slug } = JSON.parse(await readFile(new URL('../src/data/products/product-9.json', import.meta.url), 'utf8'));
    const [text, specs, kit, photos] = ['#product-description', '#product-details', '#fdm-print-use-cases', '#product-gallery'];
    for (const [width, height, flow] of [[1440, 800, [text, kit]], [1024, 800, [specs, text, kit]], [390, 844, [specs, text, kit]]]) {
      const tabs = await openContext({ viewport: { width, height }, reducedMotion: 'reduce' });
      const reader = observe(await tabs.newPage());
      const marked = () => reader.locator('[data-product-nav] [aria-current="true"]').evaluateAll((links) => links.map((link) => link.hash).join());
      const agrees = async (hash, label) => {
        await reader.waitForTimeout(350); // Past the pause that ends a jump.
        assert.deepEqual([new URL(reader.url()).hash, await marked()], [hash, hash], `${width}px, ${label} ${hash}`);
        assert.ok(await reader.locator(hash).evaluate((el) => { const box = el.getBoundingClientRect(); return box.top <= innerHeight && box.bottom > 0; }), `${width}px, ${label}: ${hash} is off screen`);
      };
      await go(reader, `products/${slug}/`);
      for (const hash of [text, specs, kit]) {
        await reader.locator(`[data-product-nav] a[href="${hash}"]`).click();
        await agrees(hash, 'click');
      }
      for (const hash of [specs, text]) { await reader.goBack(); await agrees(hash, 'back'); }
      await reader.goForward(); await agrees(specs, 'forward');
      await reader.locator(`[data-product-nav] a[href="${specs}"]`).click(); await agrees(specs, 'the same link again');
      // The photos are a way back up, not a section to read.
      await reader.locator(`[data-product-nav] a[href="${photos}"]`).click();
      await reader.waitForTimeout(350);
      assert.equal(new URL(reader.url()).hash, photos);
      assert.equal(await marked(), flow[0], `${width}px: back at the photos`);

      await reader.goto('about:blank');
      await go(reader, `products/${slug}/${specs}`); await agrees(specs, 'direct link');
      if (width === 1440) {
        // The narrower page keeps its scroll, so the specs may now only be next.
        await reader.setViewportSize({ width: 1024, height }); await reader.waitForTimeout(350);
        assert.equal(await marked(), specs, 'one column');
        await reader.setViewportSize({ width, height });
      }
      if (width !== 1024) {
        // A smooth jump marks its link at once and for good, also on a busy
        // page and when pressed twice; one that the reader stops gives way to
        // the text on screen.
        await reader.emulateMedia({ reducedMotion: 'no-preference' });
        const jump = (stopped) => reader.evaluate(async ([hash, stopped]) => {
          const link = document.querySelector(`[data-product-nav] a[href="${hash}"]`);
          const marks = [];
          scrollTo({ top: 0, behavior: 'instant' });
          await new Promise((resolve) => setTimeout(resolve, 100)); // At rest.
          link.click();
          await new Promise((resolve) => setTimeout(resolve));
          for (const start = performance.now(); performance.now() - start < 300;);
          for (let still = 0, halfway = false, y = 0; still < 30; still = scrollY === y ? still + 1 : 0, y = scrollY) {
            await new Promise((resolve) => setTimeout(resolve, 16));
            const { hash: mark } = document.querySelector('[data-product-nav] [aria-current="true"]');
            if (mark !== marks.at(-1)) marks.push(mark);
            if (halfway || scrollY < 200) continue;
            halfway = true;
            // Only a scroll of the same kind replaces a smooth one in Gecko.
            if (stopped) scrollTo({ top: scrollY + document.querySelector(hash).getBoundingClientRect().top - innerHeight + 40, behavior: 'smooth' });
            else link.click();
          }
          return marks;
        }, [kit, stopped]);
        assert.deepEqual(await jump(false), [kit], 'a smooth jump');
        assert.deepEqual(await jump(true), [kit, text], 'a stopped jump');
        await reader.emulateMedia({ reducedMotion: 'reduce' });
      }
      const seen = [];
      const end = await reader.locator(kit).evaluate((el) => el.getBoundingClientRect().top + scrollY);
      // The bar sticks: only from the top does its offset tell where it starts.
      for (let y = await reader.locator('[data-product-nav]').evaluate((el) => { scrollTo(0, 0); return el.offsetTop; }); y < end; y += 120) {
        await reader.evaluate((y) => new Promise((resolve) => {
          scrollTo(0, y);
          requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve)));
        }), y);
        const link = await marked();
        if (link !== seen.at(-1)) seen.push(link);
      }
      assert.deepEqual(seen, flow, `${width}px: reading down the page`);
      await tabs.close();
    }
  });

  await scenario('navigation, return from a product: filter and list come back, a cleared list does not', async () => {
    const shopping = await openContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const shopper = observe(await shopping.newPage());
    const row = (index) => shopper.locator('[data-devices] fieldset').nth(index);
    const state = (page = shopper) => page.evaluate(() => ({
      shown: document.querySelectorAll('[data-catalog-item]:not([hidden])').length,
      filter: document.querySelector('[data-catalog-filter][aria-pressed="true"] [data-catalog-filter-label]').textContent.trim(),
      rows: [...document.querySelectorAll('[data-devices] fieldset')].map((row) => [...row.querySelectorAll('input')].map((input) => (input.type === 'checkbox' ? input.checked : input.value))),
      bySize: [...document.querySelectorAll('[data-devices] [data-sizes]')].map((sizes) => !sizes.hidden),
      wishes: document.querySelector('[data-wishes]').value,
      request: document.querySelector('[data-message]').textContent,
      url: location.href,
    }));
    const visit = async () => { await shopper.locator('[data-catalog-item]:not([hidden]) h3 a').first().click(); await shopper.waitForURL('**/products/**'); };
    const comeBack = async (steps = 1) => { for (; steps > 0; steps -= 1) await shopper.goBack(); await shopper.waitForLoadState(); };
    await go(shopper);
    const empty = await state();
    const entries = await shopper.evaluate(() => history.length);
    await row(0).locator('[name="model"]').fill('Lenovo M720q');
    await shopper.locator('[data-add]').click();
    await row(1).locator('[name="bySize"]').check();
    for (const [name, value] of Object.entries({ name: 'Комутатор', width: '210,5', height: '44', depth: '130', quantity: '3' })) await row(1).locator(`[name="${name}"]`).fill(value);
    await shopper.locator('[data-wishes]').fill('Місце для кабелів');
    await shopper.locator('[data-catalog-filter="featured"]').click();
    const left = await state();
    assert.ok(left.shown === featuredCount && left.rows.length === 2 && left.request.includes('210,5 × 44 × 130 мм') && left.request.includes('Місце для кабелів'), JSON.stringify(left));
    assert.equal(left.url, empty.url, 'the filter or the list is in the address');
    assert.equal(await shopper.evaluate(() => history.length), entries, 'extra history entries');
    await shopper.locator('[data-catalog-item]:not([hidden]) h3 a').first().scrollIntoViewIfNeeded();
    const place = await shopper.evaluate(() => scrollY);
    await visit(); await comeBack();
    assert.deepEqual(await state(), left, 'after the return');
    await shopper.waitForFunction((place) => Math.abs(scrollY - place) < 2, place);
    assert.equal(await shopper.evaluate(() => JSON.stringify({ ...localStorage })), '{}', 'the list outlives the tab');

    // An on-page anchor opens another entry of the same visit.
    await shopper.evaluate(() => { location.hash = 'contacts'; });
    await shopper.locator('[data-catalog-filter="category"]').first().click();
    const category = (await state()).filter;
    await visit(); await comeBack();
    assert.equal((await state()).filter, category);
    assert.deepEqual((await state()).rows, left.rows, 'the list of the same visit');
    await shopper.goBack();
    await shopper.waitForFunction(() => document.querySelector('[data-catalog-filter="featured"]').getAttribute('aria-pressed') === 'true');
    // Only a return brings the list back: a new visit and another tab start anew.
    const stranger = observe(await shopping.newPage());
    await go(stranger);
    assert.deepEqual(await state(stranger), empty, 'another tab');
    await visit();
    await shopper.locator('.site-header__logo').click(); await shopper.waitForURL(empty.url);
    assert.deepEqual(await state(), empty, 'a new visit in the same tab');
    await visit(); await comeBack(3);
    assert.deepEqual(await state(), left, 'the way back to the first visit');

    await shopper.reload();
    assert.deepEqual((await state()).rows, empty.rows, 'a reload');
    await row(0).locator('[name="model"]').fill('NAS');
    // Playwright reloads Firefox as a new visit, without the entry's filter.
    await shopper.locator('[data-catalog-filter="featured"]').click();

    // A cleared list stays away from every entry of its visit.
    await shopper.evaluate(() => { location.hash = 'contacts'; });
    await shopper.locator('[data-clear]').click();
    assert.equal(await shopper.evaluate(() => document.activeElement.name), 'model');
    assert.equal(await shopper.locator('[data-clear]').isVisible(), false);
    await visit();
    await shopper.goBack(); await shopper.waitForLoadState();
    assert.deepEqual((await state()).rows, empty.rows, 'the cleared list is back');
    await shopper.goBack();
    await visit(); await comeBack();
    assert.deepEqual(await state(), { ...empty, shown: left.shown, filter: left.filter }, 'the cleared list is back on the first entry');

    // A record that is not a whole list leaves an empty form that works.
    await shopper.evaluate(() => sessionStorage.setItem('other', 'kept'));
    for (const damaged of ['{"rows":', 'null', '{"rows":[],"wishes":""}', '{"rows":[null],"wishes":""}', '{"rows":[{"model":1}],"wishes":"A"}']) {
      await row(0).locator('[name="model"]').fill('NAS');
      await visit();
      await shopper.evaluate((damaged) => { for (const key of Object.keys(sessionStorage)) if (key !== 'other') sessionStorage.setItem(key, damaged); }, damaged);
      await comeBack();
      assert.deepEqual((await state()).rows, empty.rows, damaged);
      assert.deepEqual(await shopper.evaluate(() => [sessionStorage.getItem(history.state.rackList), sessionStorage.getItem('other')]), [null, 'kept'], damaged);
    }
    // The same without any storage; one row is removed, the form is cleared.
    await shopper.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('Denied for QA', 'SecurityError'); } }));
    await go(shopper);
    await row(0).locator('[name="model"]').fill('NAS');
    await shopper.locator('[data-add]').click();
    await row(1).locator('[name="model"]').fill('Router');
    await row(0).locator('[data-remove]').click();
    assert.match((await state()).request, /\n1\. Router — 1 шт\.\n(?!2\.)/);
    await shopper.locator('[data-clear]', { hasText: 'Очистити форму' }).click();
    assert.deepEqual((await state()).rows, empty.rows);
    await shopping.close();
  });

  await scenario('navigation, mobile menu: closes with the width and the focus, which stays where it went', async () => {
    const narrow = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const phone = observe(await narrow.newPage());
    const burger = phone.locator('.site-header__burger');
    const menu = phone.locator('#site-header-menu');
    const isOpen = async (open, label) => {
      await phone.waitForTimeout(100);
      assert.deepEqual([await burger.getAttribute('aria-expanded'), await burger.getAttribute('aria-label'), await menu.isVisible()], [String(open), open ? 'Закрити меню' : 'Відкрити меню', open], label);
    };
    await go(phone);
    await burger.click(); await isOpen(true, 'click');
    await phone.setViewportSize({ width: 1024, height: 844 });
    await phone.setViewportSize({ width: 390, height: 844 });
    await isOpen(false, '390 → 1024 → 390px');
    for (const [key, from] of [['Tab', menu.locator('a').last()], ['Shift+Tab', burger]]) {
      await go(phone); await burger.click(); await from.focus();
      await phone.keyboard.press(key);
      await isOpen(false, key);
      const focus = await phone.evaluate(() => {
        const target = document.activeElement;
        const box = target.getBoundingClientRect();
        const covered = [[box.left + 3, box.top + 3], [box.right - 3, box.bottom - 3]].some(([x, y]) => {
          const top = document.elementFromPoint(x, y);
          return !top || !(target.contains(top) || top.contains(target));
        });
        return { inPage: target !== document.body, inMenu: Boolean(target.closest('#site-header-menu, .site-header__burger')), covered };
      });
      assert.equal(focus.inMenu, false, `${key}: the focus was pulled back`);
      // Where Tab skips links, nothing comes before the menu button.
      if (linksTakeTab || focus.inPage) assert.deepEqual(focus, { inPage: true, inMenu: false, covered: false }, key);
    }
    await go(phone); await burger.click(); await menu.locator('a').first().focus();
    await phone.keyboard.press('Escape'); await isOpen(false, 'Escape');
    assert.equal(await burger.evaluate((el) => el === document.activeElement), true);
    await burger.click();
    await phone.locator('[data-catalog-sidebar-open]').click();
    await isOpen(false, 'the filter opens');
    assert.equal(await phone.locator('[data-catalog-sidebar]').getAttribute('aria-modal'), 'true');
    await narrow.close();
  });

  await scenario('guide tables at 390px: reached with Tab, scrolled with arrows, named; the footer year is readable', async () => {
    const guides = [['10-inch-vs-19-inch-rack', 3], ['diy-nas-case-guide', 3], ['homelab-starter-rack', 3], ['petg-vs-pla-for-racks', 3], ['rack-units-1u-2u-3u', 4]];
    const phone = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const reader = observe(await phone.newPage());
    for (const [guide, columns] of guides) {
      await go(reader, `guides/${guide}/`);
      const table = reader.locator('.content-table-wrap');
      const step = async (key) => {
        await reader.keyboard.press(key);
        return table.evaluate((el) => (document.activeElement === el ? 'table' : el.compareDocumentPosition(document.activeElement) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before'));
      };
      let place;
      for (let i = 0; i < 40 && place !== 'table'; i++) { place = await step('Tab'); assert.notEqual(place, 'after', `${guide}: Tab passes the table`); }
      const look = await table.evaluate((el) => ({
        ring: getComputedStyle(el).outlineStyle,
        name: document.getElementById(el.getAttribute('aria-labelledby')).tagName,
        columns: el.querySelectorAll('thead th').length,
        hidden: el.scrollWidth - el.clientWidth,
      }));
      assert.ok(look.hidden > 0, `${guide}: nothing to scroll`);
      assert.deepEqual({ ...look, hidden: 0 }, { ring: 'solid', name: 'H2', columns, hidden: 0 }, guide);
      for (let i = 0; i < Math.ceil(look.hidden / 20); i++) await reader.keyboard.press('ArrowRight');
      await reader.waitForFunction(() => { const el = document.querySelector('.content-table-wrap'); return el.scrollLeft >= el.scrollWidth - el.clientWidth - 1; });
      await noOverflow(reader, guide);
      assert.equal(await step('Tab'), 'after', guide);
      await table.focus();
      assert.equal(await step('Shift+Tab'), 'before', guide);
    }
    const [year, footer] = await reader.locator('.site-footer__meta span').evaluate((el) => {
      const channels = (color) => color.match(/[\d.]+/g).map(Number);
      const ground = channels(getComputedStyle(el.closest('.site-footer')).backgroundColor);
      const [r, g, b, alpha = 1] = channels(getComputedStyle(el).color);
      return [[r, g, b].map((value, i) => Math.round(value * alpha + ground[i] * (1 - alpha))).join(), ground.join()];
    });
    assert.ok(contrast(year, footer) >= 4.5, `footer year: ${contrast(year, footer).toFixed(2)}`);
    await phone.close();
  });

  const animated = await openContext({ viewport: { width: 1440, height: 1000 } });
  const motion = observe(await animated.newPage());
  await go(motion);
  await scenario('404 portrait: entrance, breathing, ears, blink, parallax, hover and offscreen pause; home reveal', async () => {
    await shot(motion, 'home-desktop');
    assert.equal(await motion.locator('.portrait').count(), 0);
    await scrollToElement(motion, '.catalog-grid__item:nth-child(20)');
    await waitForReveal(motion, '.catalog-grid__item:nth-child(20)');

    await go(motion, '404.html');
    await motion.waitForFunction(() => document.querySelector('[data-live]').classList.contains('is-live'));
    const names = await motion.locator('.portrait__body, .portrait__ear, .portrait__blink').evaluateAll((els) => els.map((el) => getComputedStyle(el).animationName));
    assert.deepEqual(names, ['portraitBreath', 'earTwitchLeft', 'earTwitchRight', 'portraitBlink']);
    assert.equal(await motion.locator('.not-found__portrait').evaluate((el) => getComputedStyle(el).animationName), 'portraitEnter');
    await motion.mouse.move(1300, 180);
    await motion.waitForFunction(() => new DOMMatrix(getComputedStyle(document.querySelector('.not-found__portrait')).transform).m41 < 0);
    await motion.locator('.not-found__actions a').first().hover();
    assert.equal(await motion.locator('.portrait__ear--left').evaluate((el) => getComputedStyle(el).animationName), 'earPerkLeft');
    assert.equal(await motion.locator('.portrait__ear--right').evaluate((el) => getComputedStyle(el).animationName), 'earPerkRight');
    await motion.mouse.move(0, 0);
    // A short 404 can fit almost entirely in a tall desktop viewport. Use a
    // shorter viewport so scrolling can actually take the portrait offscreen.
    await motion.setViewportSize({ width: 1440, height: 480 });
    await scrollToElement(motion, '.site-footer__meta');
    await motion.waitForFunction(() => !document.querySelector('.not-found').classList.contains('is-live'));
    assert.equal(await motion.locator('.portrait__body').evaluate((el) => getComputedStyle(el).animationPlayState), 'paused');
    await motion.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await motion.setViewportSize({ width: 1440, height: 1000 });
    await motion.waitForFunction(() => document.querySelector('.not-found').classList.contains('is-live'));
    await motion.waitForTimeout(950);
    await shot(motion, '404-desktop');
    for (const [name, progress] of [['portrait-open', 0], ['portrait-blink', 0.445], ['portrait-ears', 0.635]]) {
      await motion.locator('.portrait').evaluate((el, progress) => {
        for (const animation of el.getAnimations({ subtree: true })) { animation.pause(); animation.currentTime = animation.effect.getTiming().duration * progress; }
      }, progress);
      await motion.locator('.portrait').screenshot({ path: path.join(output, `${name}.png`) });
    }
  });
  await scenario('404 portrait: the picture is there without JavaScript, with reduced motion and for any missing address', async () => {
    for (const [way, options] of [['ordinary', {}], ['reduced motion', { reducedMotion: 'reduce' }], ['no JavaScript', { javaScriptEnabled: false }]]) {
      const lost = await openContext({ viewport: { width: 390, height: 844 }, ...options });
      const visitor = observe(await lost.newPage());
      if (way === 'no JavaScript') noScriptPages.add(visitor);
      await go(visitor, '404.html');
      const layers = visitor.locator('.portrait img');
      assert.deepEqual(await layers.evaluateAll((els) => els.map((el) => [el.className.split(' ').at(-1), el.complete && el.naturalWidth > 0])),
        [['portrait__ear--left', true], ['portrait__ear--right', true], ['portrait__base', true], ['portrait__blink', true]], way);
      const figure = visitor.locator('.portrait__base');
      assert.equal(await figure.isVisible(), true, way);
      assert.ok(await figure.evaluate((el) => { const box = el.getBoundingClientRect(); return box.width > 200 && Math.abs(box.width / box.height - el.naturalWidth / el.naturalHeight) < 0.02; }), `${way}: the proportions`);
      const moving = await visitor.locator('.portrait__body, .portrait__ear, .portrait__blink, .not-found__portrait').evaluateAll((els) => els.filter((el) => getComputedStyle(el).animationName !== 'none').length);
      if (way !== 'no JavaScript') assert.equal(moving, way === 'ordinary' ? 5 : 0, way);
      await noOverflow(visitor, `404, ${way}`);
      if (way === 'ordinary') {
        // Not observed: the browser itself reports the status as an error.
        const stray = await lost.newPage();
        const response = await stray.goto(new URL('missing/a/b/', base).href, { waitUntil: 'load' });
        assert.equal(response.status(), 404);
        assert.ok(await stray.locator('.portrait__base').evaluate((el) => el.complete && el.naturalWidth > 0), 'a deep address loses the picture');
      }
      await lost.close();
    }
  });
  await go(motion, productRoute);
  await scenario('messenger hover, press, keyboard focus and pill shape', async () => {
    for (const type of ['telegram', 'viber']) {
      const link = motion.locator(`#product-contact [data-${type}-link]`);
      await link.hover();
      assert.equal(await link.locator('svg').evaluate((el) => getComputedStyle(el).animationName), type === 'telegram' ? 'telegramFly' : 'viberRing');
      await motion.keyboard.press('Tab'); await link.focus();
      const focus = await link.evaluate((el) => {
        const s = getComputedStyle(el);
        return { width: s.outlineWidth, radius: parseFloat(s.borderRadius), color: s.outlineColor, surface: getComputedStyle(el.closest('.product-buy')).backgroundColor };
      });
      assert.equal(focus.width, '2px'); assert.ok(focus.radius > 100);
      assert.ok(contrast(focus.color, focus.surface) >= 3, `${type} focus contrast`);
      await shot(motion, `contact-${type}-focus`);
    }
    await motion.mouse.move(0, 0);
    const link = motion.locator('#product-contact [data-telegram-link]');
    await link.evaluate((el) => el.addEventListener('click', (e) => e.preventDefault()));
    await link.hover(); await motion.mouse.down(); await shot(motion, 'contact-pressed'); await motion.mouse.up();
  });
  await scenario('animation performance: pause/resume, hidden document, batched pointer and bounded filter wave', async () => {
    await motion.setViewportSize({ width: 1440, height: 1000 });
    await go(motion);
    await motion.waitForFunction(() => document.querySelector('.catalog-hero').classList.contains('is-live'));
    const loops = () => motion.locator('.catalog-hero').evaluate((el) => el.getAnimations({ subtree: true })
      .filter((animation) => animation.effect.getTiming().iterations === Infinity)
      .map((animation) => ({ name: animation.animationName, state: animation.playState, time: animation.currentTime, duration: animation.effect.getTiming().duration, delay: animation.effect.getTiming().delay })));
    const initial = await loops();
    assert.equal(initial.length, 9);
    assert.ok(initial.every((animation) => animation.state === 'running'));
    assert.deepEqual(initial.filter((animation) => animation.name === 'rackLedBlink').map(({ duration, delay }) => [duration, delay]).sort((a, b) => a[0] - b[0]), [[3400, 0], [4600, 1200], [5600, 2400]]);
    await motion.evaluate(() => scrollTo({ top: 2400, behavior: 'instant' }));
    await motion.waitForFunction(() => !document.querySelector('.catalog-hero').classList.contains('is-live'));
    const paused = await loops();
    assert.ok(paused.every((animation) => animation.state === 'paused'));
    await motion.waitForTimeout(250);
    assert.deepEqual((await loops()).map((animation) => animation.time), paused.map((animation) => animation.time));
    await motion.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await motion.waitForFunction(() => document.querySelector('.catalog-hero').classList.contains('is-live'));
    assert.ok((await loops()).every((animation, i) => animation.state === 'running' && animation.time >= paused[i].time));

    // Simulate the browser's visibility notification; assert CSS pauses all
    // loops without resetting their animation timelines.
    await motion.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await motion.waitForFunction(() => document.documentElement.classList.contains('motion-suspended'));
    assert.ok((await loops()).every((animation) => animation.state === 'paused'));
    await motion.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event('visibilitychange'));
    });
    assert.ok((await loops()).every((animation) => animation.state === 'running'));

    const pointer = await motion.locator('[data-parallax]').evaluate(async (scene) => {
      const original = scene.getBoundingClientRect.bind(scene);
      let reads = 0;
      scene.getBoundingClientRect = () => { reads++; return original(); };
      for (let i = 0; i < 240; i++) scene.dispatchEvent(new PointerEvent('pointermove', { clientX: 1100 + i / 10, clientY: 200 }));
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      scene.getBoundingClientRect = original;
      return { reads, transform: scene.querySelector('[data-parallax-layer]').style.transform, inherited: scene.style.getPropertyValue('--px') };
    });
    assert.ok(pointer.reads <= 1, `layout reads for 240 events: ${pointer.reads}`);
    assert.match(pointer.transform, /translate3d/);
    assert.equal(pointer.inherited, '');
    await motion.emulateMedia({ reducedMotion: 'reduce' });
    await motion.waitForFunction(() => getComputedStyle(document.querySelector('[data-parallax-layer]')).transform === 'none');
    await motion.emulateMedia({ reducedMotion: 'no-preference' });

    await motion.locator('[data-catalog-filter="featured"]').click();
    await motion.waitForTimeout(100);
    assert.equal(await motion.locator('.is-entering').evaluateAll((els) => els.every((el) => {
      const r = el.getBoundingClientRect(); return r.top < innerHeight + 120 && r.bottom > -120;
    })), true);
    await motion.locator('[data-catalog-filter="all"]').click();
    await motion.locator('[data-catalog-filter="featured"]').click();
    await motion.locator('[data-catalog-filter="all"]').click();
    await motion.waitForTimeout(1100);
    assert.equal(await motion.locator('.is-entering').count(), 0);
    assert.equal(await motion.locator('[data-catalog-item]:not([hidden])').count(), catalog.length);
    assert.equal(await motion.locator('[data-catalog-item].reveal-pending').count(), 0);
    await scrollToElement(motion, '[data-sla-mechanism]');
    await waitForReveal(motion, '.sla-preview__inner');
    const mechanism = motion.locator('[data-sla-mechanism]');
    assert.ok((await mechanism.boundingBox()).height > 200);
    assert.equal(await mechanism.locator('.sla-mechanism__moving').evaluate((el) => getComputedStyle(el).animationPlayState), 'running');
    await shot(motion, 'sla-mechanism-visible');
  });
  await scenario('Gecko/Blink parity: scroll progress, disclosure height and bounded gallery cross-fades', async () => {
    await go(motion, 'sla/');
    await motion.evaluate(() => scrollTo({ top: 700, behavior: 'instant' }));
    await motion.waitForTimeout(100);
    const progress = await motion.locator('.site-header').evaluate((el) => {
      const style = getComputedStyle(el, '::after');
      return { actual: new DOMMatrix(style.transform).a, expected: scrollY / (document.documentElement.scrollHeight - document.documentElement.clientHeight), opacity: style.opacity };
    });
    assert.ok(Math.abs(progress.actual - progress.expected) < 0.01, JSON.stringify(progress));
    assert.equal(progress.opacity, '1');
    const disclosure = motion.locator('.sla-faq__item').first();
    await scrollToElement(motion, '.sla-faq__item');
    const collapsed = (await disclosure.boundingBox()).height;
    const toggleHeights = async () => {
      await disclosure.locator('summary').click();
      // WebKit can still be on the first frame at 40 ms.
      return disclosure.evaluate(async (el) => {
        const heights = [];
        const start = performance.now();
        do {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          heights.push(el.getBoundingClientRect().height);
        } while (performance.now() - start < 390);
        return heights;
      });
    };
    const opening = await toggleHeights();
    const expanded = opening.at(-1);
    const intermediate = (height) => height > collapsed && height < expanded;
    assert.ok(opening.some(intermediate), `smooth opening: ${opening}`);
    const closing = await toggleHeights();
    assert.ok(closing.some(intermediate), `smooth closing: ${closing}`);
    assert.ok(Math.abs(closing.at(-1) - collapsed) < 1);
    await disclosure.locator('summary').click();
    await motion.waitForTimeout(40);
    await disclosure.locator('summary').click();
    await motion.waitForTimeout(400);
    assert.equal(await disclosure.getAttribute('open'), null);
    assert.equal(await motion.locator('.disclosure-sizing').count(), 0);
    await motion.emulateMedia({ reducedMotion: 'reduce' });
    await motion.waitForFunction(() => getComputedStyle(document.querySelector('.site-header'), '::after').opacity === '0.55');
    assert.equal(await motion.locator('.site-header').evaluate((el) => getComputedStyle(el, '::after').opacity), '0.55');
    await disclosure.locator('summary').click();
    await motion.waitForTimeout(100);
    assert.equal(await motion.locator('.disclosure-sizing').count(), 0);
    await motion.emulateMedia({ reducedMotion: 'no-preference' });
    await go(motion, productRoute);
    await motion.locator('[data-product-gallery]').evaluate((gallery) => {
      const thumbnails = gallery.querySelectorAll('[data-gallery-thumb]');
      for (let i = 0; i < 30; i++) thumbnails[i % thumbnails.length].click();
    });
    const count = await motion.locator('[data-gallery-main-image]').evaluate((el) => el.getAnimations().filter((a) => a.playState !== 'finished').length);
    assert.ok(count <= 1, `rapid gallery activation queued ${count} animations`);
  });
  await animated.close();

  await scenario('reduced motion: the first screen is whole from its first frame, switching the setting replays nothing', async () => {
    for (const width of [390, 1440]) {
      const calm = await openContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      // Frames are watched from the start of the document, not after networkidle.
      await calm.addInitScript(() => {
        window.faint = { frames: 0, lowest: 1 };
        const look = () => {
          const parts = document.querySelectorAll('.catalog-hero__title, .catalog-hero__actions, .catalog-hero__rack');
          if (parts.length === 3) {
            window.faint.frames++;
            for (const part of parts) window.faint.lowest = Math.min(window.faint.lowest, Number(getComputedStyle(part).opacity));
          }
          requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      });
      const visitor = observe(await calm.newPage());
      await visitor.goto(base, { waitUntil: 'commit' });
      await visitor.waitForFunction(() => window.faint?.frames > 30);
      assert.equal(await visitor.evaluate(() => window.faint.lowest), 1, `${width}px: first frames`);
      // The page is open for longer than its entrances take, from the moment they
      // began: over a slow network that is long after the document did. The rack's
      // lights are paused here and never begin.
      await visitor.waitForFunction(() => {
        const entrances = document.querySelector('.catalog-hero').getAnimations({ subtree: true }).filter((animation) => animation.effect.getTiming().iterations === 1 && animation.playState !== 'paused');
        return entrances.length > 0 && entrances.every(({ startTime }) => startTime !== null && document.timeline.currentTime - startTime > 1500);
      });
      for (const reducedMotion of ['no-preference', 'reduce']) {
        await visitor.emulateMedia({ reducedMotion });
        await visitor.waitForFunction((name) => getComputedStyle(document.querySelector('.leaf')).animationName === name, reducedMotion === 'reduce' ? 'none' : 'leafDrift');
        await visitor.evaluate(() => { window.faint.frames = 0; });
        await visitor.waitForFunction(() => window.faint.frames > 30);
      }
      assert.equal(await visitor.evaluate(() => window.faint.lowest), 1, `${width}px: the setting is switched`);
      await calm.close();
    }
  });

  await scenario('reduced motion: ambient effects and messenger hover are still', async () => {
    await page.setViewportSize({ width: 1440, height: 1000 }); await go(page);
    assert.equal(await page.locator('.portrait').count(), 0);
    assert.equal(await page.locator('.leaf').evaluateAll((els) => els.every((el) => getComputedStyle(el).animationName === 'none')), true);
    assert.equal(await page.locator('.catalog-hero__rack').evaluate((el) => getComputedStyle(el).transform), 'none');
    await go(page, productRoute); await page.locator('#product-contact [data-telegram-link]').hover();
    assert.equal(await page.locator('#product-contact [data-telegram-link] svg').evaluate((el) => getComputedStyle(el).animationName), 'none');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.__tanmekScrolls = [];
      const scroll = Element.prototype.scrollTo;
      Element.prototype.scrollTo = function (options, ...rest) {
        if (this.matches('.product-nav__track')) window.__tanmekScrolls.push(options.behavior);
        return scroll.call(this, options, ...rest);
      };
    });
    await go(page, productRoute);
    await scrollToElement(page, '#product-description');
    assert.equal(await page.evaluate(() => window.__tanmekScrolls.length > 0 && window.__tanmekScrolls.every((behavior) => behavior === 'auto')), true);
  });

  await scenario('touch screen: 44px targets, no sticky messenger hover, Viber sheet within viewport', async () => {
    const touch = await openContext({ viewport: { width: 320, height: 844 }, hasTouch: true, ...(engine === 'chromium' ? { isMobile: true } : {}) });
    const phone = observe(await touch.newPage());
    await go(phone, productRoute);
    assert.equal(await phone.evaluate(() => matchMedia('(hover: none) and (pointer: coarse)').matches), true);
    const controls = await phone.locator('#product-contact .contact-button, #product-contact .contact-copy, #product-contact .contact-browser').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    assert.ok(controls.every((height) => height >= 44));
    const link = phone.locator('#product-contact [data-viber-link]');
    await link.evaluate((el) => el.addEventListener('click', (event) => event.preventDefault()));
    await link.tap();
    assert.equal(await link.locator('svg').evaluate((el) => getComputedStyle(el).animationName), 'none');
    await phone.locator('[data-viber-support]').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    const box = await phone.locator('[data-viber-support]').boundingBox();
    assert.ok(box.y >= 0 && box.y + box.height <= 845 && box.width <= 320, JSON.stringify(box));
    await shot(phone, 'viber-touch-320');
    await touch.close();
  });

  await scenario('blocked web fonts: fallback typography remains readable and within 320px', async () => {
    const fonts = await openContext({ viewport: { width: 320, height: 844 }, reducedMotion: 'reduce' });
    await fonts.route('https://fonts.googleapis.com/**', (route) => route.fulfill({ contentType: 'text/css', body: '' }));
    const fallbackFonts = observe(await fonts.newPage());
    for (const route of ['', productRoute, 'sla/']) {
      await go(fallbackFonts, route);
      await noOverflow(fallbackFonts, `fallback fonts: ${route}`);
    }
    await shot(fallbackFonts, 'fallback-fonts-320');
    await fonts.close();
  });

  await scenario('failed product image: local placeholder and recovery on another thumbnail', async () => {
    const images = await openContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await images.route(product.images[0], (route) => route.fulfill({ contentType: 'image/webp', body: 'invalid image for QA' }));
    const imagePage = observe(await images.newPage());
    await go(imagePage, productRoute);
    await imagePage.waitForFunction(() => document.querySelector('[data-gallery-main-image]').src.endsWith('images/product-placeholder.svg'));
    await imagePage.locator('[data-gallery-thumb]').nth(1).click();
    await imagePage.waitForFunction(() => { const image = document.querySelector('[data-gallery-main-image]'); return image.complete && image.naturalWidth > 0 && !image.src.endsWith('product-placeholder.svg'); });
    await images.close();
  });

  await scenario('product photos: originals wait for the zoom, a late photo never replaces the last choice', async () => {
    const heavy = JSON.parse(await readFile(new URL('../src/data/products/product-40.json', import.meta.url), 'utf8'));
    const photos = await openContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const gallery = observe(await photos.newPage());
    const originals = [];
    // A small stand-in: the request matters here, not its ten megabytes.
    const body = await readFile(new URL('../public/images/products/p42/pi-zero-2w-case-top-preview.png', import.meta.url));
    for (const original of heavy.images) await photos.route(original, (route) => {
      originals.push(original);
      return route.fulfill({ contentType: 'image/png', body });
    });
    const shown = () => gallery.locator('[data-gallery-main-image], [data-gallery-dialog-image]').evaluateAll((images) => images.map((image) => image.naturalWidth > 0 && image.currentSrc));
    const zoomShows = (src) => gallery.waitForFunction((src) => { const image = document.querySelector('[data-gallery-dialog-image]'); return image.complete && image.currentSrc === src; }, src);
    await go(gallery, `products/${heavy.slug}/`);
    await gallery.locator('[data-gallery-thumb]').nth(1).click();
    await gallery.waitForFunction(() => !document.querySelector('[data-gallery-pending]'));
    assert.deepEqual(originals, [], 'originals requested before the zoom');
    await gallery.locator('[data-gallery-open]').click();
    await zoomShows(heavy.images[1]);
    assert.deepEqual(originals, [heavy.images[1]], 'the zoom needs exactly one original');

    let answer;
    const late = new Promise((resolve) => { answer = resolve; });
    await photos.route(product.images[1], async (route) => { await late; await route.continue(); });
    await gallery.goto(new URL(productRoute, base).href, { waitUntil: 'domcontentloaded' });
    await gallery.waitForFunction(() => document.querySelector('[data-gallery-initialized]') && document.querySelector('[data-gallery-main-image]').naturalWidth > 0);
    await gallery.locator('[data-gallery-thumb]').nth(1).click();
    await gallery.locator('[data-gallery-open]').click();
    await zoomShows(product.images[0]);
    assert.deepEqual(await shown(), [product.images[0], product.images[0]], 'the previous photo stays until the next one is ready');
    await gallery.keyboard.press('ArrowRight'); await gallery.keyboard.press('ArrowRight');
    await zoomShows(product.images[3]);
    const answered = gallery.waitForResponse(product.images[1]);
    answer(); await (await answered).finished(); await gallery.waitForTimeout(300);
    assert.deepEqual(await shown(), [product.images[3], product.images[3]]);
    assert.equal(await gallery.locator('[data-gallery-current]').textContent(), '4');
    assert.equal(await gallery.locator('[data-gallery-thumb]').nth(3).getAttribute('aria-current'), 'true');
    assert.match(await gallery.locator('[data-gallery-main-image]').getAttribute('alt'), / 4$/);
    await photos.close();
  });

  await scenario('zoomed photo: whole in the window, the original takes the room of its copy, a small photo keeps its size', async () => {
    const [mixed, portrait] = await Promise.all([31, 39].map(async (n) => JSON.parse(await readFile(new URL(`../src/data/products/product-${n}.json`, import.meta.url), 'utf8'))));
    const zoom = await openContext({ viewport: { width: 1920, height: 1080 } });
    const gallery = observe(await zoom.newPage());
    let answer, late;
    const holdOriginals = () => { late = new Promise((resolve) => { answer = resolve; }); };
    for (const original of mixed.images) await zoom.route(original, async (route) => { await late; await route.continue(); });
    // The real portrait is 2268×4032; only its proportions matter here.
    for (const original of portrait.images) await zoom.route(original, async (route) => { await late; await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="2268" height="4032"/>' }); });
    const room = async (file) => {
      await gallery.waitForFunction((file) => { const image = document.querySelector('[data-gallery-dialog-image]'); return image.complete && image.naturalWidth > 0 && image.currentSrc === file; }, file);
      return gallery.locator('[data-gallery-dialog-image]').evaluate((image) => {
        const dialog = image.closest('dialog'), padding = parseFloat(getComputedStyle(dialog).paddingTop);
        return { width: image.offsetWidth, height: image.offsetHeight, fits: image.offsetWidth <= dialog.clientWidth - 2 * padding && image.offsetHeight <= dialog.clientHeight - 2 * padding, full: image.offsetHeight === dialog.clientHeight - 2 * padding };
      });
    };
    const zoomed = async (item, index) => {
      const copy = await room(photoSources(item.images[index]).frame.src);
      answer();
      assert.deepEqual(await room(item.images[index]), copy, `${item.sku}#${index + 1} moved when its original arrived`);
      assert.ok(copy.fits, `${item.sku}#${index + 1} is cut off`);
      holdOriginals();
      return copy;
    };
    holdOriginals();
    await go(gallery, `products/${mixed.slug}/`);
    await gallery.locator('[data-gallery-open]').click();
    const small = { width: 976, height: 732, fits: true, full: false };
    assert.deepEqual(await zoomed(mixed, 0), small);
    await gallery.keyboard.press('ArrowRight');
    assert.ok((await zoomed(mixed, 1)).full, 'a copy that may be reduced gets the whole window');
    await gallery.keyboard.press('ArrowLeft'); answer();
    assert.deepEqual(await room(mixed.images[0]), small, 'a small photo after a large one');
    holdOriginals();
    await go(gallery, `products/${portrait.slug}/`);
    await gallery.locator('[data-gallery-open]').click();
    assert.ok((await zoomed(portrait, 0)).full, 'the portrait uses the whole height');
    await zoom.close();
  });

  const noJs = await openContext({ javaScriptEnabled: false, viewport: { width: 320, height: 844 } });
  const native = observe(await noJs.newPage());
  noScriptPages.add(native);
  await scenario('no JavaScript: all products, native mobile menu, contacts, gallery links and SLA fallback', async () => {
    await go(native);
    assert.equal(await native.locator('.portrait').count(), 0);
    assert.equal(await native.locator('[data-catalog-item]').count(), catalog.length);
    assert.equal(await native.locator('.reveal-pending').count(), 0);
    assert.equal(await native.locator('.site-header__burger').isVisible(), false, 'do not expose an inert burger without JS');
    await native.locator('.site-header__native-menu summary').click();
    assert.equal(await native.locator('.site-header__native-menu nav').isVisible(), true);
    assert.equal(await native.locator('.site-header__native-menu nav a').count(), 6);
    // Firefox's screenshot font wait uses the same disabled JS promise queue.
    if (engine !== 'firefox') await shot(native, 'no-js-menu');
    await go(native, productRoute);
    assert.equal(await native.locator('#product-contact [data-contact-copy]').isVisible(), false);
    assert.ok((await native.locator('[data-gallery-open]').getAttribute('href')).startsWith('https://'));
    await native.locator('#contacts details summary').click();
    assert.match(await native.locator('#contacts details').textContent(), /380.*98.*907.*30.*72/);
    await noOverflow(native, 'no JS product');
    await go(native, 'sla/');
    assert.equal(await native.locator('[data-sla-basic] [data-telegram-link]').isVisible(), true);
    assert.equal(await native.locator('[data-sla-form]').isVisible(), false);
  });
  await noJs.close();

  assert.ok(results.length > 0, `--only=${only} matches no scenario`);
  if (short && !only) for (const part of KEY_ACTIONS) assert.ok(results.some((name) => name.startsWith(part)), `no key action "${part}"`);
  assert.deepEqual(pageErrors, [], 'browser runtime errors');
  assert.deepEqual(consoleErrors, [], 'browser console errors');
  assert.deepEqual(failedRequests, [], 'failed network requests');
  passed = true;
  console.log(`PASS: ${results.length} scenarios. Screenshots: ${output}`);
} finally {
  await writeFile(path.join(output, 'results.json'), JSON.stringify({ status: passed ? 'passed' : 'failed', engine, browser: browser.version(), linksTakeTab, functionalOnly: process.argv.includes('--functional-only'), short, only, results, pageErrors, consoleErrors, failedRequests, cancelledFontRequests }, null, 2));
  await browser.close();
  server?.close();
}
