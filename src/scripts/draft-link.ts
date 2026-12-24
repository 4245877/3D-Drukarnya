import { telegramChatUrl } from '../utils/contact.mjs';

/**
 * Puts a draft into a Telegram link only while the link is being followed: by a
 * click, the keyboard or the middle button. At rest its address holds nothing
 * the buyer has typed, so neither the context menu nor a copied address can
 * open an outdated draft or give the text away. `prepare` returns the draft, or
 * '' to follow the link as it is; it may also cancel the event.
 */
export function draftOnFollow(link: HTMLAnchorElement, prepare: (event: MouseEvent) => string) {
  const follow = (event: MouseEvent) => {
    const draft = prepare(event);
    if (!draft) return;
    const resting = link.href;
    link.href = telegramChatUrl(draft);
    const followed = link.href;
    // The browser reads the address right after this event.
    setTimeout(() => { if (link.href === followed) link.href = resting; }, 0);
  };
  link.addEventListener('click', follow);
  link.addEventListener('auxclick', (event) => { if (event.button === 1) follow(event); });
}
