export const sampleProducts = ['ノート', '定規', '鉛筆', '消しゴム', '青いペン', '便せん'];

export function buildPagination(format: 'html' | 'tailwind'): string {
  const tw = format === 'tailwind';
  const buttonClass = tw ? 'rounded border px-2 py-1 text-sm aria-pressed:bg-blue-100 aria-[current=page]:bg-blue-100' : 'pager-button';
  return `<section id="productPages" aria-label="商品一覧の表示方法">
  <div role="group" aria-label="表示方法">
    <button class="${buttonClass}" type="button" data-mode="pages" aria-pressed="true">ページ番号</button>
    <button class="${buttonClass}" type="button" data-mode="more" aria-pressed="false">もっと見る</button>
  </div>
  <ul class="${tw ? 'my-2 grid grid-cols-2 gap-2' : 'pager-items'}" aria-label="商品一覧"></ul>
  <nav aria-label="ページ送り">
    ${[1, 2, 3].map(n => `<button class="${buttonClass}" type="button" data-page="${n}">${n}</button>`).join(' ')}
  </nav>
  <button class="${buttonClass}" type="button" data-more hidden>次の2件を見る</button>
  <p role="status"></p>
</section>${tw ? '' : `
<style>
.pager-items { display: grid; grid-template-columns: repeat(2, 1fr); gap: .5rem; }
.pager-button { border: 1px solid #d4d4d8; border-radius: .4rem; background: white; padding: .3rem .6rem; }
.pager-button[aria-pressed="true"], .pager-button[aria-current="page"] { background: #dbeafe; }
</style>`}
<script>
(() => {
  const root = document.getElementById('productPages');
  const items = ${JSON.stringify(sampleProducts)};
  const perPage = 2;
  let mode = 'pages', page = 1, count = perPage;
  const list = root.querySelector('ul');
  const more = root.querySelector('[data-more]');
  function render() {
    const paged = mode === 'pages';
    const visible = paged ? items.slice((page - 1) * perPage, page * perPage) : items.slice(0, count);
    list.replaceChildren(...visible.map(name => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
    root.querySelector('nav').hidden = !paged;
    more.hidden = paged || count >= items.length;
    root.querySelectorAll('[data-mode]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode)));
    root.querySelectorAll('[data-page]').forEach(btn => {
      if (Number(btn.dataset.page) === page) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    root.querySelector('[role="status"]').textContent = paged ? page + ' ページ目' : count + ' / ' + items.length + ' 件を表示中';
  }
  root.querySelectorAll('[data-mode]').forEach(btn => btn.addEventListener('click', () => { mode = btn.dataset.mode; render(); }));
  root.querySelectorAll('[data-page]').forEach(btn => btn.addEventListener('click', () => { page = Number(btn.dataset.page); render(); }));
  more.addEventListener('click', () => { count = Math.min(items.length, count + perPage); render(); });
  render();
})();
</script>`;
}
