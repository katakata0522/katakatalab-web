const test=require('node:test'),assert=require('node:assert/strict');const {env}=require('./helpers/maintenance-ogp-harness.cjs');
const src=e=>e.lists['.preview-img'][0].src;
test('normal accepted image and ratio warning',()=>{const e=env();e.select();e.read(0,'GOOD');e.decode(0);assert.equal(src(e),'GOOD');assert.equal(e.el('ratioWarning').style.display,'none')});
test('no adoption before decoding success',()=>{const e=env(),old=src(e);e.select();e.read(0,'NEW');assert.equal(src(e),old);e.decode(0);assert.equal(src(e),'NEW')});
test('newer file read supersedes old read',()=>{const e=env();e.select();e.select();e.read(1,'B');e.decode(0);e.read(0,'A');assert.equal(src(e),'B')});
test('newer image decode supersedes old decode',()=>{const e=env();e.select();e.read(0,'A');e.select();e.read(1,'B');e.decode(1);e.decode(0,100,100);assert.equal(src(e),'B');assert.equal(e.el('ratioWarning').style.display,'none')});
test('remove invalidates pending file read',()=>{const e=env();e.select();e.el('removeImageBtn').listeners.click(e.evt());const old=src(e);e.read(0,'LATE');assert.equal(src(e),old);assert.equal(e.el('imagePreviewContainer').style.display,'none')});
test('reset invalidates pending image decode',()=>{const e=env();e.select();e.read(0,'LATE');e.el('resetBtn').listeners.click();const old=src(e);e.decode(0);assert.equal(src(e),old)});
test('invalid new selection invalidates pending valid request',()=>{const e=env();e.select();e.select({type:'text/plain',size:10});const old=src(e);e.read(0,'OLD');assert.equal(src(e),old);assert.equal(e.alerts.length,1)});
test('decode error preserves prior accepted image and warns',()=>{const e=env();e.select();e.read(0,'GOOD');e.decode(0);e.select();e.read(1,'BROKEN');e.images[1].onerror();assert.equal(src(e),'GOOD');assert.equal(e.alerts.length,1)});
test('invalid decoded dimensions are rejected',()=>{const e=env();const old=src(e);e.select();e.read(0,'BAD');e.decode(0,0,0);assert.equal(src(e),old);assert.equal(e.alerts.length,1)});
test('stale reader error does not interrupt new image',()=>{const e=env();e.select();e.select();e.read(1,'B');e.decode(0);e.readers[0].onerror();assert.equal(e.alerts.length,0);assert.equal(src(e),'B')});
test('stale decode error does not interrupt new image',()=>{const e=env();e.select();e.read(0,'A');e.select();e.read(1,'B');e.decode(1);e.images[0].onerror();assert.equal(e.alerts.length,0);assert.equal(src(e),'B')});
test('current read failure warns and preserves accepted image',()=>{const e=env(),old=src(e);e.select();e.readers[0].onerror();assert.equal(src(e),old);assert.equal(e.alerts.length,1)});
test('delete Enter Space does not trigger uploader',()=>{for(const key of ['Enter',' ']){const e=env();const ev=e.evt(e.el('removeImageBtn'),key);e.el('dropZone').listeners.keydown(ev);assert.equal(e.el('imageInput').clicks,undefined);assert.equal(ev.prevented,undefined)}});
test('drop zone Enter Space still triggers uploader',()=>{for(const key of ['Enter',' ']){const e=env();const ev=e.evt(e.el('dropZone'),key);e.el('dropZone').listeners.keydown(ev);assert.equal(e.el('imageInput').clicks,1);assert.equal(ev.prevented,true)}});
test('domain-only edit protected on unload',()=>{const e=env();e.el('siteName').value='example.org';const ev=e.evt();e.win.beforeunload(ev);assert.equal(ev.prevented,true)});
test('pending file protected on unload',()=>{const e=env();e.select();const ev=e.evt();e.win.beforeunload(ev);assert.equal(ev.prevented,true)});
test('reset clears unload protection',()=>{const e=env();e.el('siteName').value='example.org';e.select();e.el('resetBtn').listeners.click();const ev=e.evt();e.win.beforeunload(ev);assert.equal(ev.prevented,undefined)});
test('リセットをキャンセルすると入力と画像の読み込みを保つ',()=>{
  const e=env();
  e.win.confirm=()=>false;
  e.el('ogTitle').value='作品集';
  e.select();
  e.el('resetBtn').listeners.click();
  e.read(0,'IMAGE');e.decode(0);
  assert.equal(e.el('ogTitle').value,'作品集');
  assert.equal(src(e),'IMAGE');
});
test('UTF16 counters preserve documented existing contract',()=>{const e=env();for(const [s,n] of [['ASCII',5],['日本語',3],['😀',2],['e\u0301',2]]){e.el('ogTitle').value=s;e.el('ogTitle').listeners.input();assert.equal(e.el('countTitle').textContent,`${n} / 40`)}});
test('oversize and nonimage do not mutate preview',()=>{for(const f of [{type:'text/plain',size:2},{type:'image/png',size:10485761}]){const e=env(),old=src(e);e.select(f);assert.equal(e.readers.length,0);assert.equal(src(e),old);assert.equal(e.alerts.length,1)}});
test('HTML-looking title stays textContent',()=>{const e=env();e.el('ogTitle').value='<img src=x onerror=alert(1)>';e.el('ogTitle').listeners.input();assert.equal(e.lists['.meta-title'][0].textContent,e.el('ogTitle').value)});
test('selected card button exposes aria state',()=>{const e=env();const button=e.lists['.tab-btn'][2];button.listeners.click();assert.equal(button.attrs['aria-pressed'],'true');assert.equal(e.lists['.tab-btn'][0].attrs['aria-pressed'],'false')});

test('OGP sample shows original dimensions and centered crops and clears on removal', () => {
  const e = env();
  e.el('sampleImageBtn').listeners.click();
  e.decode(0, 1200, 630);
  assert.equal(e.el('cropReport').hidden, false);
  assert.match(e.el('imageDimensions').textContent, /1200 × 630 px/);
  assert.match(e.el('squareLoss').textContent, /左右.*285px/);
  assert.match(e.el('wideLoss').textContent, /上下.*1px未満/);
  e.el('removeImageBtn').listeners.click({stopPropagation() {}});
  assert.equal(e.el('cropReport').hidden, true);
  assert.equal(e.el('imageDimensions').textContent, '');
  assert.equal(e.el('sampleImageBtn').hidden, false);
});

test('late sample cannot replace a user image or its measurements', () => {
  const e = env();
  e.el('sampleImageBtn').listeners.click();
  e.select();
  e.read(0, 'PORTRAIT');
  e.decode(1, 600, 800);
  e.decode(0);
  assert.equal(src(e), 'PORTRAIT');
  assert.match(e.el('squareLoss').textContent, /上下.*100px/);
  assert.match(e.el('wideLoss').textContent, /上下.*243px/);
  e.el('resetBtn').listeners.click();
  assert.equal(e.el('cropReport').hidden, true);
});


const flush=()=>new Promise(setImmediate);
function copyEnv(lang='ja',sync=false){
  const pending=[];
  const e=env({lang,clipboard:{writeText(value){if(sync)throw Error('synthetic');return new Promise((resolve,reject)=>pending.push({value,resolve,reject}))}}});
  const copy=()=>e.el('copyOgpMetaBtn').listeners.click();
  const update=value=>{e.el('ogTitle').value=value;e.el('ogTitle').listeners.input()};
  const state=()=>({message:e.el('ogpCopyStatus').textContent,hidden:e.el('manualOgpMetaCopy').hidden,value:e.el('manualOgpMetaCopy').value});
  return {e,pending,copy,update,state};
}
for(const lang of ['ja','en']){
 test('OGP copy synchronous error uses existing manual fallback: '+lang,()=>{
  const c=copyEnv(lang,true);c.update('A');assert.doesNotThrow(c.copy);assert.equal(c.state().hidden,false);assert.match(c.state().value,/A/);assert.ok(c.state().message);
 });
 test('OGP ignores stale failed copy after input change and new copy: '+lang,async()=>{
  const c=copyEnv(lang);c.update('A');c.copy();c.update('B');const expected=c.state();
  c.pending[0].reject(Error('old'));await flush();assert.deepEqual(c.state(),expected);
  c.copy();c.update('C');c.copy();c.pending[2].resolve();await flush();const latest=c.state();
  c.pending[1].reject(Error('old'));await flush();assert.deepEqual(c.state(),latest);assert.equal(latest.hidden,true);
 });
 test('OGP current rejection remains available; equal input preserves current copy: '+lang,async()=>{
  const c=copyEnv(lang);c.update('A');c.copy();c.update('A');c.pending[0].reject(Error('current'));await flush();assert.equal(c.state().hidden,false);assert.equal(c.state().value,c.pending[0].value);
  c.update('B');assert.equal(c.state().hidden,true);assert.equal(c.state().message,'');
 });
}