'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { collectReachableCodeStudio } = require('../../.github/scripts/copy-code-studio-reachable.cjs');

const SOURCE_PREFIX = 'pikalab/.code-studio/';
const LIBRARY_HELP = {
    ja: 'プレビューで使える同梱ライブラリはLucide Iconsです。Tailwind CSS、Font Awesome、jQueryと外部サイトのカスタムURLは、ZIPのHTMLに読み込み先を記録します。',
    en: 'Lucide Icons is bundled for the preview. Tailwind CSS, Font Awesome, jQuery and custom URLs on other sites are included as links in the exported HTML.'
};
const LOCAL_LIBRARIES = [
    { name: 'jszip.min.js', source: 'qrcode/vendor/jszip.min.js', sha256: 'acc7e41455a80765b5fd9c7ee1b8078a6d160bbbca455aeae854de65c947d59e' },
    { name: 'lucide.min.js', source: 'doujin-calc/js/lucide.min.js', sha256: '5de4fffddc1b41ad1226d5e986fcc552adb8ad9efd1566e71dfdcdb664f9a6c2' }
];
const TRANSLATION_BRANCH = 'if(n)if(e.children.length===0)e.innerHTML=n;else';
const RICH_TRANSLATION_BRANCH = 'if(n)if(e.children.length===0||t===`modal_import_desc`||t===`modal_help_debug_desc`)e.innerHTML=n;else';
const CLOSE_IDS = ['memo-close', 'tools-close', 'ai-panel-close', 'help-modal-close', 'ai-import-modal-close'];
const CLOSE_ICON = '<svg class="code-studio-ui-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const GEAR_ICON = '<svg class="code-studio-ui-icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.9 4.9l2.8 2.8m8.6 8.6 2.8 2.8m0-14.2-2.8 2.8m-8.6 8.6-2.8 2.8"/></svg>';
const TOOLBAR_STYLE = `<style id="code-studio-review-ui">
.code-studio-ui-icon{display:inline-block;vertical-align:middle;flex-shrink:0}
#editor-pane>.pane-header{height:auto;min-height:40px;flex-wrap:wrap;gap:6px;padding-block:6px;overflow:visible}
#editor-pane>.pane-header .pane-header-left{max-width:100%;min-width:0}
#editor-pane>.pane-header .pane-header-right{max-width:100%;min-width:0;flex:0 1 auto;flex-wrap:wrap;overflow:visible}
#editor-pane>.pane-header .pane-header-right>*{flex-shrink:0}
#editor-pane>.pane-header .type-selector-wrap{min-width:0;max-width:100%}
#editor-pane>.pane-header .type-select{max-width:100%}
#mobile-open-preview {display:none}
#sidebar-toggle {display:inline-flex;align-items:center;gap:.35em;min-height:40px;width:auto;white-space:nowrap}
#sidebar-toggle .menu-label {font-size:.78rem;font-weight:600}
@media (max-width:640px) {
  .workspace-wrapper .workspace {position:relative;flex:1 1 0;min-width:0;min-height:0;height:100%;overflow:hidden}
  .workspace-wrapper .resizer {display:none}
  .workspace-wrapper .editor-pane {min-width:0;max-width:100%}
  .workspace-wrapper:not(.show-preview) .editor-pane {height:calc(100% - 96px)!important}
  .workspace-wrapper:not(.show-preview) .preview-pane {min-width:0;width:100%!important;height:88px!important;bottom:0!important;right:0!important}
  .workspace-wrapper:not(.show-preview) #mobile-open-preview {display:block;position:absolute;inset:0;width:100%;z-index:2;border:0;background:transparent;color:inherit;text-align:left;cursor:pointer}
  #mobile-open-preview span {position:absolute;inset:4px auto auto 4px;background:#1e1e24;border-radius:4px;padding:4px 8px}
  .workspace-wrapper.show-preview .editor-pane {visibility:hidden;pointer-events:none}
  .workspace-wrapper.show-preview .preview-pane {position:absolute!important;inset:0!important;min-width:0;transform:none!important;transition:none!important}
  .workspace-wrapper.show-preview .preview-pane>.pane-header {height:auto;flex-wrap:wrap;gap:4px;padding:4px}
  .workspace-wrapper.show-preview .preview-pane>.pane-header>div {flex-wrap:wrap;min-width:0}
  .workspace-wrapper .pane-header .subtab-btn {min-height:32px}
  .workspace-wrapper.show-preview #mobile-back-to-editor {min-height:40px}
}
</style>`;

function sha256(bytes) {
    return crypto.createHash('sha256').update(bytes).digest('hex');
}

function replaceOnce(source, before, after, label) {
    if (source.split(before).length !== 2) throw new Error(`Code Studioの既知の${label}が一意に見つかりません`);
    return source.replace(before, after);
}

function fixTranslationMarkup(source) {
    // 組み込みの説明文2件だけがHTML翻訳。アイコンを持つ他のラベルは従来の更新経路を保つ。
    return replaceOnce(source, TRANSLATION_BRANCH, RICH_TRANSLATION_BRANCH, '翻訳処理');
}

// この関数はビルド時にプレビュー生成コードへ組み込む。ZIP内の外部リンクと保存データは元の処理に任せる。
function previewLibraryUrl(value, pageUrl) {
    try {
        const page = new URL(pageUrl);
        const url = new URL(value, page);
        if (!['https:', 'http:'].includes(url.protocol) || url.origin !== page.origin || url.username || url.password) return '';
        return url.href.replaceAll('&', '&amp;');
    } catch {
        return '';
    }
}

function configureLocalLibraries(source) {
    let bundle = replaceOnce(source, 'n.src=`https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js`',
        'n.src=new URL("./jszip.min.js",import.meta.url).href', 'ZIPの読み込み先');
    bundle = replaceOnce(bundle, 'e.libs&&(Object.keys(e.libs).filter(t=>e.libs[t]&&K9[t]).map(e=>({key:e,...K9[e]}))',
        'e.libs&&(Object.keys(e.libs).filter(t=>e.libs[t]&&t===`lucide`).map(e=>({...K9[e],url:new URL("./lucide.min.js",import.meta.url).href}))',
        'プレビュー用ライブラリの選択');
    bundle = replaceOnce(bundle, 'e.customLibs.forEach(e=>{let t=e.trim();',
        'e.customLibs.forEach(e=>{let t=(' + previewLibraryUrl.toString() + ')(e,location.href);if(!t)return;', 'プレビュー用カスタムURL');
    for (const [language, title] of [['ja', '📦 外部ライブラリ (CDN)'], ['en', '📦 External Libraries (CDN)']]) {
        const heading = language === 'ja' ? '📦 ライブラリ' : '📦 Libraries';
        const menuLabel = language === 'ja' ? '保存・読込など' : 'File tools';
        bundle = replaceOnce(bundle, 'title_libs:`' + title + '`', 'title_libs:`' + heading + '`,file_menu:' + JSON.stringify(menuLabel) + ',preview_library_help:' + JSON.stringify(LIBRARY_HELP[language]), 'ツールの表示名（' + language + '）');
    }
    return bundle;
}

function restoreProjectEditors(source) {
    // MonacoはsetValueの途中にも編集イベントを発火する。全欄を復元してから利用者の編集を受け付ける。
    let bundle = replaceOnce(source, 'setValues(e){this.instances.html.setValue(',
        'setValues(e){this.restoringProject=true;try{this.instances.html.setValue(', 'エディター一括復元の開始');
    bundle = replaceOnce(bundle, 'this.instances.php.setValue(e.php||``)},syncState(e,t)',
        'this.instances.php.setValue(e.php||``)}finally{this.restoringProject=false}},syncState(e,t)', 'エディター一括復元の終了');
    bundle = replaceOnce(bundle, 'let r=()=>{typeof e==`function`&&e()};this.instances.html.onDidChangeModelContent(r)',
        'let r=()=>{if(!this.restoringProject&&typeof e===`function`)e()};this.instances.html.onDidChangeModelContent(r)', '手入力の変更通知');
    const importHandler = bundle.match(/onImport:e=>\{let n=e\.target\.files\[0\];[^]*?r\.readAsText\(n\)\},onShare:/)?.[0];
    if (!importHandler) throw new Error('Code Studioのファイル取込処理を照合できません');
    return replaceOnce(bundle, importHandler, `onImport:event=>{
        const file = event.target.files[0];
        if (!file) return;
        event.target.value = "";
        const readFailed = () => alert(q9.t("alert_import_failed"));
        if (!CodeStudioSecurity.isProjectFileWithinLimit(file)) { readFailed(); return; }
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const tabs = CodeStudioSecurity.validateProjectTabs(JSON.parse(reader.result));
                if (!tabs) { alert(q9.t("alert_import_format_error")); return; }
                Ar.tabs = tabs;
                Ar.currentTabIdx = 0;
                const tab = Ar.getCurrentTab();
                Q9();
                G9.setValues(tab);
                Z9.syncLibsCheckboxes(tab);
                Z9.DOM.tabNote.value = tab.note || "";
                G9.updateLayout(tab.type, Ar.activeLang);
                n();
                X9.run(tab, t());
                Ar.save();
                Z9.showToast(q9.t("toast_import_success"));
            } catch { readFailed(); }
        };
        reader.onerror = readFailed;
        reader.readAsText(file);
    },onShare:`, 'インポート時の設定復元');
}

function fixHtmlControls(source) {
    let html = source;
    html = replaceOnce(html, '<button class="sidebar-toggle" id="sidebar-toggle" title="サイドバー開閉">☰</button>',
        '<button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-controls="sidebar" aria-expanded="true"><span aria-hidden="true">☰</span><span class="menu-label" data-i18n="file_menu">保存・読込など</span></button>', 'サイドバーの開閉ボタン');
    html = replaceOnce(html, 'プレビューは任意のJSとCDNを読みます。', 'プレビューでは入力したJavaScriptと同梱版のLucide Iconsが動きます。', 'プレビューの説明');
    html = replaceOnce(html, '<h4 data-i18n="title_libs">📚 外部ライブラリ (CDN)</h4>',
        '<h4 data-i18n="title_libs">📦 ライブラリ</h4><p data-i18n="preview_library_help">' + LIBRARY_HELP.ja + '</p><a href="./assets/third-party-notices.txt" target="_blank" rel="noopener">Licenses</a>', 'Toolsのライブラリ説明');
    html = replaceOnce(html, 'Tailwind CSS などの外部ライブラリ(CDN)のワンクリック読み込みや、カスタムCDN追加機能が利用可能です。',
        '同梱版のLucide Iconsと、ZIPに記録する外部ライブラリを選べます。', 'ヘルプのライブラリ説明');
    for (const id of CLOSE_IDS) {
        const pattern = new RegExp(`(<button\\b[^>]*\\bid="${id}"[^>]*>)✕(</button>)`, 'g');
        if ([...html.matchAll(pattern)].length !== 1) throw new Error(`Code Studioの閉じるボタンが一意に見つかりません: ${id}`);
        html = html.replace(pattern, (_, opening, closing) => `${opening.slice(0, -1)} aria-label="閉じる">${CLOSE_ICON}${closing}`);
    }
    html = replaceOnce(html, '>⚙ KatakataLab <span', `>${GEAR_ICON} KatakataLab <span`, 'ロゴ');
    const guide = '<a href="/guides/codestudio-guide.html"';
    const notes = '<a href="/guides/tool-updates.html#code-studio" target="_blank" rel="noopener" aria-label="更新履歴（新しいタブで開く）" style="display:inline-block;padding:.6em;color:var(--text-main);text-decoration:underline">更新履歴</a>';
    html = replaceOnce(html, guide, `${notes}\n                ${guide}`, 'ヘルプのガイドリンク');
    html = replaceOnce(html, '<section class="preview-pane">', '<section class="preview-pane"><button id="mobile-open-preview" type="button"><span data-i18n="title_preview">👀 プレビュー</span></button>', 'プレビュー入口');
    return replaceOnce(html, '</head>', `${TOOLBAR_STYLE}\n</head>`, 'head');
}

function initializeMobileNavigation(source) {
    const setup = 'window.CodeStudio.UI.setupSwipeNavigation();';
    if (source.split(setup).length !== 3) throw new Error('Code Studioのナビゲーション初期化箇所が変わりました');
    // プレビュー切替はDOMだけで動く。エディターの準備を待つ分岐から外し、一度だけ登録する。
    const ready = `const panel = document.getElementById('sidebar');
        const trigger = document.getElementById('sidebar-toggle');
        if (window.innerWidth <= CONFIG.MOBILE_WIDTH) panel.classList.add('closed');
        const syncSidebar = () => {
            panel.inert = panel.classList.contains('closed');
            trigger.setAttribute('aria-expanded', String(!panel.inert));
        };
        syncSidebar();
        new MutationObserver(syncSidebar).observe(panel, {attributes:true, attributeFilter:['class']});
        panel.addEventListener('keydown', event => {
            if (event.key === 'Escape' && !panel.inert) {
                event.preventDefault();
                panel.classList.add('closed');
                trigger.focus();
            }
        });
        ${setup}
        pollEditorInitialization();`;
    return replaceOnce(source.replaceAll(setup, ''), 'pollEditorInitialization();', ready, 'エディター初期化');
}

function prepareCodeStudioRevision(projectRoot) {
    const project = path.resolve(projectRoot);
    const source = path.join(project, '.code-studio');
    const contracts = new Map(JSON.parse(fs.readFileSync(path.join(project, '../qa/published-dependencies.json'), 'utf8'))
        .files.filter(entry => entry.path.startsWith(SOURCE_PREFIX)).map(entry => [entry.path.slice(SOURCE_PREFIX.length), entry]));
    const originals = new Map();
    for (const file of collectReachableCodeStudio(source).reachableFiles) {
        const relative = path.relative(source, file).split(path.sep).join('/');
        const entry = contracts.get(relative);
        const bytes = fs.readFileSync(file);
        if (!entry || bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) {
            throw new Error(`Code Studioの原本照合に失敗しました: ${relative}`);
        }
        if (relative !== 'index.html' && !relative.startsWith('assets/')) {
            throw new Error(`Code Studioに未確認の参照先があります: ${relative}`);
        }
        originals.set(relative, bytes);
    }
    const originalIndex = originals.get('index.html');
    const originalHtml = originalIndex.toString('utf8');
    // 次回のPublic QAも同じ入力を得られるよう、既に公開済みのHTML原本だけを保管する。
    // 配信ページとして実行させないため、内容のhashを付けた.binを使う。
    const archivePath = `qa-source/index-${sha256(originalIndex)}.bin`;
    const modules = [...originalHtml.matchAll(/<script\b[^>]*type="module"[^>]*src="\.\/(assets\/[^"/]+\.js)"[^>]*>/g)];
    if (modules.length !== 1) throw new Error('Code Studioのメインモジュールを一意に解決できません');
    const mainModule = modules[0][1];
    const assets = new Map([...originals].filter(([name]) => name.startsWith('assets/')));
    for (const library of LOCAL_LIBRARIES) {
        const bytes = fs.readFileSync(path.resolve(project, '..', library.source));
        if (sha256(bytes) !== library.sha256) throw new Error('Code Studioの同梱ライブラリの版が変わりました: ' + library.source);
        assets.set('assets/' + library.name, bytes);
    }
    assets.set('assets/third-party-notices.txt', fs.readFileSync(path.join(project, 'scripts/code-studio-vendor-notices.txt')));
    const translated = fixTranslationMarkup(assets.get(mainModule).toString('utf8'));
    assets.set(mainModule, Buffer.from(restoreProjectEditors(configureLocalLibraries(translated))));
    const extension = 'assets/code-studio.js';
    assets.set(extension, Buffer.from(initializeMobileNavigation(assets.get(extension).toString('utf8'))));
    const html = fixHtmlControls(originalHtml);
    const digest = crypto.createHash('sha256').update(html);
    for (const [name, bytes] of [...assets].sort(([a], [b]) => a.localeCompare(b))) {
        digest.update(`\0${name}\0${bytes.length}\0`).update(bytes);
    }
    // 言語モジュールがメインモジュール名をimportするため、グラフ全体を同じ版のURLへ移す。
    const directory = `assets-ui-${digest.digest('hex').slice(0, 20)}`;
    return { originals, assets, mainModule, directory, archivePath, html: html.replaceAll('./assets/', `./${directory}/`) };
}

function finalizeCodeStudioBuild(buildRoot, { projectRoot = path.resolve(__dirname, '..'), checkOnly = false } = {}) {
    const build = path.resolve(buildRoot);
    if (path.basename(build) !== 'dist' || build === path.resolve(projectRoot)) {
        throw new Error('Code Studioの配信出力には独立したdistディレクトリが必要です');
    }
    const root = path.join(build, 'code-studio');
    const revision = prepareCodeStudioRevision(projectRoot);
    // 既存タブ用のassetsは原本のまま残す。sourceやPrivate原本へ書き戻さない。
    for (const [name, expected] of revision.originals) {
        if (name === 'index.html') continue;
        const target = path.join(root, name);
        if (!fs.existsSync(target) || !fs.readFileSync(target).equals(expected)) {
            throw new Error(`Code Studioのコピー済み原本が一致しません: ${name}`);
        }
    }
    const index = path.join(root, 'index.html');
    const currentHtml = fs.readFileSync(index, 'utf8');
    if (currentHtml !== revision.originals.get('index.html').toString('utf8') && currentHtml !== revision.html) {
        throw new Error('Code Studioの配信HTMLに未確認の変更があります');
    }
    const archive = path.join(root, revision.archivePath);
    const originalIndex = revision.originals.get('index.html');
    if (fs.existsSync(archive) && !fs.readFileSync(archive).equals(originalIndex)) {
        throw new Error('Code StudioのQA用HTML原本が一致しません');
    }
    if (checkOnly) {
        if (!fs.existsSync(archive)) throw new Error('Code StudioのQA用HTML原本がありません');
    } else {
        fs.mkdirSync(path.dirname(archive), { recursive: true });
        fs.writeFileSync(archive, originalIndex);
    }
    for (const [name, bytes] of revision.assets) {
        const target = path.join(root, name.replace(/^assets\//, `${revision.directory}/`));
        if (checkOnly) {
            if (!fs.existsSync(target) || !fs.readFileSync(target).equals(bytes)) throw new Error(`Code StudioのUI配信資産が一致しません: ${name}`);
        } else {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, bytes);
        }
    }
    if (checkOnly) {
        if (currentHtml !== revision.html) throw new Error('Code StudioのUI修正が配信HTMLへ反映されていません');
    } else {
        fs.writeFileSync(index, revision.html);
    }
    return { directory: revision.directory, mainModule: revision.mainModule, assetCount: revision.assets.size, archivePath: revision.archivePath };
}

module.exports = { fixTranslationMarkup, fixHtmlControls, previewLibraryUrl, prepareCodeStudioRevision, finalizeCodeStudioBuild };

if (require.main === module) {
    try {
        const result = finalizeCodeStudioBuild(process.argv[2] || 'dist', { checkOnly: process.argv.includes('--check') });
        console.log(`Code Studio UI: ${result.assetCount} assets verified; ${result.directory}`);
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    }
}
