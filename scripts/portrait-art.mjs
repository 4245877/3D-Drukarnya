// Export both no-script sizes from the exact same renderer as the live canvas.
// Uses the optional QA installation of Playwright and Astro's Sharp.
import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { withBrowser } from './portrait-tools.mjs';

await withBrowser('chromium', async (browser, _base, studio) => {
  const page = await browser.newPage();
  await page.goto(studio);
  const png = await page.evaluate(async () => {
    const { draw } = await import('./render');
    const { poster } = await import('./expressions');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 3000;
    draw(canvas.getContext('2d'), poster());
    return canvas.toDataURL();
  });
  const image = Buffer.from(png.split(',')[1], 'base64');
  await mkdir('.portrait.tmp', { recursive: true });
  await writeFile('.portrait.tmp/master-3000.png', image);
  for (const width of [560, 920]) {
    const { size } = await sharp(image).resize(width).webp({ quality: 89, effort: 6, smartSubsample: true })
      .toFile(`public/images/brand/raphtalia-${width}.webp`);
    console.log(width, size);
  }
});
