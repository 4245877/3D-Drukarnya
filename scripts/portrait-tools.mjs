import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { once } from 'node:events';
import { preview } from './portrait-preview.mjs';
import { BASE_PATH } from '../src/data/site.config.mjs';

export async function withBrowser(engine, run) {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.TANMEK_PLAYWRIGHT_MODULE || 'playwright');
  const executablePath = process.env.TANMEK_BROWSER_PATH || (engine === 'chromium' ? [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
  ].find(existsSync) : undefined);
  const browser = await playwright[engine].launch({ executablePath, headless: true });
  const server = preview().listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    await run(browser, origin + BASE_PATH, origin + '/studio/');
  } finally {
    server.close();
    await browser.close();
  }
}
