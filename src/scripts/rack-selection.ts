import { fitsDraftLink, rackDevice, rackInquiry, telegramChatUrl } from '../utils/contact.mjs';
import { draftOnFollow } from './draft-link';

export function initRackSelection(root: HTMLElement) {
  const editor = root.querySelector<HTMLElement>('[data-rack-editor]')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-rack-toggle]');
  const template = root.querySelector<HTMLTemplateElement>('[data-rack-template]')!;
  const list = root.querySelector<HTMLElement>('[data-devices]')!;
  const wishes = root.querySelector<HTMLTextAreaElement>('[data-wishes]')!;
  const preview = root.querySelector<HTMLElement>('[data-preview]')!;
  const message = root.querySelector<HTMLElement>('[data-message]')!;
  const clear = root.querySelector<HTMLButtonElement>('[data-clear]')!;
  const hint = root.querySelector<HTMLElement>('[data-hint]')!;
  const actions = root.querySelector<HTMLElement>('[data-contact-actions]')!;
  const telegram = actions.querySelector<HTMLAnchorElement>('[data-telegram-link]')!;
  const copy = actions.querySelector<HTMLButtonElement>('[data-contact-copy]')!;
  const manual = actions.querySelector<HTMLTextAreaElement>('[data-contact-manual]')!;
  const status = actions.querySelector<HTMLElement>('[data-contact-status]')!;
  const fallback = copy.dataset.contactCopy!;
  const defaultLink = telegram.href;
  const chat = telegramChatUrl();
  let draft = '';
  let untouched = '';
  // The text waits in this tab's own storage under a name that only the history
  // entries of this visit know. Nothing but Back or Forward to them brings it
  // back: a reload keeps the entry, but starts with an empty list as before.
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  const returned = navigation?.type === 'back_forward';
  const visit: string = (returned && history.state?.rackList) || `tanmek:rack-list:${Date.now()}`;

  function readDevice(row: HTMLFieldSetElement, index: number) {
    const input = (name: string) => row.elements.namedItem(name) as HTMLInputElement;
    const number = row.querySelector<HTMLElement>('[data-number]')!;
    const error = row.querySelector<HTMLElement>('[data-error]')!;
    if (number.textContent !== String(index + 1)) {
      number.textContent = String(index + 1);
      error.id = `device-error-${index}`;
    }
    const bySize = input('bySize').checked;
    input('model').parentElement!.hidden = bySize;
    input('name').parentElement!.hidden = !bySize;
    row.querySelector<HTMLElement>('[data-sizes]')!.hidden = !bySize;
    const device = rackDevice({
      bySize, model: input('model').value, name: input('name').value,
      width: input('width').value, height: input('height').value, depth: input('depth').value,
      quantity: input('quantity').value,
    });
    const description = Object.values(device.errors).join(' ');
    if (description !== error.textContent) error.textContent = description;
    for (const field of row.querySelectorAll('input')) {
      if (field.name in device.errors) {
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', error.id);
      } else {
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
      }
    }
    return device;
  }

  function update() {
    const devices = editor.hidden ? [] : Array.from(list.querySelectorAll('fieldset'), readDevice);
    const text = rackInquiry(devices, editor.hidden ? '' : wishes.value, fallback, root.dataset.intro);
    const custom = text !== fallback;
    const long = custom && !fitsDraftLink(text);
    draft = custom && !long ? text : '';
    preview.hidden = !text || !custom;
    message.textContent = text;
    copy.dataset.contactCopy = text;
    manual.value = text;
    manual.hidden = true;
    status.textContent = '';
    actions.inert = !text;
    telegram.href = custom ? chat : defaultLink;
    const instruction = !text
      ? 'Виправ позначені поля або видали незаповнений пристрій, щоб підготувати запит.'
      : long
        ? 'Запит довгий. Скопіюй його повністю, відкрий Telegram або Viber і встав текст у чат.'
        : 'Telegram відкриє чернетку. Для Viber і Telegram у браузері спочатку скопіюй запит, потім встав його в чат.';
    if (hint.textContent !== instruction) hint.textContent = instruction;
    hint.hidden = false;
    if (!toggle) save();
  }

  draftOnFollow(telegram, () => draft);

  function addDevice() {
    const row = template.content.querySelector('fieldset')!.cloneNode(true) as HTMLFieldSetElement;
    row.querySelector('[data-remove]')!.addEventListener('click', () => {
      const next = row.nextElementSibling ?? row.previousElementSibling;
      row.remove();
      const target = next ?? addDevice();
      update();
      focusFirst(target);
    });
    list.append(row);
    return row;
  }

  function focusFirst(container: Element = list) {
    container.querySelector<HTMLInputElement>('label:not([hidden]) input')!.focus();
  }

  function setRows(rows: Record<string, string | boolean>[], note: string) {
    list.replaceChildren();
    for (const values of rows) {
      for (const input of addDevice().querySelectorAll('input')) {
        const value = values[input.name];
        if (typeof value === 'boolean') input.checked = value;
        else if (value !== undefined) input.value = value;
      }
    }
    wishes.value = note;
  }

  /** Everything the buyer has entered, or '' while nothing is. */
  function entered() {
    const rows = Array.from(list.querySelectorAll('fieldset'), (row) => Object.fromEntries(
      Array.from(row.querySelectorAll('input'), (input) => [input.name, input.type === 'checkbox' ? input.checked : input.value]),
    ));
    const text = JSON.stringify({ rows, wishes: wishes.value });
    return text === untouched ? '' : text;
  }

  function save() {
    const text = entered();
    clear.hidden = !text;
    try {
      if (text) sessionStorage.setItem(visit, text);
      else sessionStorage.removeItem(visit);
    } catch { /* Without the storage the list lives as long as the page. */ }
  }

  function restore() {
    const nameEntry = () => history.replaceState({ ...history.state, rackList: visit }, '');
    nameEntry();
    window.addEventListener('hashchange', nameEntry);
    // A browser may bring the wishes back by itself, even after a clearing.
    wishes.value = '';
    untouched = entered();
    const saved = readSaved();
    if (saved) setRows(saved.rows, saved.wishes);
  }

  /** The saved request, unless it is missing, damaged or out of reach. */
  function readSaved() {
    const [blank] = JSON.parse(untouched).rows;
    try {
      const saved = JSON.parse(sessionStorage.getItem(visit)!);
      const complete = saved.rows.length > 0 && typeof saved.wishes === 'string' &&
        saved.rows.every((row: typeof blank) => Object.keys(blank).every((name) => typeof row[name] === typeof blank[name]));
      return complete ? saved : undefined;
    } catch {
      return undefined;
    }
  }

  editor.addEventListener('input', update);
  editor.querySelector('[data-add]')!.addEventListener('click', () => {
    const row = addDevice();
    update();
    focusFirst(row);
  });
  if (toggle) {
    toggle.hidden = false;
    toggle.addEventListener('click', () => {
      editor.hidden = !editor.hidden;
      toggle.setAttribute('aria-expanded', String(!editor.hidden));
      toggle.textContent = editor.hidden ? 'Додати обладнання' : 'Написати без списку';
      update();
      if (!editor.hidden) focusFirst();
    });
  } else {
    editor.hidden = false;
    const start = document.querySelector<HTMLAnchorElement>('[data-rack-start]');
    start?.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      document.querySelector(start.hash)?.scrollIntoView({ behavior: 'instant' });
      focusFirst();
    });
  }
  actions.prepend(copy);
  addDevice();
  if (!toggle) {
    restore();
    clear.addEventListener('click', () => {
      setRows([{}], '');
      update();
      focusFirst();
    });
  }
  update();
}
