const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { withBrowserPage } = require('../../quest_board/tests/browser-test-helper.cjs');

const projectRoot = path.resolve(__dirname, '..');
const pikalabRoot = path.resolve(projectRoot, '..');
const scienceMaker = require(path.join(projectRoot, 'script.js'));
const {
    clampNumber,
    normalizeQuizAnswer,
    isValidStepId,
    getTopicsData,
    collectSafetyNotes,
    validatePlanShareData,
    parsePlanShareData,
    getPlanShareDataFromSearch,
    loadFromUrlParams
} = scienceMaker;

test('clampNumber: 範囲外や不正値を安全にクランプする', () => {
    assert.equal(clampNumber('abc', 1, 3, 2), 2);
    assert.equal(clampNumber(-1, 1, 3, 2), 1);
    assert.equal(clampNumber(9, 1, 3, 2), 3);
    assert.equal(clampNumber(2, 1, 3, 2), 2);
});

test('normalizeQuizAnswer: 許可された回答のみを通す', () => {
    assert.equal(normalizeQuizAnswer('time', '1day'), '1day');
    assert.equal(normalizeQuizAnswer('type', 'craft'), 'craft');
    assert.equal(normalizeQuizAnswer('time', 'invalid'), null);
    assert.equal(normalizeQuizAnswer('invalid-key', '1day'), null);
});

test('isValidStepId: 既知のステップIDのみ有効と判定する', () => {
    assert.equal(isValidStepId('step-quiz'), true);
    assert.equal(isValidStepId('step-results'), true);
    assert.equal(isValidStepId('step-plan'), true);
    assert.equal(isValidStepId('step-unknown'), false);
});

test('getTopicsData: 配列形式のtopicsデータを返す', () => {
    const backupTopics = globalThis.topics;
    try {
        globalThis.topics = [{ id: 'dummy' }];
        const data = getTopicsData();
        assert.ok(Array.isArray(data));
        assert.equal(data.length, 1);
    } finally {
        globalThis.topics = backupTopics;
    }
});

test('collectSafetyNotes: 共通注意とテーマ固有注意を安全に合成する', () => {
    const notes = collectSafetyNotes({
        safety: [
            '  テーマ固有の注意  ',
            '',
            '火気・加熱・刃物・薬品を使う作業は、必ず保護者の方と一緒に行ってください。',
            null
        ]
    });

    assert.ok(Array.isArray(notes));
    assert.ok(notes.includes('テーマ固有の注意'));
    assert.match(notes.join('\n'), /保護者/);
    assert.match(notes.join('\n'), /手洗い|片付け/);
    assert.match(notes.join('\n'), /中止/);
    assert.equal(
        notes.filter((note) => note === '火気・加熱・刃物・薬品を使う作業は、必ず保護者の方と一緒に行ってください。').length,
        1
    );
});

test('validatePlanShareData: 許可されたテーマと文字数内の計画書だけを複製して返す', () => {
    assert.equal(typeof validatePlanShareData, 'function');
    const source = {
        topicId: '1d_exp_1',
        createdAt: '2026/7/28',
        studentName: 'ぴか',
        title: '10円玉の研究',
        motivation: '気になったから',
        hypothesis: 'きれいになると思う',
        materials: '10円玉',
        method: '比べる'
    };

    const validated = validatePlanShareData(source, [{ id: '1d_exp_1' }]);
    assert.deepEqual(validated, source);
    assert.notEqual(validated, source);
});

test('validatePlanShareData: 未知のテーマ・型不正・過大な共有データを拒否する', () => {
    assert.equal(typeof validatePlanShareData, 'function');
    const valid = {
        topicId: '1d_exp_1',
        createdAt: '2026/7/28',
        studentName: '',
        title: '研究',
        motivation: '',
        hypothesis: '',
        materials: '',
        method: ''
    };
    const topics = [{ id: '1d_exp_1' }];

    assert.equal(validatePlanShareData({ ...valid, topicId: 'unknown' }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, title: 'あ'.repeat(81) }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, method: 'あ'.repeat(1001) }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, hypothesis: 123 }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, createdAt: 'a'.repeat(31) }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, createdAt: '不正な日付' }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, createdAt: '2026/2/30' }, topics), null);
    assert.equal(validatePlanShareData({ ...valid, unknown: '予期しない項目' }, topics), null);
});

test('parsePlanShareData: 壊れた文字列と過大な共有パラメータを拒否する', () => {
    assert.equal(typeof parsePlanShareData, 'function');
    assert.equal(parsePlanShareData('%%%', [{ id: '1d_exp_1' }]), null);
    assert.equal(parsePlanShareData('a'.repeat(25000), [{ id: '1d_exp_1' }]), null);
});

test('getPlanShareDataFromSearch: URLを解析しても保存処理を行わない', () => {
    assert.equal(typeof getPlanShareDataFromSearch, 'function');
    const source = {
        topicId: '1d_exp_1',
        createdAt: '2026/7/28',
        studentName: 'ぴか',
        title: '共有する研究',
        motivation: '',
        hypothesis: '',
        materials: '',
        method: ''
    };
    const encoded = Buffer.from(JSON.stringify(source), 'utf8').toString('base64url');

    assert.deepEqual(
        getPlanShareDataFromSearch(`?q=${encoded}`, [{ id: '1d_exp_1' }]),
        source
    );
    assert.equal(
        getPlanShareDataFromSearch(`?q=${encoded}&q=${encoded}`, [{ id: '1d_exp_1' }]),
        null
    );
    assert.equal(typeof loadFromUrlParams, 'function');
    assert.ok(!loadFromUrlParams.toString().includes('savePlanState('));
    assert.ok(!loadFromUrlParams.toString().includes('Storage.save('));
    assert.doesNotThrow(() => loadFromUrlParams());
});

test('共有計画書: 承認前とキャンセル時は既存画面・保存値を維持し、承認後だけ置き換える', async () => {
    const stored = {
        topicId: '1d_exp_1',
        createdAt: '2026/7/27',
        studentName: '現在の名前',
        title: '現在の研究',
        motivation: '現在のきっかけ',
        hypothesis: '現在の予想',
        materials: '現在の材料',
        method: '現在の方法'
    };
    const shared = {
        topicId: '1d_exp_1',
        createdAt: '2026/7/28',
        studentName: '共有の名前',
        title: '共有の研究',
        motivation: '共有のきっかけ',
        hypothesis: '共有の予想',
        materials: '共有の材料',
        method: '共有の方法'
    };
    const encoded = Buffer.from(JSON.stringify(shared), 'utf8').toString('base64url');
    const invalidEncoded = Buffer.from(
        JSON.stringify({ ...shared, createdAt: '不正な日付' }),
        'utf8'
    ).toString('base64url');

    await withBrowserPage(pikalabRoot, async ({ page, baseUrl }) => {
        await page.addInitScript((initialData) => {
            localStorage.setItem('scienceMakerData_v1', JSON.stringify(initialData));
        }, stored);

        await page.goto(`${baseUrl}/science_maker/?q=${invalidEncoded}`);
        await page.waitForFunction(() => !new URL(location.href).searchParams.has('q'));
        assert.equal(await page.locator('#plan-title').inputValue(), stored.title);
        assert.deepEqual(
            JSON.parse(await page.evaluate(() => localStorage.getItem('scienceMakerData_v1'))),
            stored
        );

        await page.goto(`${baseUrl}/science_maker/?q=${encoded}`);
        await page.locator('#share-import-modal[open]').waitFor();

        assert.equal(await page.locator('#plan-title').inputValue(), stored.title);
        assert.equal(await page.locator('#student-name').inputValue(), stored.studentName);
        assert.deepEqual(
            JSON.parse(await page.evaluate(() => localStorage.getItem('scienceMakerData_v1'))),
            stored
        );

        await page.locator('#share-import-cancel-btn').click();
        assert.equal(await page.locator('#plan-title').inputValue(), stored.title);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'plan-title');
        assert.deepEqual(
            JSON.parse(await page.evaluate(() => localStorage.getItem('scienceMakerData_v1'))),
            stored
        );
        assert.equal(new URL(page.url()).searchParams.has('q'), false);

        const documentRequests = [];
        page.on('request', request => {
            if (request.resourceType() === 'document') documentRequests.push(request.url());
        });
        await page.goto(`${baseUrl}/science_maker/?view=plan#q=${encoded}`);
        await page.locator('#share-import-modal[open]').waitFor();
        assert.ok(documentRequests.length > 0);
        assert.ok(documentRequests.every(url => !url.includes(encoded)));
        await page.locator('#share-import-confirm-btn').click();

        assert.equal(await page.locator('#plan-title').inputValue(), shared.title);
        assert.equal(await page.locator('#student-name').inputValue(), shared.studentName);
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'plan-title');
        assert.deepEqual(
            JSON.parse(await page.evaluate(() => localStorage.getItem('scienceMakerData_v1'))),
            shared
        );
        assert.equal(new URL(page.url()).searchParams.has('q'), false);
        assert.equal(new URL(page.url()).search, '?view=plan');
        assert.equal(new URL(page.url()).hash, '');

        await page.locator('#plan-result').fill('端末に保存する結果');
        await page.locator('#plan-discussion').fill('端末に保存する考察');
        await page.getByRole('button', { name: '研究計画のメモを共有' }).click();
        assert.match(await page.locator('#share-modal').innerText(), /名前は下の項目を選んだときだけ入ります/);
        const sharedPlan = async () => {
            const url = new URL(await page.locator('#share-link-input').inputValue());
            assert.equal(url.search, '');
            assert.ok(url.hash.startsWith('#q='));
            return JSON.parse(Buffer.from(url.hash.slice(3), 'base64url').toString('utf8'));
        };
        assert.equal((await sharedPlan()).studentName, '');
        assert.equal((await sharedPlan()).title, shared.title);
        assert.doesNotMatch(JSON.stringify(await sharedPlan()), /端末に保存する/);
        await page.locator('#share-include-name').check();
        assert.equal((await sharedPlan()).studentName, shared.studentName);
        await page.locator('#share-modal-close').click();
        await page.locator('#share-btn').click();
        assert.equal((await sharedPlan()).studentName, '');
        await page.locator('#share-modal-close').click();
        await page.evaluate(value => { location.hash = 'q=' + value; }, encoded);
        await page.locator('#share-import-modal[open]').waitFor();
        await page.locator('#share-import-cancel-btn').click();
        assert.equal(new URL(page.url()).hash, '');
    });
});

test('冒頭・計画の共有範囲・印刷と提出の説明を初期HTMLから読める', async () => {
    await withBrowserPage(pikalabRoot, async ({ page, baseUrl }) => {
        await page.route('**/*.js', route => route.abort());
        await page.goto(`${baseUrl}/science_maker/`);
        assert.match(await page.locator('header').innerText(), /時間や興味に合った研究テーマ/);
        assert.match(await page.locator('#share-btn').textContent(), /計画部分を共有/);
        assert.match(await page.locator('#share-modal-title').textContent(), /研究計画のメモを共有する/);
        assert.match(await page.locator('#share-modal').textContent(), /結果・考察」はこの端末に保存/);
        assert.match(await page.locator('#print-btn').textContent(), /研究メモを印刷/);
        assert.match(await page.locator('#plan-paper').textContent(), /学校から指定された用紙・形式・書き方を優先/);
    });
});

test('入力直後の再読込と離脱から計画を復元し、消去・取込キャンセル後は保存し直さない', async () => {
    await withBrowserPage(pikalabRoot, async ({ page, baseUrl }) => {
        const url = baseUrl + '/science_maker/';
        const savedKey = 'scienceMakerData_v1';
        const initial = { topicId: '1d_exp_1', createdAt: '2026/10/11', studentName: '',
            title: '見本の研究', motivation: '', hypothesis: '', materials: '', method: '' };
        const ready = () => page.waitForFunction(() => document.documentElement.dataset.scienceSummerSupportReady === 'true');
        await page.goto(url + 'style.css');
        await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [savedKey, initial]);
        await page.setViewportSize({ width: 320, height: 568 });
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Page.setFontSizes', { fontSizes: { standard: 32 } });
        await page.goto(url);
        await ready();
        const skip = page.locator('.skip-link');
        const hidden = await skip.boundingBox();
        assert.ok(hidden && hidden.y + hidden.height <= 1);
        await skip.focus();
        await page.waitForFunction(el => el.getBoundingClientRect().top >= 0, await skip.elementHandle());

        for (const [action, value] of [['reload', 'すぐに再読込'], ['leave', 'すぐに離脱']]) {
            // 実入力と同じイベントループで実ナビゲーションを始め、通常の500ms自動保存より先に離れる。
            await page.locator('#plan-motivation').evaluate((input, action) => {
                input.addEventListener('input', () => {
                    const typedAt = performance.now();
                    window.addEventListener('pagehide', () => {
                        sessionStorage.setItem('science-test-leave-ms', String(performance.now() - typedAt));
                    }, { once: true });
                    if (action === 'reload') location.reload();
                    else location.assign('style.css');
                }, { once: true });
            }, action);
            await Promise.all([
                page.waitForEvent('framenavigated', frame => frame === page.mainFrame()),
                page.locator('#plan-motivation').fill(value)
            ]);
            await page.waitForLoadState('domcontentloaded');
            const elapsed = await page.evaluate(() => sessionStorage.getItem('science-test-leave-ms'));
            assert.ok(elapsed !== null && Number(elapsed) < 500, action + ' before the pending autosave: ' + elapsed);
            if (action === 'leave') await page.goto(url);
            await ready();
            assert.equal(await page.locator('#plan-motivation').inputValue(), value);
        }

        const peer = await page.context().newPage();
        await peer.goto(url + 'style.css');
        await page.evaluate(() => {
            window.addEventListener('storage', e => {
                if (e.key === 'scienceMakerData_v1' && e.newValue === null) document.body.dataset.planCleared = 'true';
            });
        });
        await page.locator('#plan-motivation').fill('消去する見本');
        await peer.evaluate(key => localStorage.removeItem(key), savedKey);
        await page.waitForFunction(() => document.body.dataset.planCleared === 'true');
        await page.reload();
        await ready();
        assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), null);

        const shared = Buffer.from(JSON.stringify(initial), 'utf8').toString('base64url');
        await page.goto(url + '#q=' + shared);
        await page.locator('#share-import-cancel-btn').click();
        await page.reload();
        await ready();
        assert.equal(await page.evaluate(key => localStorage.getItem(key), savedKey), null);
    });
});

test('index.html: すべてのbuttonにtype=\"button\"が設定されている', () => {
    const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
    const buttonTags = html.match(/<button\b[^>]*>/g) || [];
    assert.ok(buttonTags.length > 0);
    buttonTags.forEach((tag) => {
        assert.match(tag, /type=\"button\"/);
    });
});

test('index.html: インラインonclickを使っていない', () => {
    const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
    assert.ok(!html.includes('onclick='));
});

test('index.html: 安全チェックの表示領域が存在する', () => {
    const html = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
    assert.ok(html.includes('id="plan-safety-list"'));
    assert.ok(html.includes('安全に進めるための共通ルール'));
});

test('予想を自動保存し、印刷では研究後の記録を全文表示して通知を除外する', async () => {
    await withBrowserPage(pikalabRoot, async ({ page, baseUrl }) => {
        await page.addInitScript(() => {
            if (localStorage.getItem('scienceMakerData_v1')) return;
            localStorage.setItem('scienceMakerData_v1', JSON.stringify({
                topicId: '1d_exp_1', createdAt: '2026/10/11',
                studentName: '', title: '合成検証の研究', motivation: '',
                hypothesis: '', materials: '', method: ''
            }));
        });
        await page.goto(`${baseUrl}/science_maker/`);
        await page.waitForFunction(() => document.documentElement.dataset.scienceSummerSupportReady === 'true');
        await page.locator('#plan-hypothesis').fill('合成検証：保存する予想');
        await page.waitForFunction(() => JSON.parse(localStorage.getItem('scienceMakerData_v1')).hypothesis === '合成検証：保存する予想');
        await page.reload();
        await page.waitForFunction(() => document.documentElement.dataset.scienceSummerSupportReady === 'true');
        assert.equal(await page.locator('#plan-hypothesis').inputValue(), '合成検証：保存する予想');

        await page.locator('#plan-result').fill('合成検証：結果を印刷する');
        const discussion = `${'合成検証の考察\n'.repeat(24)}考察の最後まで印刷する`;
        await page.locator('#plan-discussion').fill(discussion);
        await page.locator('#plan-next-question').fill('合成検証：次の疑問を印刷する');
        await page.emulateMedia({ media: 'print' });
        await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
        const printedText = await page.locator('#plan-paper').innerText();
        for (const expected of ['合成検証：保存する予想', '合成検証：結果を印刷する', '考察の最後まで印刷する', '合成検証：次の疑問を印刷する']) {
            assert.ok(printedText.includes(expected), expected);
        }
        assert.equal(await page.locator('#toast-container').isVisible(), false);
        await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
        await page.emulateMedia({ media: 'screen' });
        assert.equal(await page.locator('#plan-result').inputValue(), '合成検証：結果を印刷する');
        assert.equal(await page.locator('#plan-discussion').inputValue(), discussion);
    });
});

test('topics.js: 高リスクテーマには safety が定義されている', () => {
    const topicsSource = fs.readFileSync(path.join(projectRoot, 'topics.js'), 'utf8');
    const topicIds = ['1d_craft_1', '1d_obs_2', '1w_obs_1'];

    topicIds.forEach((id) => {
        const pattern = new RegExp(`id: '${id}'[\\s\\S]*?safety:\\s*\\[`, 'm');
        assert.match(topicsSource, pattern);
    });
});
