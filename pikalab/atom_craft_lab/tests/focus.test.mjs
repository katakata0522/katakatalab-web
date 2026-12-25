import assert from 'node:assert/strict';
import test from 'node:test';
import { MOLECULE_RECIPES, BALANCE_STAGES } from '../js/data.js';
import { state } from '../js/state.js';

const nodes = new Map();
const body = { addEventListener(type, fn) { if (type === 'click') this.click = fn; } };
const document = { readyState: 'complete', body, activeElement: body,
    getElementById(id) { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); } };
function element(attrs = {}) {
    const classes = new Set();
    let html = '', children = [];
    const node = {
        textContent: '', style: {}, isConnected: true,
        getAttribute(key) { return attrs[key] ?? null; },
        closest(selector) { return selector === '[data-action]' && attrs['data-action'] ? this : null; },
        focus(options) { assert.deepEqual(options, { preventScroll: true }); document.activeElement = this; },
        get className() { return [...classes].join(' '); },
        set className(value) { classes.clear(); String(value).split(/\s+/).filter(Boolean).forEach(x => classes.add(x)); },
        classList: {
            add(x) { classes.add(x); if (x === 'hidden' && children.includes(document.activeElement)) document.activeElement = body; },
            remove(x) { classes.delete(x); },
            contains(x) { return classes.has(x); },
            toggle(x, force) { const next = force ?? !classes.has(x); if(next)this.add(x);else this.remove(x);return next; }
        },
        get innerHTML() { return html; },
        set innerHTML(value) {
            for(const button of children) { if(document.activeElement === button) document.activeElement = body; button.isConnected = false; }
            html = String(value);
            children = [...html.matchAll(/<button\b([^>]+)>/g)].map(m => element(Object.fromEntries([...m[1].matchAll(/\b(data-[\w-]+)="([^"]*)"/g)].map(a => [a[1], a[2]]))));
        },
        querySelectorAll(selector) {
            const kv = [...selector.matchAll(/\[(data-[\w-]+)="([^"]*)"\]/g)];
            assert.ok(kv.length, 'Only actual data attribute selectors supported: '+selector);
            return children.filter(child => kv.every(m => child.getAttribute(m[1]) === m[2]));
        },
        querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
    };
    return node;
}
globalThis.document = document;
globalThis.window = {};
globalThis.setInterval = () => 1;
await import('../js/app.js');
state.soundEnabled = false;
assert.equal(typeof body.click, 'function');

const missions = document.getElementById('craftMissionButtons');
const stages = document.getElementById('balanceStageSelector');
const mission = id => missions.querySelector('[data-action="select-mission"][data-recipe-id="'+id+'"]');
const stage = i => stages.querySelector('[data-action="select-stage"][data-stage-index="'+i+'"]');
const click = target => { assert.ok(target); body.click({target}); };

test('Focused molecule selection survives replacement of all mission buttons', () => {
    for (const recipe of MOLECULE_RECIPES) {
        const before = mission(recipe.id);
        document.activeElement = before;
        click(before);
        assert.equal(before.isConnected, false);
        assert.equal(state.selectedRecipeId, recipe.id);
        assert.equal(document.activeElement, mission(recipe.id));
        assert.notEqual(document.activeElement, before);
    }
});
test('Focused stage selection survives replacement, restoring stage without changing coefficients', () => {
    for (let i=0;i<BALANCE_STAGES.length;i++) {
        const before = stage(i);
        document.activeElement = before;
        click(before);
        assert.equal(before.isConnected, false);
        assert.equal(state.currentStageIndex, i);
        assert.deepEqual(state.reactantCoeffs, BALANCE_STAGES[i].reactants.map(() => 1));
        assert.deepEqual(state.productCoeffs, BALANCE_STAGES[i].products.map(() => 1));
        assert.equal(document.activeElement, stage(i));
    }
});
test('Unfocused pointer target does not steal an unrelated focus', () => {
    const other = element();
    document.activeElement = other;
    click(mission('H2O'));
    assert.equal(document.activeElement, other);
    click(stage(0));
    assert.equal(document.activeElement, other);
});
test('Next-stage feedback focus is restored on the new visible selection', () => {
    const feedback = document.getElementById('balanceFeedbackBox');
    state.reactantCoeffs = BALANCE_STAGES[0].reactants.map(x=>x.targetCoeff);
    state.productCoeffs = BALANCE_STAGES[0].products.map(x=>x.targetCoeff);
    click(element({'data-action':'verify-balance'}));
    const next = feedback.querySelector('[data-action="select-stage"][data-stage-index="1"]');
    assert.ok(next);
    document.activeElement = next;
    click(next);
    assert.equal(feedback.classList.contains('hidden'), true);
    assert.equal(state.currentStageIndex, 1);
    assert.equal(document.activeElement, stage(1));
});
test('Existing repeated coefficient operation retains focus and exact increments', () => {
    click(stage(0));
    const controls = document.getElementById('reactantsControlList');
    const selector = '[data-action="change-coeff"][data-index="0"][data-delta="1"]';
    document.activeElement = controls.querySelector(selector);
    for(let i=2;i<=4;i++){
        click(document.activeElement);
        assert.equal(state.reactantCoeffs[0], i);
        assert.equal(document.activeElement, controls.querySelector(selector));
    }
});
