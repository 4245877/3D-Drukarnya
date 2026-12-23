import { TELEGRAM_URL } from '../data/site.config.mjs';

/** Opens the seller's chat, with an optional editable draft (never auto-sent). */
export function telegramChatUrl(message = '') {
  const url = new URL(TELEGRAM_URL);
  if (message.trim()) url.searchParams.set('text', message);
  return url.toString();
}

export function offersRackSelection(sku) {
  return sku === 'P1' || sku === 'P2';
}

/** Use the canonical product URL so a copied request also works off-site. */
export function productInquiry({ title, sku, url }) {
  const intro = `Вітаю! Цікавить ${title} (артикул ${sku}).\n${url}`;
  if (offersRackSelection(sku)) {
    return [
      intro,
      'Комплект — базовий / розширений / потрібна порада.',
      'Мої пристрої або їхні розміри — …',
      'Вільне місце або бажана висота — …',
      'Кріплення — маю своє / потрібен підбір.',
      'Підкажіть, будь ласка, склад комплекту, ціну й термін виготовлення.',
    ].join('\n');
  }
  return `${intro}\nХочу уточнити виконання, кількість, колір і термін виготовлення.`;
}
