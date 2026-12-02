/*
 * Science Maker compatibility loader.
 * 実装本体は script-core.js に分離し、DOMの準備後に初期化する。
 */
(function loadScienceMakerCore() {
    'use strict';

    if (typeof document === 'undefined') {
        if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
            module.exports = require('./script-core.js');
        }
        return;
    }

    function initReflectionPrinting() {
        function expandReflectionForPrint() {
            const textareas = ['plan-result', 'plan-discussion', 'plan-next-question']
                .map((id) => document.getElementById(id))
                .filter(Boolean);

            textareas.forEach((textarea) => {
                if (!Object.hasOwn(textarea.dataset, 'printOriginalHeight')) {
                    textarea.dataset.printOriginalHeight = textarea.style.height || '';
                }
                textarea.style.height = 'auto';
                textarea.style.height = `${textarea.scrollHeight}px`;
                // 入力欄を非表示にする印刷CSSでも、研究後の記録を全文出力する。
                let printView = document.getElementById(`print-${textarea.id}`);
                if (!printView) {
                    printView = document.createElement('div');
                    printView.id = `print-${textarea.id}`;
                    printView.className = 'hidden print-text-view';
                    printView.style.whiteSpace = 'pre-wrap';
                    printView.style.overflowWrap = 'anywhere';
                    textarea.insertAdjacentElement('afterend', printView);
                }
                printView.textContent = textarea.value;
            });
        }

        function restoreReflectionAfterPrint() {
            ['plan-result', 'plan-discussion', 'plan-next-question'].forEach((id) => {
                const textarea = document.getElementById(id);
                if (!textarea) return;
                textarea.style.height = textarea.dataset.printOriginalHeight || '';
                delete textarea.dataset.printOriginalHeight;
                document.getElementById(`print-${id}`)?.remove();
            });
        }

        function init() {
            window.addEventListener('beforeprint', expandReflectionForPrint);
            window.addEventListener('afterprint', restoreReflectionAfterPrint);
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', init, { once: true });
        } else {
            init();
        }
    }

    const currentScript = document.currentScript;
    const loaderUrl = currentScript?.src ? new URL(currentScript.src) : null;
    function runtimeAssetUrl(filename) {
        const url = new URL(filename, loaderUrl || window.location.href);
        const version = loaderUrl?.searchParams.get('science_rev');
        if (version) url.searchParams.set('science_rev', version);
        return url.href;
    }

    const coreScript = document.createElement('script');
    coreScript.src = runtimeAssetUrl('script-core.js');
    coreScript.async = false;

    coreScript.addEventListener('load', () => {
        const supportScript = document.createElement('script');
        supportScript.src = runtimeAssetUrl('summer-support.js');
        supportScript.async = false;
        supportScript.addEventListener('load', initReflectionPrinting, { once: true });
        document.head.appendChild(supportScript);
    }, { once: true });

    coreScript.addEventListener('error', () => {
        console.error('Science Maker core script could not be loaded.');
    }, { once: true });

    document.head.appendChild(coreScript);
})();
