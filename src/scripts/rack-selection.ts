import { rackDevice, rackInquiry, telegramChatUrl } from '../utils/contact.mjs';

export function initRackSelection(root: HTMLElement) {
  const editor = root.querySelector<HTMLElement>('[data-rack-editor]')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-rack-toggle]');
  const template = root.querySelector<HTMLTemplateElement>('[data-rack-template]')!;
  const list = root.querySelector<HTMLElement>('[data-devices]')!;
  const wishes = root.querySelector<HTMLTextAreaElement>('[data-wishes]')!;
  const preview = root.querySelector<HTMLElement>('[data-preview]')!;
  const message = root.querySelector<HTMLElement>('[data-message]')!;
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
    // Large drafts are safer to paste directly, without passing them through a deep link.
    const long = custom && text.length > 1000;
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
        : 'Telegram відкриє чернетку. Для Viber спочатку скопіюй запит, потім встав його в чат.';
    if (hint.textContent !== instruction) hint.textContent = instruction;
    hint.hidden = false;
  }

  // Keep buyer data out of links until an explicit activation, including a middle click.
  function openDraft() {
    if (!draft) return;
    telegram.href = telegramChatUrl(draft);
    setTimeout(() => { telegram.href = copy.dataset.contactCopy === fallback ? defaultLink : chat; }, 0);
  }
  telegram.addEventListener('click', openDraft);
  telegram.addEventListener('auxclick', (event) => { if (event.button === 1) openDraft(); });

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
  update();
}
