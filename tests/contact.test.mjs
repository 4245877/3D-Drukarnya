import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { TELEGRAM_URL, TELEGRAM_WEB_URL, VIBER_PHONE, VIBER_URL } from '../src/data/site.config.mjs';
import { fitsDraftLink, productInquiry, productIntro, rackDevice, rackInquiry, slaInquiry, telegramChatUrl } from '../src/utils/contact.mjs';

test('messenger URLs address the seller and preserve Unicode drafts and special characters', () => {
  assert.equal(telegramChatUrl(), TELEGRAM_URL);
  assert.equal(telegramChatUrl('   '), TELEGRAM_URL);
  const message = productInquiry({ title: 'Кріплення 10″ & NAS + SSD', sku: 'P42', url: 'https://example.com/product/?a=1&b=2' });
  const url = new URL(telegramChatUrl(message));
  assert.equal(url.origin + url.pathname, TELEGRAM_URL);
  assert.equal(url.searchParams.get('text'), message);
  assert.match(message, /артикул P42/);
  assert.match(message, /https:\/\/example.com\/product\/\?a=1&b=2/);
  assert.equal(url.searchParams.has('profile'), false, 'link must request a chat, not a profile');
  assert.equal(url.pathname.includes('share'), false, 'must not open a recipient picker');
  const viber = new URL(VIBER_URL);
  assert.equal(viber.protocol, 'viber:');
  assert.equal(viber.hostname, 'chat');
  assert.equal(viber.searchParams.get('number'), VIBER_PHONE);
  assert.equal(VIBER_URL, 'viber://chat?number=%2B380989073072');
  assert.equal(TELEGRAM_WEB_URL, 'https://web.telegram.org/k/#@M4245877');
});

test('a mixed list skips blank rows and keeps the last device, punctuation and exact dimensions', () => {
  const message = rackInquiry([
    rackDevice({ model: '  Lenovo & NAS + #1 ', depth: '100' }),
    rackDevice({ model: ' ' }),
    rackDevice({ bySize: true, model: 'ignored', name: 'Комутатор', width: '210,50', height: '28.125', depth: '120', quantity: '2' }),
  ], ' Залишити місце для кабелів. ', 'default');
  assert.equal(message, [
    'Вітаю! Хочу замовити 10-дюймову стійку під своє обладнання.',
    '1. Lenovo & NAS + #1 — 1 шт.',
    '2. Комутатор — 210,50 × 28.125 × 120 мм (Ш × В × Г) — 2 шт.',
    'Побажання — Залишити місце для кабелів.',
    'Підкажіть, будь ласка, комплектацію, повну вартість і термін виготовлення.',
  ].join('\n'));
  assert.equal(new URL(telegramChatUrl(message)).searchParams.get('text'), message);
});

test('a partial or invalid device prevents a misleading draft, including when other rows are valid', () => {
  const size = { bySize: true, width: '1', height: '2', depth: '3' };
  assert.equal(rackDevice(size).text, '1 × 2 × 3 мм (Ш × В × Г) — 1 шт.');
  assert.deepEqual(rackDevice({ ...size, depth: '' }).errors, { depth: 'Вкажи глибину в мм.' });
  for (const value of ['', '0', '0,0', '-1', '1e2', '1,2.3', 'abc']) {
    const invalid = rackDevice({ ...size, width: value });
    assert.ok(invalid.errors.width);
    assert.equal(rackInquiry([rackDevice({ model: 'NAS' }), invalid], 'Кабелі', 'default'), '');
  }
  for (const quantity of ['', '0', '-1', '1.2', '3,5', '1e2']) {
    assert.ok(rackDevice({ model: 'NAS', quantity }).errors.quantity);
  }
});

test('a row with a changed amount never vanishes: the missing device is asked for', () => {
  const nas = rackDevice({ model: 'NAS' });
  assert.match(rackInquiry([nas, rackDevice({ quantity: ' 1 ' })], '', 'default'), /\n1\. NAS — 1 шт\.\n(?!2\.)/);
  for (const quantity of ['2', '', '0', '1.5', 'x']) {
    const unnamed = rackDevice({ model: ' ', quantity });
    assert.ok(unnamed.errors.model, `amount "${quantity}"`);
    const unmeasured = rackDevice({ bySize: true, quantity });
    for (const size of ['width', 'height', 'depth']) assert.ok(unmeasured.errors[size], `amount "${quantity}": ${size}`);
    for (const row of [unnamed, unmeasured]) {
      assert.equal('quantity' in row.errors, quantity !== '2', `amount "${quantity}"`);
      assert.equal(rackInquiry([nas, row], 'Кабелі', 'default'), '', `amount "${quantity}" is lost`);
      assert.equal(rackInquiry([row], '', 'default'), '', `amount "${quantity}" alone is lost`);
    }
  }
});

test('an SLA request keeps the exact words and names what is still open', () => {
  const request = slaInquiry({ model: ' https://example.com/m?a=1&b=2#part ', size: '50,5 мм', quantity: 10000, purpose: 'Рядок 1\nРядок 2 & A+B #3' });
  assert.match(request, /\nМодель: https:\/\/example\.com\/m\?a=1&b=2#part\nБажаний розмір: 50,5 мм\nКількість: 10000 шт\.\nПризначення та побажання: Рядок 1\nРядок 2 & A\+B #3\n/);
  assert.equal(new URL(telegramChatUrl(request)).searchParams.get('text'), request);
  assert.match(slaInquiry({ quantity: 1 }), /\nМодель: спосіб передачі[^\n]*\nБажаний розмір: потрібно уточнити\nКількість: 1 шт\.\nЧи підходить/);
});

test('the encoded length decides whether a link carries the draft', () => {
  // t.me refuses a path with a query longer than 4096 bytes.
  const accepted = (text) => telegramChatUrl(text).length <= 'https://t.me'.length + 4096;
  for (let length = 0; length <= 1500; length += 10) {
    const text = 'Ш'.repeat(length);
    assert.ok(!fitsDraftLink(text) || accepted(text), `${length} letters open an error page`);
  }
  assert.equal(fitsDraftLink('Ш'.repeat(1500)), false);
  assert.equal(fitsDraftLink('W'.repeat(1500)), true, 'Latin letters take a sixth of that room');
  assert.equal(fitsDraftLink(slaInquiry({ model: 'https://www.printables.com/model/123456-dragon', size: 'Висота 50 мм', quantity: 3, purpose: 'Мініатюра під фарбування, важливо зберегти дрібні написи' })), true);
});

test('clearing the list restores the original request, custom product drafts use only its introduction', () => {
  for (const sku of ['P1', 'P2']) {
    const product = { title: 'Стійка', sku, url: `https://example.com/products/${sku}/` };
    const compose = (rows, note = '') => rackInquiry(rows.map(rackDevice), note, productInquiry(product), productIntro(product));
    assert.equal(compose([{ bySize: true, model: 'inactive' }, { name: 'inactive' }], '  '), productInquiry(product));
    const message = compose([{ model: 'NAS' }]);
    assert.ok(message.startsWith(`Вітаю! Цікавить Стійка (артикул ${sku}).\n${product.url}\n1. NAS — 1 шт.\n`));
    assert.doesNotMatch(message, /…|базовий|Побажання/);
    assert.match(compose([], 'Потрібна полиця'), /Побажання — Потрібна полиця/);
    const long = compose(Array.from({ length: 200 }, () => ({ model: 'NAS' })));
    assert.match(long, /\n200\. NAS — 1 шт\.\n/);
  }
});

const transpile = async (file) => ts.transpileModule(await readFile(new URL(`../src/scripts/${file}`, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const runtime = await transpile('contacts.ts');

test('a Telegram link holds the draft only while it is being followed', async () => {
  const exports = {}, timers = [], handlers = {};
  runInNewContext(await transpile('draft-link.ts'), { exports, require: () => ({ telegramChatUrl }), setTimeout: (run) => timers.push(run) });
  const link = { href: TELEGRAM_URL, addEventListener: (name, handler) => { handlers[name] = handler; } };
  let draft = 'Кількість: 2 шт.';
  exports.draftOnFollow(link, () => draft);
  const settle = () => timers.splice(0).forEach((run) => run());
  for (const [name, button] of [['click', 0], ['auxclick', 1]]) {
    handlers[name]({ button });
    assert.equal(new URL(link.href).searchParams.get('text'), draft, name);
    // A double click must not take the draft for the address to come back to.
    handlers[name]({ button });
    settle();
    assert.equal(link.href, TELEGRAM_URL, name);
  }
  handlers.auxclick({ button: 2 });
  assert.equal(link.href, TELEGRAM_URL, 'the context menu gets the plain chat');
  // A busy page takes a press, an edit and another press before the timers.
  handlers.click({ button: 0 });
  draft = 'Кількість: 7 шт.';
  handlers.click({ button: 0 });
  assert.equal(new URL(link.href).searchParams.get('text'), draft);
  settle();
  assert.equal(link.href, TELEGRAM_URL, 'the draft before an edit stays in the link');
  handlers.click({ button: 0 });
  draft = '';
  handlers.click({ button: 0 });
  assert.equal(link.href, TELEGRAM_URL, 'without a draft the link stays as it is');
});

// Exercise event behavior without an installed messenger, browser or clipboard.
function setup(clipboard = { writeText: async () => {} }) {
  const events = new Map();
  let activeElement = null;
  const element = (props = {}) => ({
    hidden: true,
    textContent: '',
    selected: false,
    dataset: {},
    handlers: {},
    addEventListener(name, handler) { this.handlers[name] = handler; },
    focus() { activeElement = this; },
    select() { this.selected = true; },
    ...props,
  });
  const link = element();
  const close = element();
  const status = element();
  const manual = element();
  const support = element({
    querySelector: () => close,
    contains: (candidate) => [support, close, manual].includes(candidate),
  });
  const group = { querySelector: (selector) => selector === '[data-contact-status]' ? status : manual };
  const button = element({ dataset: { contactCopy: 'Запит P42 +380989073072' }, closest: () => group });
  const document = {
    get activeElement() { return activeElement; },
    querySelector: () => support,
    querySelectorAll: (selector) => selector === '[data-viber-link]' ? [link] : [button],
    addEventListener: (name, handler) => events.set(name, handler),
  };
  const exports = {};
  runInNewContext(runtime, { document, navigator: { clipboard }, exports });
  exports.initContacts();
  return { link, support, close, button, status, manual, events, get activeElement() { return activeElement; } };
}

test('Viber opens its native URI immediately and exposes dismissible help', () => {
  const ui = setup();
  ui.link.handlers.click({ detail: 1, preventDefault() { assert.fail('native navigation was cancelled'); } });
  assert.equal(ui.support.hidden, false);
  ui.close.focus();
  ui.close.handlers.click();
  assert.equal(ui.support.hidden, true);
  ui.link.handlers.click({ detail: 0 });
  assert.equal(ui.support.hidden, false);
  ui.events.get('keydown')({ key: 'Escape' });
  assert.equal(ui.support.hidden, true);
  ui.link.handlers.click({ detail: 1, pointerType: '' });
  assert.equal(ui.activeElement, ui.support, 'Gecko keyboard activation moves focus into help');
  ui.events.get('keydown')({ key: 'Escape' });
  assert.equal(ui.support.hidden, true);
  ui.link.handlers.click({ ctrlKey: true });
  assert.equal(ui.support.hidden, true, 'modified clicks must keep browser behavior');
});

test('copy succeeds without sending a message', async () => {
  let copied;
  const ui = setup({ writeText: async (text) => { copied = text; } });
  assert.equal(ui.button.hidden, false);
  await ui.button.handlers.click();
  assert.equal(copied, ui.button.dataset.contactCopy);
  assert.equal(ui.manual.hidden, true);
  assert.match(ui.status.textContent, /Скопійовано/);
});

test('a pending clipboard request does not report success or select a later edit', async () => {
  for (const denied of [true, false]) {
    const ui = setup({ writeText: async () => { if (denied) throw new Error('Denied'); } });
    const pending = ui.button.handlers.click();
    ui.button.dataset.contactCopy = 'Новий запит';
    await pending;
    assert.equal(ui.status.textContent, '');
    assert.equal(ui.manual.hidden, true);
  }
});

test('a late refusal shows the text but leaves the focus to a buyer who is back in a field', async () => {
  const ui = setup({ writeText: async () => { throw new Error('Denied'); } });
  const pending = ui.button.handlers.click();
  ui.link.focus();
  await pending;
  assert.equal(ui.activeElement, ui.link);
  assert.equal(ui.manual.hidden, false);
  assert.equal(ui.manual.selected, false, 'select() takes the focus as well');
  assert.match(ui.status.textContent, /вручну/);
});

test('denied or unavailable clipboard exposes selected text for manual copying', async () => {
  for (const clipboard of [undefined, { writeText: async () => { throw new Error('Denied'); } }]) {
    const ui = setup(clipboard === undefined ? null : clipboard);
    await ui.button.handlers.click();
    assert.equal(ui.manual.hidden, false);
    assert.equal(ui.manual.selected, true);
    assert.match(ui.status.textContent, /вручну/);
  }
});
