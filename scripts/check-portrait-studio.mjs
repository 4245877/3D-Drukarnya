// The canvas experiment (portrait-studio.html, src/scripts/portrait/). The 404
// page shows WebP layers instead, see check-portrait.mjs, so its canvas part runs
// only over a build that has the canvas; the drawing itself is always checked.
// Archiving it must leave portrait-preview.mjs in place: `check:ui --short` and
// check-portrait.mjs serve dist/ with it.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { withBrowser } from './portrait-tools.mjs';

const engines = process.env.TANMEK_BROWSER ? [process.env.TANMEK_BROWSER] : ['chromium', 'firefox', 'webkit'];
const root = '.portrait.tmp';
const onPage = (await readFile(new URL('../dist/404.html', import.meta.url), 'utf8').catch(() => '')).includes('data-portrait');
const shot = (page, path) => page.screenshot({ path: root + '/' + path + '.png' });
const ready = page => page.waitForSelector('[data-running][data-painted] canvas');
const read = page => page.evaluate(() => {
  const host = document.querySelector('[data-portrait]');
  const canvas = host.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const pixels = ctx?.getImageData(0, 0, w, w).data;
  // Actual pixels of the irises, independent of the input handler or pose object.
  let x = 0, count = 0;
  for (let j = Math.floor(w * .32); pixels && j < w * .61; j += 2) {
    for (let i = Math.floor(w * .23); i < w * .77; i += 2) {
      const k = 4 * (j * w + i);
      if (pixels[k] > 140 && pixels[k + 2] > pixels[k + 1] + 7 && pixels[k] > pixels[k + 2] + 35) {
        x += i; count++;
      }
    }
  }
  return { x: count ? x / count / w : null, count, width: w, draws: window.sample.length,
    running: host.hasAttribute('data-running'), painted: host.hasAttribute('data-painted') };
});

async function test(browser, base, studio, engine) {
  const errors = [];
  const results = { engine, version: browser.version(), onPage, layouts: [], errors };
  const log = name => console.log(engine, name);
  const watch = page => page.on('pageerror', error => errors.push(error.message));
  if (onPage) await testPage(browser, base, engine, { results, log, watch });
  else log('SKIPPED: this build has no canvas on its 404 page');
  await testDrawing(browser, studio, { results, log, watch });
  assert.deepEqual(errors, []);
  await writeFile(root + '/' + engine + '.json', JSON.stringify(results, null, 2));
  log('PASS ' + JSON.stringify(results.rig));
}

async function testPage(browser, base, engine, { results, log, watch }) {
  const record = async page => {
    watch(page);
    await page.addInitScript(() => {
      window.sample = [];
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        if (this.canvas.closest('[data-portrait]')) window.sample.push(performance.now());
        return clear.apply(this, args);
      };
    });
  };
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  await record(page);
  const assets = [];
  page.on('request', r => { if (/raphtalia/i.test(r.url())) assets.push(r.url().split('/').at(-1)); });
  const go = async (route, status) => {
    const response = await page.goto(base + route);
    assert.equal(response.status(), status);
    await ready(page);
    assert.equal(await page.locator('[data-attention]').first().evaluate(el => el.href), base);
    assert.equal(await page.locator('[data-attention]').last().evaluate(el => el.href), base + '#order-title');
  };
  await go('404.html', 200);
  assert.equal(assets.filter(a => a.endsWith('.webp')).length, 1);
  assert.equal(assets.filter(a => a.endsWith('.js')).length, 1);
  results.assets = [...assets];
  await go('123', 404);
  await go('missing/a/b/', 404);
  await page.waitForTimeout(1000);
  await shot(page, engine + '-desktop');
  const initial = results.initial = await read(page);
  assert.ok(initial.count > 0);
  const links = page.locator('[data-attention]');
  await links.first().hover();
  await page.waitForTimeout(415);
  const glance = results.glance = await read(page);
  assert.ok(glance.x && glance.x < initial.x - .021, 'gaze moved to catalog ' + JSON.stringify({ initial, glance }));
  await page.waitForTimeout(520);
  const smile = results.smile = await read(page);
  assert.ok(smile.count < initial.count * .15, 'a held catalog hover reaches a closed-eye smile');
  await shot(page, engine + '-smile');
  await page.mouse.move(2, 2);
  await links.first().focus();
  await page.keyboard.press('Tab');
  results.tabSelectedLink = await links.last().evaluate(el => document.activeElement === el);
  // WebKit on Windows skips ordinary anchors with the default Tab preference.
  // Keep keyboard modality, then test focus-visible on the intended link.
  if (engine === 'webkit' && !results.tabSelectedLink) await links.last().focus();
  assert.equal(await links.last().evaluate(el => el.matches(':focus-visible')), true);
  await page.waitForTimeout(740);
  let focus = await read(page);
  if (focus.count < initial.count / 2) { await page.waitForTimeout(290); focus = await read(page); }
  results.focus = focus;
  assert.ok(focus.x && focus.x < initial.x - .021, 'keyboard attention');
  await shot(page, engine + '-focus');
  await links.last().blur();
  for (let i = 0; i < 20; i++) await page.mouse.move(185 + (i % 2) * 280, 452);
  await page.mouse.move(1, 1);
  await page.waitForTimeout(1500);
  let neutral = await read(page);
  if (neutral.count < initial.count / 2) { await page.waitForTimeout(420); neutral = await read(page); }
  assert.ok(neutral.x && Math.abs(neutral.x - initial.x) < .025, 'returned to neutral');
  log('routes, mouse, keyboard and interruptions');

  await page.evaluate(() => { window.sample.length = 0; });
  await page.waitForTimeout(Number(process.env.PORTRAIT_SAMPLE_MS || 4000));
  results.timing = await page.evaluate(() => {
    const a = window.sample, delta = a.slice(1).map((v, i) => v - a[i]).sort((x, y) => x - y);
    return { draws: a.length, elapsed: a.at(-1) - a[0], meanHz: 1000 * (a.length - 1) / (a.at(-1) - a[0]),
      p50: delta[Math.floor(delta.length * .5)], p95: delta[Math.floor(delta.length * .95)],
      over34: delta.filter(n => n > 34).length };
  });
  assert.ok(results.timing.draws > 10);
  log(JSON.stringify(results.timing));
  await page.setViewportSize({ width: 1440, height: 385 });
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
  await page.waitForSelector('[data-portrait]:not([data-running])', { state: 'attached' });
  const paused = await read(page);
  await page.waitForTimeout(300);
  assert.equal((await read(page)).draws, paused.draws);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await ready(page);
  // Synthetic visibility change is explicit here. Also exercise a real Chromium
  // lifecycle transition independently of this event.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  const hidden = await read(page);
  await page.waitForTimeout(260);
  assert.ok(!hidden.running && hidden.draws === (await read(page)).draws);
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await ready(page);
  if (engine === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await page.evaluate(() => {
      window.states = [];
      document.addEventListener('visibilitychange', () => window.states.push([document.hidden, !!document.querySelector('[data-running]')]));
    });
    // Playwright's default focus emulation otherwise forces document.hidden=false.
    await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
    const foreground = await page.context().newPage();
    await foreground.bringToFront();
    await session.send('Page.setWebLifecycleState', { state: 'frozen' });
    await new Promise(resolve => setTimeout(resolve, 310));
    await session.send('Page.setWebLifecycleState', { state: 'active' });
    await page.bringToFront();
    await foreground.close();
    await page.waitForTimeout(300);
    results.lifecycle = await page.evaluate(() => window.states);
    if (results.lifecycle.length) {
      assert.ok(results.lifecycle.some(([hidden, running]) => hidden && !running));
    } else log('CDP freeze issued no visibilitychange in headless mode. Synthetic check only.');
    await ready(page);
    await session.detach();
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => !document.querySelector('[data-painted]'));
  assert.equal((await read(page)).running, false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await ready(page);
  await page.evaluate(() => {
    const canvas = document.querySelector('.portrait canvas');
    canvas.dispatchEvent(new Event('contextlost'));
  });
  assert.equal((await read(page)).painted, false);
  await page.evaluate(() => document.querySelector('.portrait canvas').dispatchEvent(new Event('contextrestored')));
  await ready(page);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  assert.equal((await read(page)).running, false);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  await ready(page);
  log('visibility, scrolling, reduced motion, cache and context restoration');
  await context.close();

  for (const [width, height, dpr] of [[320, 710, 1], [390, 844, 3], [768, 1024, 2], [844, 390, 2], [979, 760, 1.25], [2560, 1440, 1]]) {
    const touch = width < 900;
    const tab = await browser.newPage({ viewport: { width, height }, hasTouch: touch, deviceScaleFactor: dpr,
      ...(touch && engine !== 'firefox' ? { isMobile: true } : {}) });
    await record(tab);
    await tab.goto(base + '123');
    await ready(tab);
    await tab.waitForTimeout(760);
    const bounds = await tab.evaluate(() => {
      const a = document.querySelector('.not-found__actions').getBoundingClientRect();
      const c = document.querySelector('.portrait').getBoundingClientRect();
      const footer = document.querySelector('.site-footer').getBoundingClientRect();
      return { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, w: c.width, y: c.top,
        overflow: document.documentElement.scrollWidth - innerWidth, fits: c.left >= 0 && c.right <= innerWidth + .5 &&
          (a.right <= c.left + .5 || a.bottom <= c.top + .5) && Math.abs(c.width - c.height) < .5,
        overlap: c.bottom - footer.top };
    });
    assert.ok(bounds.fits && bounds.overflow <= 0 && bounds.overlap > 0 && bounds.overlap < .19 * bounds.w, JSON.stringify(bounds));
    results.layouts.push(bounds);
    if (engine === 'chromium' || width === 390) await shot(tab, engine + '-' + width);
    if (width === 390) {
      const link = tab.locator('[data-attention]').first();
      await link.evaluate(el => el.addEventListener('click', event => event.preventDefault(), { once: true }));
      await link.tap();
      await tab.waitForTimeout(980);
      const tap = await read(tab);
      assert.ok(tap.x && Math.abs(tap.x - .47) < .045, 'no sticky touch response ' + JSON.stringify(tap));
      await link.tap();
      await tab.waitForURL(base);
    }
    await tab.close();
  }
  log('layout, DPR and touch');
  for (const mode of ['noscript', 'reduce', 'no-canvas', 'no-engine', 'no-image', 'no-image-static', 'slow']) {
    const tab = await browser.newPage({ javaScriptEnabled: mode !== 'noscript',
      reducedMotion: ['reduce', 'no-image-static'].includes(mode) ? 'reduce' : 'no-preference' });
    await record(tab);
    if (mode === 'no-engine') await tab.route('**/*RaphtaliaPortrait*.js', route => route.abort());
    if (mode.startsWith('no-image')) await tab.route('**/raphtalia-*.webp', route => route.abort());
    if (mode === 'no-canvas') await tab.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (...args) {
        return this.closest('[data-portrait]') ? null : get.apply(this, args);
      };
    });
    if (mode === 'slow') await tab.route('**/*RaphtaliaPortrait*.js', async route => {
      await new Promise(resolve => setTimeout(resolve, 1400));
      await route.continue();
    });
    await tab.goto(base + '404.html', { waitUntil: 'commit' });
    await tab.waitForSelector('[data-attention]');
    if (['slow', 'noscript', 'reduce', 'no-canvas', 'no-engine'].includes(mode)) {
      await tab.waitForSelector('.portrait__base');
      if (mode !== 'noscript') await tab.waitForFunction(() => document.querySelector('.portrait__base').complete);
      assert.ok(await tab.locator('.portrait__base').evaluate(el => el.naturalWidth > 0 && el.naturalWidth === el.naturalHeight));
      if (mode !== 'slow') await tab.waitForLoadState();
      assert.equal(await tab.locator('[data-painted]').count(), 0);
      if (mode === 'slow') await ready(tab);
    } else {
      await tab.waitForSelector('[data-painted] canvas');
      const state = await read(tab);
      assert.ok(state.count > 0 && state.running === (mode === 'no-image'));
    }
    await tab.close();
  }
  log('fallbacks and loading');
}

async function testDrawing(browser, studio, { results, watch }) {
  const lab = await browser.newPage();
  watch(lab);
  await lab.goto(studio);
  results.rig = await lab.evaluate(async () => {
    const { Director, eyelid } = await import('./director');
    const { expression, moods, poster } = await import('./expressions');
    const { exposures } = await import('./sheets');
    const { draw } = await import('./render');
    const check = (condition, reason) => { if (!condition) throw Error(reason); };
    const ctx = document.querySelector('canvas').getContext('2d');
    ctx.canvas.width = ctx.canvas.height = 400;
    const poses = Object.keys(moods).map(key => expression(key));
    check(poses.length >= 11, 'expressions');
    check(exposures.length === 73, 'exposure count');
    poses.push(...exposures.map(({ pose }) => pose));
    for (const yaw of [-1, 0, 1]) for (const pitch of [-1, 1]) for (const roll of [-.085, .085]) {
      poses.push({ ...poster(), yaw, pitch, roll, leftEar: -.155, rightEar: -.155 });
    }
    for (let n = 0; n <= 14; n++) poses.push({ ...poster(), blink: eyelid(n * .016) });
    let minTop = 400;
    for (const pose of poses) {
      draw(ctx, pose);
      const bytes = ctx.getImageData(0, 0, 400, 400).data;
      const alpha = (x, y) => bytes[(400 * y + x) * 4 + 3];
      const first = bytes.findIndex((v, i) => i % 4 === 3 && v > 100);
      minTop = Math.min(minTop, Math.floor(first / 1600));
      for (let y = 86; y < 365; y += 2) for (let x = 126; x < 274; x += 2)
        check(alpha(x, y) > 250, 'void at ' + x + ',' + y);
    }
    check(minTop > 0, 'cropped ear ' + minTop);
    const d = new Director(() => .12);
    let previous = 0, closed = 0, doubles = 0, last = -500;
    for (let i = 0; i < 60 * 60 * 12; i++) {
      if (i % 280 === 0) d.attend({ mood: 'friendly', x: -.84, y: .25 });
      if (i % 280 === 140) d.attend();
      const pose = d.step(1 / 60);
      check(Object.values(pose).every(v => Number.isFinite(v) && Math.abs(v) <= 1), 'channel out of range');
      check(Math.abs(pose.yaw - previous) < .055, 'yaw jump');
      previous = pose.yaw;
      if (pose.blink === 1 && i - last > 5) { if (i - last < 30) doubles++; closed++; last = i; }
    }
    check(doubles > 0, 'double blink missing');
    return { poses: poses.length, minTop, virtualMinutes: 12, closed, doubles };
  });
  await lab.close();
}

await mkdir(root, { recursive: true });
for (const engine of engines) await withBrowser(engine, (...args) => test(...args, engine));
