import { TELEGRAM_URL } from '../data/site.config.mjs';

/** Opens the seller's chat, with an optional editable draft (never auto-sent). */
export function telegramChatUrl(message = '') {
  const url = new URL(TELEGRAM_URL);
  if (message.trim()) url.searchParams.set('text', message);
  return url.toString();
}

/**
 * t.me answers HTTP 400 as soon as the path and the query exceed 4096 bytes,
 * and every Cyrillic letter takes six of them once it is encoded.
 */
const MAX_DRAFT_URL = 4000;

/** Whether a link can carry the whole request. A longer one is copied and pasted into a plain chat. */
export function fitsDraftLink(message) {
  return telegramChatUrl(message).length <= MAX_DRAFT_URL;
}

export function offersRackSelection(sku) {
  return sku === 'P1' || sku === 'P2';
}

/** Use the canonical product URL so a copied request also works off-site. */
export function productIntro({ title, sku, url }) {
  return `Вітаю! Цікавить ${title} (артикул ${sku}).\n${url}`;
}

export function productInquiry(product) {
  const intro = productIntro(product);
  if (offersRackSelection(product.sku)) {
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

/** The one text of an SLA request: preview, copy and draft. The form has checked the values. */
export function slaInquiry({ model = '', size = '', quantity, purpose = '' }) {
  const wishes = purpose.trim();
  return [
    'Вітаю! Хочу замовити SLA-друк фотополімерною смолою.',
    `Модель: ${model.trim() || 'спосіб передачі файлу узгодимо в повідомленнях'}`,
    `Бажаний розмір: ${size.trim() || 'потрібно уточнити'}`,
    `Кількість: ${quantity} шт.`,
    ...(wishes ? [`Призначення та побажання: ${wishes}`] : []),
    'Чи підходить модель для SLA? Яка смола доступна, скільки коштує друк і коли буде готовий виріб?',
  ].join('\n');
}

const dimensions = { width: 'ширину', height: 'висоту', depth: 'глибину' };

/** Keep dimensions as strings so neither decimal separators nor precision change. */
export function rackDevice({ bySize, model = '', name = '', width = '', height = '', depth = '', quantity = '1' }) {
  const label = (bySize ? name : model).trim();
  const sizes = bySize ? [width, height, depth].map((value) => value.trim()) : [];
  const count = quantity.trim();
  // Only an untouched row is no device. Another amount belongs to one that the
  // buyer has not named yet, so the row must not vanish from the request.
  if (!label && !sizes.some(Boolean) && count === '1') return { text: '', errors: {} };

  const errors = {};
  if (!bySize && !label) errors.model = 'Вкажи модель пристрою або його розміри.';
  sizes.forEach((value, index) => {
    const [key, dimension] = Object.entries(dimensions)[index];
    if (!value) errors[key] = `Вкажи ${dimension} в мм.`;
    else if (!/^(?:\d+|\d*[.,]\d+)$/.test(value) || !/[1-9]/.test(value)) {
      errors[key] = `Вкажи ${dimension} в мм числом, більшим за нуль.`;
    }
  });
  if (!/^\d+$/.test(count) || !/[1-9]/.test(count)) {
    errors.quantity = 'Кількість має бути цілим числом від 1.';
  }
  if (Object.keys(errors).length) return { text: '', errors };

  const size = bySize ? `${sizes.join(' × ')} мм (Ш × В × Г)` : '';
  return { text: [label, size, `${count} шт.`].filter(Boolean).join(' — '), errors };
}

/** Untouched input uses the original contact. An unfinished device blocks the whole draft. */
export function rackInquiry(devices, wishes, fallback, intro = 'Вітаю! Хочу замовити 10-дюймову стійку під своє обладнання.') {
  if (devices.some(({ errors }) => Object.keys(errors).length)) return '';
  const lines = devices.map(({ text }) => text).filter(Boolean);
  const note = wishes.trim();
  if (!lines.length && !note) return fallback;
  return [
    intro,
    ...lines.map((line, i) => `${i + 1}. ${line}`),
    ...(note ? [`Побажання — ${note}`] : []),
    'Підкажіть, будь ласка, комплектацію, повну вартість і термін виготовлення.',
  ].join('\n');
}
