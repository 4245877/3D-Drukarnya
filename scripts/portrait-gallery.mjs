// Offline contact sheets and GIF. No atlas or development controls ship in dist.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { withBrowser } from './portrait-tools.mjs';

const dir = 'docs/portrait/';
await mkdir(dir, { recursive: true });
const bytes = url => Buffer.from(url.split(',')[1], 'base64');

await withBrowser('chromium', async (browser, _base, studio) => {
  const page = await browser.newPage();
  await page.goto(studio);
  await page.selectOption('#series', '9');
  await page.locator('#phase input').press('End');
  assert.equal(await page.locator('#phase output').textContent(), '16 / 16');
  await page.click('#play');
  await page.waitForFunction(() => document.querySelector('#phase input').value !== '15');
  await page.click('#reset');
  assert.equal(await page.locator('#series').inputValue(), '-1');
  const { sheets, frames, atlas } = await page.evaluate(async () => {
    const { draw } = await import('./render');
    const { expression } = await import('./expressions');
    const { exposures } = await import('./sheets');
    const { Director } = await import('./director');
    const make = (w, h, clear = false) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext('2d');
      if (!clear) {
        c.fillStyle = '#fbf6ee';
        c.fillRect(0, 0, w, h);
      }
      c.imageSmoothingQuality = 'high';
      c.fillStyle = '#5a3327';
      c.font = '500 21px "Segoe UI", sans-serif';
      c.textAlign = 'center';
      return c;
    };
    const art = make(896, 896, true);
    const cell = (c, pose, x, y, size, label) => {
      draw(art, pose);
      c.drawImage(art.canvas, x, y, size, size);
      if (label) c.fillText(label, x + size / 2, y + size + 29);
    };
    const emotions = make(4 * 360, 3 * 414);
    [...document.querySelector('#mood').options].forEach(({ value, text }, i) => {
      cell(emotions, expression(value), i % 4 * 360, Math.floor(i / 4) * 414, 360, text);
    });
    cell(emotions, exposures.find(f => f.pose.wink).pose, 1080, 828, 360, 'Приветствие');
    const phases = make(6 * 272, 3 * 322);
    const at = [0, 1, 2, 3, 4, 5, 14, 15, 16, 17, 18, 19];
    at.forEach((n, i) => {
      const { pose, name, i: k } = exposures[n];
      cell(phases, pose, i % 6 * 272, Math.floor(i / 6) * 322, 272, name + ' · ' + (k + 1));
    });
    const director = new Director(() => .47);
    for (let i = 0; i < 60; i++) director.step(1 / 60);
    director.attend({ mood: 'friendly', x: -.85, y: .19 });
    const points = [1, 16, 32, 48, 63, 99];
    for (let i = 1; i <= 99; i++) {
      const pose = director.step(1 / 60);
      if (points.includes(i)) cell(phases, pose, points.indexOf(i) * 272, 644, 272,
        'Каталог · ' + Math.round(i * 1000 / 60) + ' мс');
    }
    const grid = make(8 * 320, 11 * 320, true);
    const contact = make(8 * 185, 11 * 227);
    contact.textAlign = 'left';
    const atlas = { size: 320, columns: 8, rows: 11, frames: [] };
    let row = -1;
    const frames = exposures.map(({ name, i, duration, pose }) => {
      const col = i % 8;
      if (!col) {
        row++;
        contact.fillStyle = '#f1e6da';
        contact.fillRect(0, row * 227, 1480, 42);
        contact.fillStyle = '#5a3327';
        contact.fillText(name + (i ? '  ·  9–16' : ''), 14, row * 227 + 29);
      }
      cell(grid, pose, 320 * col, 320 * row, 320);
      cell(contact, pose, 185 * col, 227 * row + 42, 185);
      atlas.frames.push({ name, col, row, duration });
      const frame = make(448, 502);
      frame.font = '500 25px "Segoe UI", sans-serif';
      cell(frame, pose, 0, 0, 448);
      frame.fillText(name, 224, 483);
      return frame.canvas.toDataURL();
    });
    const sheets = { emotions, phases, atlas: grid, contact };
    return { sheets: Object.entries(sheets).map(([k, c]) => [k, c.canvas.toDataURL()]), frames, atlas };
  });
  for (const [name, data] of sheets) {
    await sharp(bytes(data)).png({ compressionLevel: 9 }).toFile(dir + name + '.png');
  }
  await writeFile(dir + 'atlas.json', JSON.stringify(atlas, null, 2) + '\n');
  const raw = [];
  for (const data of frames) raw.push(await sharp(bytes(data)).ensureAlpha().raw().toBuffer());
  const delay = atlas.frames.map(f => f.duration);
  const pageHeight = 502;
  await sharp(Buffer.concat(raw), { raw: { width: 448, height: pageHeight * raw.length, pageHeight, channels: 4 } })
    .gif({ delay, loop: 0, effort: 5, dither: 0, keepDuplicateFrames: true }).toFile(dir + 'series.gif');
  const info = await sharp(dir + 'series.gif', { animated: true }).metadata();
  assert.equal(info.pages, frames.length);
  assert.deepEqual(info.delay, delay);
  console.log(info.pages, 'frames,', delay.reduce((sum, t) => sum + t), 'ms');
});
