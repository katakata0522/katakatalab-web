const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { copyReachableCodeStudio } = require('../../.github/scripts/copy-code-studio-reachable.cjs');
const { fixTranslationMarkup, previewLibraryUrl, prepareCodeStudioRevision, finalizeCodeStudioBuild } = require('../scripts/finalize-code-studio-ui.cjs');

const projectRoot = path.resolve(__dirname, '..');

test('複数のコード欄を読み込む途中では自動保存せず、次の手入力で変更を保存する', () => {
    const revision = prepareCodeStudioRevision(projectRoot);
    const bundle = revision.assets.get(revision.mainModule).toString('utf8');
    const setter = bundle.match(/setValues\(e\)(\{[^]*?\}),syncState\(e,t\)/)[1];
    const listener = bundle.match(/let r=(\(\)=>\{[^}]*\});this\.instances\.html\.onDidChangeModelContent\(r\)/)[1];
    const restore = vm.runInNewContext('(function(e)' + setter + ')');
    const register = vm.runInNewContext('(function(e){ return ' + listener + ' })');
    const project = { html: '<h1>test</h1>', css: 'h1{color:green}', js: 'document.title="updated"', json: '{}', php: 'source' };
    const fields = { ...project };
    let saves = 0;
    const editor = { instances: {} };
    const changed = register.call(editor, () => {
        saves++;
        for (const key of Object.keys(fields)) fields[key] = editor.instances[key].value;
    });
    for (const key of Object.keys(fields)) {
        editor.instances[key] = { value: '', setValue(value) { this.value = value; changed(); } };
    }
    restore.call(editor, fields);
    assert.equal(saves, 0);
    assert.deepEqual(fields, project);
    editor.instances.css.setValue('h1{color:blue}');
    assert.equal(saves, 1);
    assert.deepEqual(fields, { ...project, css: 'h1{color:blue}' });
});

test('ZIP生成とLucideは同じ配信版の資産を読み、プレビューには外部のカスタムURLを埋め込まない', () => {
    const revision = prepareCodeStudioRevision(projectRoot);
    const bundle = revision.assets.get(revision.mainModule).toString('utf8');
    for (const [name, vendor] of [['jszip.min.js', 'qrcode/vendor'], ['lucide.min.js', 'doujin-calc/js']]) {
        const original = fs.readFileSync(path.resolve(projectRoot, '..', vendor, name));
        assert.deepEqual(revision.assets.get('assets/' + name), original);
        assert.ok(bundle.includes('new URL("./' + name + '",import.meta.url).href'));
    }
    assert.doesNotMatch(bundle, /cdnjs\.cloudflare\.com\/ajax\/libs\/jszip/);
    assert.match(revision.html, /data-i18n="preview_library_help"/);
    assert.ok(revision.html.includes('./' + revision.directory + '/third-party-notices.txt'));
    assert.match(revision.assets.get('assets/third-party-notices.txt').toString('utf8'), /Lucide Icons 0\.469\.0[\s\S]*JSZip 3\.10\.1/);
    assert.ok(bundle.includes(previewLibraryUrl.toString()));
    const editor = 'https://katakatalab.com/pikalab/code-studio/';
    assert.equal(previewLibraryUrl('assets/example.css?mode=1&size=2', editor), editor + 'assets/example.css?mode=1&amp;size=2');
    assert.equal(previewLibraryUrl('https://cdn.example.com/library.js', editor), '');
    assert.equal(previewLibraryUrl('http://katakatalab.com/library.js', editor), '');
});

test('組み込み説明文を日本語・英語へ繰り返し切り替えても改行と強調を丸ごと更新し、他のアイコンを保つ', () => {
    const revision = prepareCodeStudioRevision(projectRoot);
    const bundle = revision.assets.get(revision.mainModule).toString('utf8');
    const method = bundle.match(/updateLanguageUI\(\)\{([\s\S]*?)\}\},J9=/)?.[1];
    assert.ok(method, '実際の配信バンドルの翻訳メソッドを検査する');
    const rich = ['modal_import_desc', 'modal_help_debug_desc'].map(key => ({
        dataset: { i18n: key }, children: [{ tagName: 'BR' }],
        childNodes: [{ nodeType: 3, textContent: '古い先頭文' }], innerHTML: '古い先頭文<br>古い末尾文'
    }));
    const labelText = { nodeType: 3, textContent: '古いラベル' };
    const iconLabel = {
        dataset: { i18n: 'other_label' }, children: [{ tagName: 'SVG' }], childNodes: [labelText],
        set innerHTML(_) { throw new Error('無関係なアイコンを消してはいけません'); }
    };
    const update = vm.runInNewContext(`(function(){${method}})`, {
        Node: { TEXT_NODE: 3 },
        document: { querySelectorAll: selector => selector === '[data-i18n]' ? [...rich, iconLabel] : [] }
    });
    for (const suffix of ['日本語', 'English', '日本語']) {
        const translations = {
            modal_import_desc: `${suffix}の説明<br>HTML/CSS/JS`,
            modal_help_debug_desc: `<b>${suffix}</b>の説明<br>Logs`,
            other_label: suffix
        };
        update.call({ t: key => translations[key] });
        for (const element of rich) assert.equal(element.innerHTML, translations[element.dataset.i18n]);
        assert.equal(labelText.textContent, suffix);
        assert.equal(iconLabel.children[0].tagName, 'SVG');
    }
});

test('未知または重複する翻訳処理を推測で書き換えない', () => {
    const original = 'if(n)if(e.children.length===0)e.innerHTML=n;else';
    assert.throws(() => fixTranslationMarkup('new implementation'), /一意/);
    assert.throws(() => fixTranslationMarkup(original + original), /一意/);
});

test('原本と既存URLを保って配信グラフを版付きURLへ出力し、後からの改変を検証で拒否する', () => {
    const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'code-studio-ui-'));
    try {
        const build = path.join(temporary, 'dist');
        const root = path.join(build, 'code-studio');
        copyReachableCodeStudio(path.join(projectRoot, '.code-studio'), root);
        const revision = prepareCodeStudioRevision(projectRoot);
        const result = finalizeCodeStudioBuild(build);
        finalizeCodeStudioBuild(build);
        finalizeCodeStudioBuild(build, { checkOnly: true });
        assert.equal(result.assetCount, revision.assets.size);
        for (const [name, original] of revision.originals) {
            assert.ok(fs.readFileSync(path.join(projectRoot, '.code-studio', name)).equals(original), name);
            if (name !== 'index.html') assert.ok(fs.readFileSync(path.join(root, name)).equals(original), name);
        }
        const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
        assert.match(html, /id="help-modal"[\s\S]*?href="\/guides\/tool-updates\.html#code-studio" target="_blank"/);
        assert.ok(html.includes(`./${result.directory}/${path.basename(result.mainModule)}`));
        const originalIndex = revision.originals.get('index.html');
        const originalHash = crypto.createHash('sha256').update(originalIndex).digest('hex');
        assert.equal(result.archivePath, `qa-source/index-${originalHash}.bin`);
        const manifest = JSON.parse(fs.readFileSync(path.join(projectRoot, '../qa/published-dependencies.json'), 'utf8'));
        const indexContract = manifest.files.find(entry => entry.path === 'pikalab/.code-studio/index.html');
        assert.equal(indexContract.url, `https://katakatalab.com/pikalab/code-studio/${result.archivePath}`);
        assert.equal(indexContract.bytes, originalIndex.length);
        assert.equal(indexContract.sha256, originalHash);
        const archive = path.join(root, result.archivePath);
        assert.ok(fs.readFileSync(archive).equals(originalIndex), '次回QAの取得元は原本と1byteも違わない');
        fs.appendFileSync(archive, '\n');
        assert.throws(() => finalizeCodeStudioBuild(build, { checkOnly: true }), /QA用HTML原本が一致/);
        assert.throws(() => finalizeCodeStudioBuild(build), /QA用HTML原本が一致/);
        fs.rmSync(archive);
        assert.throws(() => finalizeCodeStudioBuild(build, { checkOnly: true }), /QA用HTML原本がありません/);
        finalizeCodeStudioBuild(build);
        const revisedModule = path.join(root, result.directory, path.basename(result.mainModule));
        fs.appendFileSync(revisedModule, '\n/* unexpected modification */');
        assert.throws(() => finalizeCodeStudioBuild(build, { checkOnly: true }), /配信資産が一致/);
    } finally {
        fs.rmSync(temporary, { recursive: true, force: true });
    }
});
