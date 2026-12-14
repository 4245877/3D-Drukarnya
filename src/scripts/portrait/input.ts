import type { Action, Director } from './director';
import { clamp } from './pose';

// Keyboard focus has priority. Touch never enters a persistent hover state.
// The portrait is transparent to hit testing. No link is intercepted.
export function connectInput(host: HTMLElement, director: Director, signal: AbortSignal) {
  const scene = host.closest<HTMLElement>('.not-found');
  if (!scene) return;
  const options = { passive: true, signal };
  let hover: HTMLAnchorElement | undefined;
  let focus: HTMLAnchorElement | undefined;
  let lastSample = -Infinity;

  function direction(x: number, y: number, box = host.getBoundingClientRect()) {
    const dx = x - box.left - box.width * .5;
    const dy = y - box.top - box.height * .498;
    const scale = Math.max(box.width * .45, Math.hypot(dx, dy), 1);
    return { x: clamp(dx / scale) * .86, y: clamp(dy / scale * 1.5) * .73 };
  }

  function sync() {
    const target = focus || hover;
    if (!target) return director.attend();
    const rect = target.getBoundingClientRect();
    const mood: Action['mood'] = target.dataset.attention === 'catalog' ? 'friendly' : 'attentive';
    director.attend({ mood, ...direction(rect.left + rect.width / 2, rect.top + rect.height / 2) });
  }

  function clear() {
    hover = focus = undefined;
    director.release();
  }

  for (const link of scene.querySelectorAll<HTMLAnchorElement>('a[data-attention]')) {
    link.addEventListener('pointerenter', e => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      hover = link;
      sync();
    }, options);
    link.addEventListener('pointerleave', () => {
      if (hover === link) { hover = undefined; sync(); }
    }, options);
    link.addEventListener('focus', () => {
      if (link.matches(':focus-visible')) { focus = link; sync(); }
    }, options);
    link.addEventListener('blur', () => {
      if (focus === link) { focus = undefined; sync(); }
    }, options);
    if (link.matches(':focus-visible')) focus = link;
  }
  if (focus) sync();
  scene.addEventListener('pointermove', event => {
    if (event.pointerType !== 'mouse' || event.buttons || hover || focus || event.timeStamp - lastSample < 160) return;
    lastSample = event.timeStamp;
    const box = host.getBoundingClientRect();
    if (event.clientX < box.left - 40 || event.clientX > box.right + 40 ||
        event.clientY < box.top || event.clientY > box.bottom) return;
    director.notice(direction(event.clientX, event.clientY, box));
  }, options);
  scene.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') clear(); }, options);
  scene.addEventListener('pointercancel', clear, options);
  window.addEventListener('blur', clear, options);
  window.addEventListener('resize', sync, options);
  signal.addEventListener('abort', clear, { once: true });
}
