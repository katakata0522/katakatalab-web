import { formatSerialCode, getPatternSerial } from './serialRegistry';

export function searchExample(id: string, name: string) {
  const query = formatSerialCode(getPatternSerial(id));
  return { query, label: `${query} ${name}` };
}

export const commandExample = searchExample('search-command-modal', '検索モーダル');
export const flipExample = searchExample('craft-flip-card', 'カード裏返し');
export const billingExample = searchExample('conv-billing-toggle', '料金トグル');
export const holdExample = searchExample('micro-button-hold', '長押し確定');

export function autocompleteScript(inputId: string, listId: string) {
  const labels = [commandExample.label, flipExample.label, billingExample.label, holdExample.label];
  return `<script>
(() => {
  const input = document.getElementById('${inputId}');
  const list = document.getElementById('${listId}');
  const items = ${JSON.stringify(labels)};
  let active = -1;
  const close = () => {
    list.replaceChildren();
    active = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', 'false');
  };
  const select = (item) => { input.value = item; close(); };
  const render = () => {
    close();
    const query = input.value.trim().slice(0, 40).toLowerCase();
    for (const text of items.filter(item => item.toLowerCase().includes(query))) {
      const option = document.createElement('li');
      option.id = list.id + '-' + list.children.length;
      option.setAttribute('role', 'option');
      option.textContent = text;
      option.style.padding = '0.4em';
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => select(text));
      list.appendChild(option);
    }
    input.setAttribute('aria-expanded', String(list.children.length > 0));
  };
  input.addEventListener('input', render);
  input.addEventListener('focus', render);
  input.addEventListener('blur', close);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { close(); return; }
    if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      select(list.children[active].textContent);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    if (!list.children.length) render();
    const count = list.children.length;
    if (!count) return;
    if (event.key === 'ArrowDown') active = (active + 1) % count;
    else active = active <= 0 ? count - 1 : active - 1;
    Array.from(list.children).forEach((option, i) => {
      option.setAttribute('aria-selected', String(i === active));
      option.style.backgroundColor = i === active ? '#dbeafe' : '';
    });
    input.setAttribute('aria-activedescendant', list.children[active].id);
  });
})();
</script>`;
}
