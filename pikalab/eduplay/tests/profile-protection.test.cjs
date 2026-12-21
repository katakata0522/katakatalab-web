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