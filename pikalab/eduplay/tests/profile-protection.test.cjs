const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../common.js'), 'utf8');

function runtime(raw, readBlocked = false) {
    let stored = raw, writes = 0;
    const localStorage = {
        getItem() { if (readBlocked) throw Error('blocked'); return stored; },
        setItem(key, value) { writes++; stored = value; }
    };
    const scope = { localStorage, console: { log() {}, warn() {}, error() {} }, setTimeout() {} };
    scope.window = scope;
    const context = vm.createContext(scope);
    vm.runInContext(source, context);
    return { save: () => vm.runInContext('saveEduSoundSettings(localStorage, false, 0.2)', context),
        award: () => vm.runInContext('EduUtils.awardEduplayBadge()', context),
        get raw() { return stored; }, get writes() { return writes; } };
}

test('Unreadable shared profile is preserved by sound and badge actions', () => {
    for (const raw of ['{broken', '[]', 'null', 'false', '42', '""', '']) {
        const h = runtime(raw);
        assert.equal(h.save(), false);
        h.award();
        assert.equal(h.raw, raw);
        assert.equal(h.writes, 0);
    }
    const blocked = runtime('{"future":7}', true);
    assert.equal(blocked.save(), false);
    blocked.award();
    assert.equal(blocked.raw, '{"future":7}');
    assert.equal(blocked.writes, 0);
});

test('Missing and valid shared profiles still save and award one badge', () => {
    for (const initial of [null, '{"future":7,"badges":["other"]}']) {
        const h = runtime(initial);
        assert.equal(h.save(), true);
        h.award();
        h.award();
        const profile = JSON.parse(h.raw);
        assert.equal(profile.isMuted, true);
        assert.equal(profile.badges.filter(x => x === 'eduplay').length, 1);
        assert.equal(h.writes, 2);
        if (initial !== null) { assert.equal(profile.future, 7); assert.ok(profile.badges.includes('other')); }
    }
});

test('Invalid volume dB values keep the quiet default without changing the profile', () => {
    const { loadEduSoundSettings } = require('../common.js');
    const values = [null, '', '  ', false, true, [], [0], {}, 'garbage', 'Infinity', '0', 0, -20, -40, -80, '-20', '-40', 20, -200, undefined];
    for (const volumeDb of values) for (const isMuted of [true, false, undefined]) {
        const raw = JSON.stringify({ name: 'QA', stars: 7, volumeDb, isMuted });
        let writes = 0;
        const settings = loadEduSoundSettings({ getItem: () => raw, setItem: () => { writes++; } });
        const valid = typeof volumeDb === 'number' || (typeof volumeDb === 'string' && volumeDb.trim() !== '');
        const expected = valid && Number.isFinite(Number(volumeDb))
            ? Math.min(1, Math.max(0.01, Math.pow(10, Number(volumeDb) / 40))) : 0.1;
        assert.ok(Math.abs(settings.volume - expected) < 1e-9, raw);
        assert.equal(settings.isOn, isMuted !== true, raw);
        assert.equal(writes, 0, raw);
    }
});


function splitRuntime(values, deny = new Set()) {
    const records = new Map(Object.entries(values)), writes = [], listeners = {};
    const storage = {
        getItem(key) { if (deny.has(key)) throw Error('blocked'); return records.has(key) ? records.get(key) : null; },
        setItem(key, value) { writes.push(key); records.set(key, value); },
    };
    const spoken = [], canceled = [];
    const scope = { localStorage: storage, console: { log() {}, warn() {}, error() {} },
        setTimeout() {}, addEventListener(name, cb) { listeners[name] = cb; },
        speechSynthesis: { getVoices: () => [], speak: u => spoken.push(u), cancel: () => canceled.push(true) } };
    scope.window = scope;
    const context = vm.createContext(scope); vm.runInContext(source, context);
    return { records, writes, canceled, storage, deny,
        read: () => vm.runInContext('({isOn:EduSound.isOn,volume:EduSound.volume})',context),
        load: () => vm.runInContext('loadEduSoundSettings(localStorage)',context),
        save: (on,volume) => vm.runInContext('saveEduSoundSettings(localStorage,'+on+','+volume+')',context),
        award: () => vm.runInContext('EduUtils.awardEduplayBadge()',context),
        event: (key, area=storage) => listeners.storage?.({key,storageArea:area}) };
}
const currentKey='pikalab_profile_v1', legacyKey='wonder_school_profile_v2';
const currentProfile={name:'QA',isMuted:true,volumeDb:-40,badges:['current'],visitCounts:{eduplay:7},unknown:'keep'};
const legacyProfile={name:'QA-old',isMuted:false,volumeDb:-20,badges:['legacy']};

test('EduPlay prefers the current TOP profile and writes only the latest authoritative record',()=>{
    const c=JSON.stringify(currentProfile), l=JSON.stringify(legacyProfile);
    const t=splitRuntime({[currentKey]:c,[legacyKey]:l});
    assert.equal(t.read().isOn,false);
    assert.equal(t.read().volume,0.1);
    assert.equal(t.save(true,0.25),true);
    const after=JSON.parse(t.records.get(currentKey));
    assert.equal(after.isMuted,false); assert.equal(after.unknown,'keep');
    assert.deepEqual(after.visitCounts,{eduplay:7});
    assert.equal(t.records.get(legacyKey),l);
    t.award();t.award();
    assert.deepEqual(JSON.parse(t.records.get(currentKey)).badges,['current','eduplay']);
    assert.deepEqual(t.writes,[currentKey,currentKey]);
});

test('Missing current profile uses the legacy key, unreadable current is never replaced by legacy',()=>{
    const l=JSON.stringify(legacyProfile);
    const legacy=splitRuntime({[legacyKey]:l});
    assert.equal(legacy.read().isOn,true);
    assert.equal(legacy.save(false,0.2),true); assert.equal(legacy.writes[0],legacyKey);
    for(const raw of ['{broken','', 'null','[]','false']) {
        const t=splitRuntime({[currentKey]:raw,[legacyKey]:l});
        assert.equal(t.save(false,0.2),false);t.award();
        assert.equal(t.records.get(currentKey),raw);assert.equal(t.records.get(legacyKey),l);
        assert.equal(t.writes.length,0);
    }
    const t=splitRuntime({[currentKey]:JSON.stringify(currentProfile),[legacyKey]:l},new Set([currentKey]));
    assert.equal(t.save(false,0.2),false);t.award();assert.equal(t.writes.length,0);
});

test('EduPlay reads cross-tab current mute changes without writing, and ignores unrelated/denied updates',()=>{
    const t=splitRuntime({[currentKey]:JSON.stringify({...currentProfile,isMuted:false})});
    t.records.set(currentKey,JSON.stringify({...currentProfile,isMuted:true}));
    t.event('unrelated');assert.equal(t.read().isOn,true);
    t.event(currentKey,{});assert.equal(t.read().isOn,true);
    t.event(currentKey);assert.equal(t.read().isOn,false);assert.equal(t.canceled.length,1);
    t.records.set(currentKey,JSON.stringify({...currentProfile,isMuted:false}));
    t.deny.add(currentKey);t.event(currentKey);assert.equal(t.read().isOn,false);
    t.deny.delete(currentKey);t.event(currentKey);assert.equal(t.read().isOn,true);assert.equal(t.writes.length,0);
});
