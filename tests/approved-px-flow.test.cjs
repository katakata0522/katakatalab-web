const test=require('node:test'),assert=require('node:assert/strict'),{controller}=require('./helpers/tool-controller.cjs');
const opts={elements:{rootBase:{value:'16'},pxInput:{value:'16'},codeFormatSelect:{value:'css'}}};
function px(options={}){return controller('px-rem-converter','getRoot,addCustomSize,deleteSize,copyCodeFormat,loadSavedData,getSizes:()=>customSizes', {...opts,...options});}
const flush=()=>new Promise(setImmediate);
test('decimal addition survives reload and appears in every format; deletion removes it',async()=>{
 const h=px();h.es.customPxInput.value='12.5';await h.es.addSizeBtn.click();assert(h.api.getSizes().includes(12.5));assert.equal(h.es.tableBody.children.find(row=>row.children[0].children[0].textContent==='12.5px').children[1].textContent,'0.7813rem');
 const r=px({saved:Object.fromEntries(h.storage)});assert(r.api.getSizes().includes(12.5));
 for(const [format,pattern] of [['css',/--fs-12p5:/],['scss',/\$fs-12p5:/],['tailwind',/'12.5':/],['classes',/\.text-12p5 \{/]]){r.es.codeFormatSelect.value=format;r.api.copyCodeFormat();await flush();assert.match(r.context.copied,pattern);assert.match(r.context.copied,/12.5px/);}
 r.api.deleteSize(12.5);r.api.copyCodeFormat();await flush();assert(!r.context.copied.includes('12.5px'));
});
test('invalid full addition is not partially parsed or rounded; duplicates and 80-row cap are retained',()=>{const h=px();const count=h.api.getSizes().length;for(const value of ['12px','','0','501','Infinity']){h.es.customPxInput.value=value;h.api.addCustomSize();assert.equal(h.api.getSizes().length,count);assert.equal(h.es.customPxInput.value,value);}h.es.customPxInput.value='16';h.api.addCustomSize();assert.equal(h.api.getSizes().length,count);const r=px({saved:{pxRemCustomSizes:JSON.stringify(Array.from({length:80},(_,i)=>i+1))}});r.es.customPxInput.value='100';r.api.addCustomSize();assert.equal(r.api.getSizes().length,80)});
test('empty edited list stays empty after reload and disables copy',()=>{const h=px();for(const value of [...h.api.getSizes()])h.api.deleteSize(value);assert(h.es.copyCssBtn.disabled);const r=px({saved:Object.fromEntries(h.storage)});assert.equal(r.api.getSizes().length,0);assert(r.es.copyCssBtn.disabled)});
test('invalid base holds source input and blocks result and code until corrected; last rem edit wins',async()=>{const h=px();h.es.remInput.value='2';await h.es.remInput.fire('input');h.es.rootBase.value='0';await h.es.rootBase.fire('input');assert.equal(h.es.rootBase.value,'0');assert.equal(h.es.remInput.value,'2');assert.equal(h.es.pxInput.value,'');assert(h.es.copyCssBtn.disabled);h.es.rootBase.value='10';await h.es.rootBase.fire('input');assert.equal(h.es.pxInput.value,20);assert(!h.es.copyCssBtn.disabled)});
test('corrupt saved list is never overwritten by default or later list editing',()=>{const h=px({saved:{pxRemCustomSizes:'broken JSON'}});assert.equal(h.writes.length,0);h.es.customPxInput.value='12.5';h.api.addCustomSize();assert.equal(h.storage.get('pxRemCustomSizes'),'broken JSON');assert.match(h.es.listMessage.textContent,/保存できません/)});
test('quota rejection retains prior record and gives no success message',()=>{const h=px();h.context.localStorage.setItem=()=>{throw Error('quota')};h.es.customPxInput.value='12.5';h.api.addCustomSize();assert(h.api.getSizes().includes(12.5));assert.match(h.es.listMessage.textContent,/保存できません/)});
test('reset requires second action and disarms after another edit or timeout',async()=>{const h=px();await h.es.resetSizesBtn.click();assert.equal(h.es.resetSizesBtn.dataset.armed,'1');h.es.pxInput.value='20';await h.es.pxInput.fire('input');assert.equal(h.es.resetSizesBtn.dataset.armed,'');await h.es.resetSizesBtn.click();for(const f of h.timers.values())f();assert.equal(h.es.resetSizesBtn.dataset.armed,'')});

test('tiny positive base cannot turn overflowing table conversions into zero code',async()=>{const h=px();h.es.rootBase.value='1e-308';await h.es.rootBase.fire('input');assert(Number.isNaN(h.api.getRoot()));assert(h.es.copyCssBtn.disabled);h.api.copyCodeFormat();await flush();assert.equal(h.context.copied,undefined);assert.equal(h.es.tableBody.children[0].children[1].textContent,'—');assert.equal(h.es.rootBase.value,'1e-308')});

const { buildClampExpression, buildCssScaleVariables } = require('../px-rem-converter/clamp-math.js');

const normal = { minPx: 16, maxPx: 28, minVw: 375, maxVw: 1280, root: 16 };

test('clamp refuses non-finite CSS from finite form values', () => {
  for (const input of [
    { maxPx: 8e307 },
    { root: 1e-308 },
    { root: 1e-308, maxPx: 16 },
    { minPx: 1, maxPx: 8e307, minVw: 1, maxVw: 2 },
    { minPx: 1, maxPx: 8e303, minVw: 1e100, maxVw: 2e100, root: 1e-6 },
  ]) assert.equal(buildClampExpression({ ...normal, ...input }), null);
});

test('clamp preserves ascending, descending, and constant results', () => {
  assert.equal(buildClampExpression(normal).css, 'clamp(1rem, 0.6892rem + 1.326vw, 1.75rem)');
  assert.equal(buildClampExpression({ ...normal, minPx: 28, maxPx: 16 }).css, 'clamp(1rem, 2.0608rem - 1.326vw, 1.75rem)');
  assert.equal(buildClampExpression({ ...normal, maxPx: 16 }).css, 'clamp(1rem, 1rem, 1rem)');
});

test('CSS scale refuses an overflowing ratio without altering ordinary output', () => {
  assert.equal(buildCssScaleVariables(1e-308), null);
  assert.match(buildCssScaleVariables(16), /--text-base: 1rem; \/\* 16px \*\//);
});


test('clamp copy status belongs only to the current expression and latest copy attempt', async () => {
  for (const lang of ['ja','en']) {
    const pending=[];
    const h=controller('px-rem-converter','getRoot',{lang,elements:{...opts.elements,clampMinPx:{value:'16'},clampMaxPx:{value:'28'},clampMinVw:{value:'375'},clampMaxVw:{value:'1280'}},extras:{window:{PxRemClampMath:{buildClampExpression,buildCssScaleVariables},addEventListener(){},scrollTo(){},requestAnimationFrame:f=>f()}}});
    h.context.navigator.clipboard.writeText=text=>new Promise((resolve,reject)=>pending.push({text,resolve,reject}));
    await h.es.copyClampBtn.click();
    assert.match(pending[0].text,/clamp\(/);
    h.es.clampMaxPx.value='32';await h.es.clampMaxPx.fire('input');
    pending[0].resolve();await flush();assert.equal(h.es.clampStatus.textContent,'');
    await h.es.copyClampBtn.click();assert.notEqual(pending[1].text,pending[0].text);
    pending[1].resolve();await flush();assert.notEqual(h.es.clampStatus.textContent,'');
    h.es.rootBase.value='20';await h.es.rootBase.fire('input');assert.equal(h.es.clampStatus.textContent,'');
    await h.es.copyClampBtn.click();await h.es.copyClampBtn.click();
    pending[3].resolve();await flush();const current=h.es.clampStatus.textContent;
    pending[2].reject(Error('late failure'));await flush();assert.equal(h.es.clampStatus.textContent,current);
    await h.es.copyClampBtn.click();h.es.clampMaxVw.value='1';await h.es.clampMaxVw.fire('input');
    assert.equal(h.es.copyClampBtn.disabled,true);pending[4].reject(Error('late failure'));await flush();assert.equal(h.es.clampStatus.textContent,'');
    h.es.clampMaxVw.value='1280';await h.es.clampMaxVw.fire('input');assert.equal(h.es.copyClampBtn.disabled,false);
    await h.es.copyClampBtn.click();pending[5].reject(Error('current failure'));await flush();assert.notEqual(h.es.clampStatus.textContent,'');
  }
});

test('typography scale only reports latest still-current copy operation',async()=>{
 for(const lang of ['ja','en']){
   const pending=[],h=controller('px-rem-converter','getRoot',{lang,elements:{...opts.elements,clampMinPx:{value:'16'},clampMaxPx:{value:'28'},clampMinVw:{value:'375'},clampMaxVw:{value:'1280'}},extras:{window:{PxRemClampMath:{buildClampExpression,buildCssScaleVariables},addEventListener(){},scrollTo(){},requestAnimationFrame:f=>f()}}});
   h.context.navigator.clipboard.writeText=text=>new Promise((resolve,reject)=>pending.push({text,resolve,reject}));
   await h.es.copyScaleBtn.click();h.es.rootBase.value='20';await h.es.rootBase.fire('input');pending[0].reject(Error('stale'));await flush();assert.equal(h.es.manualCopyCode.hidden,true);assert.equal(h.es.listMessage.textContent,'');
   await h.es.copyScaleBtn.click();await h.es.copyScaleBtn.click();pending[2].resolve();await flush();const newest=h.es.listMessage.textContent;
   pending[1].reject(Error('stale'));await flush();assert.equal(h.es.listMessage.textContent,newest);assert.equal(h.es.manualCopyCode.hidden,true);
   await h.es.copyScaleBtn.click();pending[3].reject(Error('current'));await flush();assert.equal(h.es.manualCopyCode.hidden,false);assert.equal(h.es.manualCopyCode.value,pending[3].text);
   await h.es.copyScaleBtn.click();assert.equal(h.es.manualCopyCode.hidden,true);pending[4].resolve();await flush();assert.equal(h.es.listMessage.textContent,newest);
 }
});

for (const lang of ['ja','en']) for (const operation of ['add','delete','reset']) {
 test('px/rem rejects stale size writes: '+lang+' '+operation,async()=>{
  const key='pxRemCustomSizes', h=px({lang,saved:{[key]:'[12,16,24]'}});
  h.storage.set(key,'[12,16,24,37]');
  if(operation==='add'){h.es.customPxInput.value='38';h.api.addCustomSize()}
  else if(operation==='delete')h.api.deleteSize(12);
  else{await h.es.resetSizesBtn.click();await h.es.resetSizesBtn.click()}
  assert.equal(h.storage.get(key),'[12,16,24,37]');assert.equal(h.writes.filter(([k])=>k===key).length,0);assert.equal(h.es.listMessage.hidden,false);
  const fresh=px({lang,saved:Object.fromEntries(h.storage)});fresh.es.customPxInput.value='39';fresh.api.addCustomSize();
  assert.deepEqual(JSON.parse(fresh.storage.get(key)),[12,16,24,37,39]);
  fresh.es.customPxInput.value='40';fresh.api.addCustomSize();assert.deepEqual(JSON.parse(fresh.storage.get(key)),[12,16,24,37,39,40]);
 });
}
