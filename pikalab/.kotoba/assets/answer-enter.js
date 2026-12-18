(() => {
    // 配信バンドルは変更せず、入力欄のEnterも既存の解答ボタンへ渡す。
    const input = document.getElementById('solve-input');
    const overlay = document.getElementById('solve-modal-overlay');
    const submit = document.getElementById('modal-submit');
    if (!input || !overlay || !submit) return;

    let composing = false;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; });
    input.addEventListener('keydown', (event) => {
        if (event.defaultPrevented || event.key !== 'Enter' || event.repeat ||
            event.isComposing || event.keyCode === 229 || composing ||
            event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
            overlay.style.display === 'none') return;
        event.preventDefault();
        submit.click();
    });
})();
