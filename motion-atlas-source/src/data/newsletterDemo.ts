// Shared by the two copyable formats. No request leaves the page.
export const newsletterScenario = '<label>デモの応答 <select data-scenario><option value="retry">初回は失敗、再試行で成功</option><option value="success">初回で成功</option></select></label>';
export const newsletterScript = `<script>
(() => {
  const form = document.querySelector('form');
  const mail = form.querySelector('input[type=email]');
  const button = form.querySelector('button');
  const scenario = form.querySelector('[data-scenario]');
  const message = form.querySelector('[role=status]');
  let failed = false;
  const reset = () => {
    failed = false;
    button.disabled = false;
    button.textContent = '登録デモ';
    message.textContent = '';
  };
  mail.addEventListener('input', reset);
  scenario.addEventListener('change', reset);
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (button.disabled) return;
    const fail = scenario.value === 'retry' && !failed;
    button.disabled = mail.disabled = scenario.disabled = true;
    message.textContent = '登録中…';
    setTimeout(() => {
      failed = fail;
      mail.disabled = scenario.disabled = false;
      button.disabled = !fail;
      button.textContent = fail ? '再試行' : '登録デモ';
      message.textContent = fail ? '登録に失敗しました。入力したまま再試行できます。' : '登録完了（デモ）';
    }, 900);
  });
})();
</script>`;
