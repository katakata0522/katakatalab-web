const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers/homepage-runtime.cjs');

test('旧保存データは書込み拒否でも読み込めて、移行元を消さない', () => {
    let s; const removed = [];
    const storage = { getItem: key => key === s.STORAGE_KEY_LEGACY ? JSON.stringify({name:'旧プロフィール',badges:['color-lab']}) : null,
        setItem() { throw new Error('QuotaExceededError'); }, removeItem: key => removed.push(key) };
    s = setup({ storage });
    assert.equal(s.loadProfile(), true); assert.equal(s.userProfile.name, '旧プロフィール');
    assert.deepEqual(removed, []);
});

test('旧キー削除失敗でも移行済みの新データとプロフィールを失わない', () => {
    let s; const data = {};
    s = setup({ storage: { getItem: key => data[key] ?? null, setItem: (key,value) => data[key] = value,
        removeItem() { throw new Error('SecurityError'); } } });
    data[s.STORAGE_KEY_LEGACY] = JSON.stringify({name:'移行元',loginCount:3});
    assert.equal(s.loadProfile(), true); assert.equal(s.userProfile.loginCount, 3);
    assert.equal(JSON.parse(data[s.STORAGE_KEY]).name, '移行元');
    assert.ok(data[s.STORAGE_KEY_LEGACY]);
});

test('現行プロフィールを優先し、不要な旧キー読込をしない', () => {
    let s; const reads = [];
    s = setup({ storage: { getItem(key) { reads.push(key); if (key === s.STORAGE_KEY_LEGACY) throw Error('denied'); return '{"name":"現行"}'; }, setItem() {} } });
    assert.equal(s.loadProfile(), true); assert.equal(s.userProfile.name, '現行');
    assert.deepEqual(reads, [s.STORAGE_KEY]);
});

test('保存領域の読込拒否では削除せず、不正JSONのみ除去する', () => {
    const removed = [];
    const denied = setup({ storage: { getItem() { throw Error('denied'); }, removeItem: key => removed.push(key) } });
    assert.equal(denied.loadProfile(), false); assert.deepEqual(removed, []);
    const corrupt = setup(); corrupt.data[corrupt.STORAGE_KEY] = '{';
    assert.equal(corrupt.loadProfile(), false); assert.equal(corrupt.data[corrupt.STORAGE_KEY], undefined);
});

test('初期値の配列・辞書は復元間で共有せず、非有限数を採用しない', () => {
    const s = setup(); s.userProfile.badges.push('color-lab'); s.userProfile.playCounts['color-lab'] = 10;
    const next = s.normalizeProfileData(null);
    assert.equal(next.badges.length, 0); assert.equal(Object.keys(next.playCounts).length, 0);
    const bad = s.normalizeProfileData(JSON.parse('{"volumeDb":1e309,"playCounts":{"color-lab":1e309}}'));
    assert.equal(bad.volumeDb, -20); assert.equal(bad.playCounts['color-lab'], 0);
});

test('同期・入れ子の保存をまとめ、次の通常保存は延期しない', () => {
    const s = setup();
    s.batchProfileUpdates(() => {
        s.userProfile.loginCount++;
        s.addBadge('first-login');
        s.batchProfileUpdates(() => s.saveProfile());
        s.saveProfile(); assert.equal(s.counts.writes, 0);
    });
    assert.equal(s.counts.writes, 1); assert.equal(JSON.parse(s.data[s.STORAGE_KEY]).loginCount, 1);
    s.saveProfile(); assert.equal(s.counts.writes, 2);
});

test('書込み拒否後もその場の起動記録が動き、次回保存を再試行する', () => {
    let attempts = 0;
    const s = setup({ storage: { getItem: () => null, setItem() { attempts++; throw Error('quota'); } } });
    const app = s.getTodayMissionApp().app;
    assert.doesNotThrow(() => s.launchApp(app.url,app.appName,app.id));
    assert.equal(attempts, 1); assert.equal(s.userProfile.playCounts[app.id], 1);
    s.launchApp(app.url,app.appName,app.id); assert.equal(attempts, 2);
});

test('初期読込失敗時は保存済みの現行キーも旧キーも上書きしない', () => {
    for (const useLegacy of [false, true]) {
        let s; let denied = true; const data = {}; let writes = 0;
        s = setup({ storage: {
            getItem(key) { if (denied && key === (useLegacy ? s.STORAGE_KEY_LEGACY : s.STORAGE_KEY)) throw Error('denied'); return data[key] ?? null; },
            setItem(key, value) { writes++; data[key] = value; },
            removeItem(key) { delete data[key]; }
        }});
        const key = useLegacy ? s.STORAGE_KEY_LEGACY : s.STORAGE_KEY;
        const saved = JSON.stringify({ name: 'Existing', badges: ['color-lab'], loginCount: 9, playCounts: {'color-lab':21} });
        data[key] = saved;
        assert.equal(s.loadProfile(), false);
        assert.equal(s.isProfileReadUnavailable(), true);
        s.userProfile.name = 'Temporary';
        assert.equal(s.saveProfile(), false);
        denied = false;
        assert.equal(s.saveProfile(), false);
        assert.equal(data[key], saved);
        assert.equal(writes, 0);
    }
});

test('一時利用は明示選択後だけ入れ、読込復旧後も保存せず、ログアウトでも記録を削除しない', () => {
    let s; let denied = true; const data = {}; const removed = [];
    s = setup({ confirmReset: true, storage: {
        getItem(key) { if (denied) throw Error('denied'); return data[key] ?? null; },
        setItem(key, value) { data[key] = value; },
        removeItem(key) { removed.push(key); delete data[key]; }
    }});
    const current = JSON.stringify({ name: 'Existing', loginCount: 9 });
    const legacy = JSON.stringify({ name: 'Legacy' });
    data[s.STORAGE_KEY] = current; data[s.STORAGE_KEY_LEGACY] = legacy;
    assert.equal(s.beginTemporaryProfile(), false);
    assert.equal(s.loadProfile(), false);
    s.userProfile.name = 'Unconfirmed';
    assert.equal(s.beginTemporaryProfile(), true);
    assert.equal(s.userProfile.name, 'ゲスト');
    assert.equal(s.isTemporaryProfile(), true);
    assert.equal(s.isProfileReadUnavailable(), false);
    const app = s.getTodayMissionApp().app;
    s.launchApp(app.url, app.appName, app.id);
    assert.equal(s.userProfile.playCounts[app.id], 1);
    denied = false;
    assert.equal(s.saveProfile(), false);
    assert.equal(s.loadProfile(), false);
    s.resetUserData();
    assert.deepEqual(removed, []);
    assert.equal(s.getReloadCount(), 1);
    assert.equal(data[s.STORAGE_KEY], current);
    assert.equal(data[s.STORAGE_KEY_LEGACY], legacy);
});

test('再読み込み後は既存記録を復元し、空の保存先だけ通常ログインを許可する', () => {
    const seed = setup();
    const saved = JSON.stringify({ name:'Existing', loginCount:9, badges:['color-lab'], playCounts:{'color-lab':21} });
    const existing = setup({ stored: {[seed.STORAGE_KEY]: saved} });
    assert.equal(existing.loadProfile(), true);
    assert.equal(existing.isProfileReadUnavailable(), false);
    assert.equal(existing.userProfile.name, 'Existing');
    assert.equal(existing.userProfile.loginCount, 9);
    assert.equal(existing.userProfile.playCounts['color-lab'], 21);
    assert.equal(existing.beginTemporaryProfile(), false);
    const empty = setup();
    assert.equal(empty.loadProfile(), false);
    assert.equal(empty.isProfileReadUnavailable(), false);
    empty.userProfile.name = 'New';
    assert.equal(empty.saveProfile(), true);
    assert.equal(JSON.parse(empty.data[seed.STORAGE_KEY]).name, 'New');
});

test('別タブの設定だけを読み取り、読取操作では保存しない', () => {
    const s = setup();
    s.data[s.STORAGE_KEY] = JSON.stringify({name:'Existing', loginCount:9, badges:['color-lab'], playCounts:{'color-lab':21}, darkMode:false, textSize:'normal', reduceMotion:false, volumeDb:-28, isMuted:true});
    assert.equal(s.loadProfile(), true);
    const original = JSON.parse(s.data[s.STORAGE_KEY]);
    const external = {...original, darkMode:true, textSize:'large', reduceMotion:true, volumeDb:-8, isMuted:false};
    s.data[s.STORAGE_KEY] = JSON.stringify(external);
    s.resetCounts();
    assert.equal(s.syncExternalProfilePreferences(), true);
    for (const key of ['darkMode','textSize','reduceMotion','volumeDb','isMuted']) assert.equal(s.userProfile[key],external[key]);
    assert.equal(s.userProfile.loginCount,9);
    assert.equal(s.userProfile.playCounts['color-lab'],21);
    assert.equal(s.counts.writes,0);
    s.data[s.STORAGE_KEY] = JSON.stringify(original);
    assert.equal(s.syncExternalProfilePreferences(),true);
    for (const key of ['darkMode','textSize','reduceMotion','volumeDb','isMuted']) assert.equal(s.userProfile[key],original[key]);
    assert.equal(s.counts.writes,0);
});

test('別タブ通知の到着前でも、操作対象以外の最新設定を古い値で上書きしない', () => {
    const s = setup();
    s.data[s.STORAGE_KEY] = JSON.stringify({name:'Existing', loginCount:9, badges:['color-lab'], playCounts:{'color-lab':21}, volumeDb:-28, isMuted:true});
    s.loadProfile();
    const external = {...JSON.parse(s.data[s.STORAGE_KEY]), isMuted:false, volumeDb:-8, textSize:'large', reduceMotion:true};
    s.data[s.STORAGE_KEY] = JSON.stringify(external);
    s.userProfile.darkMode = true;
    assert.equal(s.saveProfile(),true);
    assert.deepEqual(JSON.parse(s.data[s.STORAGE_KEY]),{...external,darkMode:true});
});

test('書込失敗後の明示的な選択を別タブの変更で消さず、再保存時に他設定を反映する', () => {
    let s, denied=false; const data={};
    s=setup({storage:{getItem:key=>data[key]??null,setItem(key,value){if(denied)throw Error('quota');data[key]=value;}}});
    data[s.STORAGE_KEY]=JSON.stringify({name:'Existing',darkMode:false,isMuted:true,volumeDb:-28});
    s.loadProfile();
    denied=true;
    s.userProfile.darkMode=true;
    assert.equal(s.saveProfile(),false);
    const external={...JSON.parse(data[s.STORAGE_KEY]),isMuted:false,volumeDb:-8};
    data[s.STORAGE_KEY]=JSON.stringify(external);
    assert.equal(s.syncExternalProfilePreferences(),true);
    assert.equal(s.userProfile.darkMode,true);
    assert.equal(s.userProfile.isMuted,false);
    denied=false;
    assert.equal(s.saveProfile(),true);
    assert.deepEqual(JSON.parse(data[s.STORAGE_KEY]),{...external,darkMode:true});
});

test('表示後に読取拒否・破損・削除された現行キーを上書きしない', () => {
    let s, denied=false,writes=0; const data={};
    s=setup({storage:{getItem(key){if(denied)throw Error('denied');return data[key]??null;},setItem(key,value){writes++;data[key]=value;}}});
    data[s.STORAGE_KEY]=JSON.stringify({name:'Existing',darkMode:false,isMuted:true});
    s.loadProfile();
    const original=data[s.STORAGE_KEY];
    const initialWrites=writes;
    denied=true;
    s.userProfile.darkMode=true;
    assert.equal(s.syncExternalProfilePreferences(),false);
    assert.equal(s.saveProfile(),false);
    assert.equal(data[s.STORAGE_KEY],original);
    denied=false;
    for (const raw of ['{','null','[]','42']) {
        data[s.STORAGE_KEY]=raw;
        assert.equal(s.syncExternalProfilePreferences(),false);
        assert.equal(s.saveProfile(),false);
        assert.equal(data[s.STORAGE_KEY],raw);
    }
    delete data[s.STORAGE_KEY];
    assert.equal(s.saveProfile(),false);
    assert.equal(data[s.STORAGE_KEY],undefined);
    assert.equal(writes,initialWrites);
});

test('別タブの不正な設定型は採用しない', () => {
    const s=setup();
    s.data[s.STORAGE_KEY]=JSON.stringify({name:'Existing',darkMode:true,reduceMotion:true,textSize:'large',isMuted:true,volumeDb:-28});
    s.loadProfile();
    const current=JSON.parse(s.data[s.STORAGE_KEY]);
    s.data[s.STORAGE_KEY]=JSON.stringify({...current,darkMode:'false',reduceMotion:null,textSize:'unknown',isMuted:0,volumeDb:'-8'});
    assert.equal(s.syncExternalProfilePreferences(),false);
    for(const key of ['darkMode','reduceMotion','textSize','isMuted','volumeDb']) assert.equal(s.userProfile[key],current[key]);
});

test('新規入室前に別タブが保存したプロフィールと一時利用時の元データを上書きしない', () => {
    const s=setup();
    assert.equal(s.loadProfile(),false);
    s.data[s.STORAGE_KEY]=JSON.stringify({name:'Other tab',isMuted:true});
    s.userProfile.name='New';
    assert.equal(s.syncExternalProfilePreferences(),false);
    assert.equal(s.saveProfile(),false);
    assert.equal(JSON.parse(s.data[s.STORAGE_KEY]).name,'Other tab');
    let denied=true; const guest=setup({storage:{getItem(){if(denied)throw Error('denied');return '{"name":"Existing","isMuted":true}';},setItem(){throw Error('must not write');}}});
    assert.equal(guest.loadProfile(),false);
    assert.equal(guest.beginTemporaryProfile(),true);
    denied=false;
    assert.equal(guest.syncExternalProfilePreferences(),false);
    assert.equal(guest.saveProfile(),false);
    assert.equal(guest.userProfile.name,'ゲスト');
});

test('設定だけを保存する場合は別タブで更新された訪問記録と未知の項目も保持する', () => {
    const s=setup();
    s.data[s.STORAGE_KEY]=JSON.stringify({name:'Existing',loginCount:9,playCounts:{'color-lab':21},isMuted:true});
    s.loadProfile();
    const external={...JSON.parse(s.data[s.STORAGE_KEY]),loginCount:10,playCounts:{'color-lab':22},extraRecord:{a:7},isMuted:false,volumeDb:-8};
    s.data[s.STORAGE_KEY]=JSON.stringify(external);
    s.userProfile.darkMode=true;
    assert.equal(s.saveProfile(),true);
    assert.deepEqual(JSON.parse(s.data[s.STORAGE_KEY]),{...external,darkMode:true});
    s.userProfile.textSize='large';
    assert.equal(s.saveProfile(),true);
    assert.deepEqual(JSON.parse(s.data[s.STORAGE_KEY]),{...external,darkMode:true,textSize:'large'});
});
