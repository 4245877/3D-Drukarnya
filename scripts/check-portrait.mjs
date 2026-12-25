// The portrait of the 404 page as buyers see it: its layers, motion, reduced
// motion, no JavaScript. The scenarios live in check-ui.mjs; this runs them over
// dist/ in every engine, or in the one TANMEK_BROWSER names. The canvas
// experiment has a check of its own, check-portrait-studio.mjs.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const engines = process.env.TANMEK_BROWSER ? [process.env.TANMEK_BROWSER] : ['chromium', 'firefox', 'webkit'];
for (const engine of engines) {
  console.log(engine);
  const { status } = spawnSync(process.execPath, [fileURLToPath(new URL('check-ui.mjs', import.meta.url)), '--short', '--only=404 portrait'], {
    stdio: 'inherit', env: { ...process.env, TANMEK_BROWSER: engine },
  });
  if (status !== 0) process.exitCode = 1;
}
