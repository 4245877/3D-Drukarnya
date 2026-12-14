import { Director } from './director';
import { connectInput } from './input';
import { poster } from './expressions';
import { draw } from './render';

function mount(host: HTMLElement) {
  const image = host.querySelector('img');
  const canvas = host.querySelector('canvas');
  if (!image || !canvas || typeof Path2D === 'undefined') return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const life = new AbortController();
  const signal = life.signal;
  const director = new Director();
  let input: AbortController | undefined;
  let frame = 0;
  let last = 0;
  let requested = 0;
  let visible = !('IntersectionObserver' in window);
  let frozen = false;
  let lost = false;
  let width = host.clientWidth;
  let slowFrames = 0;
  let economy = false;

  function paint(pose: ReturnType<typeof poster>) {
    const density = economy ? 1 : Math.min(2.5, Math.max(1.5, devicePixelRatio));
    const pixels = Math.min(economy ? 720 : 1280, Math.max(1, Math.round(width * density)));
    if (canvas!.width !== pixels) canvas!.width = canvas!.height = pixels;
    draw(context!, pose);
    // A complete frame replaces the complete poster in the same paint.
    if (!host.hasAttribute('data-painted')) host.setAttribute('data-painted', '');
  }

  function tick(now: number) {
    const gap = now - requested;
    if (requested && !economy) {
      slowFrames = Math.max(0, slowFrames + (gap > 26 ? 2 : -1));
      if (slowFrames > 26) economy = true;
    }
    requested = now;
    // Cap high-refresh displays. Fall back to 30 Hz under sustained pressure.
    if (!last || now - last >= (economy ? 30 : 14)) {
      try {
        paint(director.step(last ? (now - last) / 1000 : 0));
      } catch {
        dispose();
        return;
      }
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }

  function pause() {
    if (frame) cancelAnimationFrame(frame);
    frame = last = requested = 0;
    input?.abort();
    input = undefined;
    host.removeAttribute('data-running');
  }

  function sync() {
    if (signal.aborted) return;
    if (frozen || document.hidden || lost || !visible || reduce.matches || !width) {
      pause();
      if (lost || reduce.matches) {
        host.removeAttribute('data-painted');
        // Recover from a failed poster request with exactly one static draw.
        if (!lost && image!.complete && !image!.naturalWidth && width && visible && !document.hidden && !frozen) {
          try { paint(poster()); } catch { dispose(); }
        }
      }
    } else if (!frame) {
      input = new AbortController();
      connectInput(host, director, input.signal);
      host.setAttribute('data-running', '');
      frame = requestAnimationFrame(tick);
    }
  }

  const viewport = 'IntersectionObserver' in window ? new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    sync();
  }) : undefined;
  const resize = 'ResizeObserver' in window ? new ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    sync();
  }) : undefined;

  function dispose() {
    pause();
    life.abort();
    viewport?.disconnect();
    resize?.disconnect();
    host.removeAttribute('data-painted');
    canvas!.width = canvas!.height = 1;
  }

  viewport?.observe(host);
  resize?.observe(host);
  if (!resize) window.addEventListener('resize', () => { width = host.clientWidth; sync(); }, { signal });
  image.addEventListener('error', sync, { signal });
  image.addEventListener('load', sync, { signal });
  reduce.addEventListener('change', sync, { signal });
  document.addEventListener('visibilitychange', sync, { signal });
  canvas.addEventListener('contextlost', () => { lost = true; sync(); }, { signal });
  canvas.addEventListener('contextrestored', () => { lost = false; sync(); }, { signal });
  window.addEventListener('pagehide', event => {
    if (!event.persisted) return dispose();
    frozen = true;
    sync();
  }, { signal });
  window.addEventListener('pageshow', () => { frozen = false; sync(); }, { signal });
  sync();
}

document.querySelectorAll<HTMLElement>('[data-portrait]').forEach(mount);
