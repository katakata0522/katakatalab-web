const test=require('node:test');
const assert=require('node:assert/strict');
const {setup,flush}=require('./helpers/maintenance-batch3/font-lab-harness.cjs');
const status=x=>x.ids['font-load-status'].querySelector('.status-text').textContent;
for(const mode of ['stylesheet','fontReject','emptyFace','noFonts'])test(`font failure is not reported as successful: ${mode}`,async()=>{
 const x=setup({[mode]:true});x.select("'Yomogi', cursive");x.links[0][mode==='stylesheet'?'onerror':'onload']();await flush();
 assert.notEqual(status(x),'適用完了！');assert.match(status(x),/確認できません/);assert.equal(x.ids['font-load-status'].classList.contains('success'),false);assert.equal(x.ids['preview-container'].classList.contains('loading'),false);
});
for(const weight of ['300','500'])test(`selected Kiwi weight ${weight} is actually requested`,async()=>{
 const x=setup();x.select("'Kiwi Maru', serif");x.ids['select-weight'].value=weight;x.ids['select-weight'].events.change();assert.equal(x.links.length,1);x.links[0].onload();await flush();assert.ok(x.loads.includes(`${weight} 1em "Kiwi Maru"`));assert.equal(status(x),'適用完了！');
});
test('HTML highlighting has intact span attributes and preserves raw copy',async()=>{
 const x=setup();x.tabs[1].events.click();x.click();await flush();const html=x.ids['output-html'].innerHTML;
 assert.doesNotMatch(html,/class=<span/);assert.doesNotMatch(html,/<link /);
 const unescape=s=>s.replace(/<[^>]+>/g,'').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#039;/g,"'").replace(/&amp;/g,'&');
 assert.equal(unescape(html),x.writes[0]);
});
test('CSS highlighting preserves literal CSS including fractional values',async()=>{
 const x=setup();x.click();await flush();assert.equal(x.ids['output-css'].innerHTML.replace(/<[^>]+>/g,'').replace(/&quot;/g,'"').replace(/&#039;/g,"'"),x.writes[0]);
});
test('synchronous clipboard failure falls back without escaping click',async()=>{
 const x=setup({copyThrow:true});assert.doesNotThrow(()=>x.click());await flush();assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'CSSコピー成功！');
});
test('copy fallback failure reports failure',async()=>{
 const x=setup({noClipboard:true,execOK:false});x.click();await flush();assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'コピーに失敗しました');
});
test('late rejected copy cannot fall back over newer copy',async()=>{
 let rejectOld;let calls=0;const x=setup({copyDeferred:()=>++calls===1?new Promise((_,r)=>rejectOld=r):Promise.resolve()});
 x.click();await flush();x.tabs[1].events.click();x.click();await flush();rejectOld(Error('old'));await flush();assert.equal(x.body.children.length,0);assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'インポートタグをコピーしました！');
});
test('failed stylesheet can be retried',async()=>{
 const x=setup();x.select("'Yomogi', cursive");x.links[0].onerror();await flush();x.select("'Yomogi', cursive");assert.equal(x.links.length,2);x.links[1].onload();await flush();assert.equal(status(x),'適用完了！');
});
test('theme and preview controls announce their new states', () => {
 const x=setup(), theme=x.ids['dark-mode-toggle'], mobile=x.ids['btn-mobile'], desktop=x.ids['btn-desktop'];
 theme.events.click(); assert.equal(theme.getAttribute('aria-label'),'ライトモードに切り替える');
 theme.events.click(); assert.equal(theme.getAttribute('aria-label'),'ダークモードに切り替える');
 mobile.events.click(); assert.equal(mobile.getAttribute('aria-pressed'),'true');
 desktop.events.click(); assert.equal(mobile.getAttribute('aria-pressed'),'false');
 assert.equal(desktop.getAttribute('aria-pressed'),'true');
});
test('blocked storage does not break generation',()=>{const x=setup({storageThrow:true});assert.match(x.ids['output-css'].innerHTML,/16px/)});
test('completed copy label resets when input changes',async()=>{
 const x=setup();x.click();await flush();x.ids['slider-size'].value='28';x.ids['slider-size'].events.input();assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'CSSコードをコピー');
});
test('HTML tab labels its actual copy operation',()=>{
 const x=setup();x.tabs[1].events.click();assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'インポートタグをコピー');
});
test('CSS entities are not split by decoration spans',()=>{
 const x=setup();const html=x.ids['output-css'].innerHTML;assert.doesNotMatch(html,/&(?:quot|#039)<\/span>;/);assert.match(html,/font-family<\/span>:\s*<span class="hl-value">&#039;Zen Maru Gothic&#039;, sans-serif<\/span>/);
});

for (const mode of ['stylesheet','empty','success']) test('paired heading must be verified despite ready body: '+mode,async()=>{
 const x=setup({fontLoad:s=>Promise.resolve(mode==='empty'&&s.includes('Kiwi Maru')?[]:[{}])});
 x.select("'Noto Sans JP', sans-serif");x.links[0].onload();await flush();
 assert.equal(x.ids['font-load-status'].classList.contains('success'),true);
 x.pair('portfolio');
 assert.equal(x.ids['preview-container'].classList.contains('loading'),true);
 const heading=x.links.find(e=>e.href.includes('Kiwi+Maru'));
 assert.ok(heading);
 heading[mode==='stylesheet'?'onerror':'onload']();await flush();
 assert.equal(x.ids['font-load-status'].classList.contains('success'),mode==='success');
 assert.equal(x.ids['preview-container'].classList.contains('loading'),false);
 if(mode!=='stylesheet')assert.ok(x.loads.some(s=>s.includes('Kiwi Maru')));
});
test('late heading load failure cannot override a subsequent single font',async()=>{
 let finish;const x=setup({fontLoad:s=>s.includes('Kiwi Maru')?new Promise((_,r)=>finish=r):Promise.resolve([{}])});
 x.select("'Noto Sans JP', sans-serif");x.links[0].onload();await flush();
 x.pair('portfolio');x.links.find(e=>e.href.includes('Kiwi+Maru')).onload();await flush();assert.equal(typeof finish,'function');
 x.pair('single');await flush();
 const before={text:status(x),success:x.ids['font-load-status'].classList.contains('success'),active:x.ids['font-load-status'].classList.contains('active')};
 finish(Error('late'));await flush();
 assert.equal(x.ids['preview-container'].classList.contains('loading'),false);
 assert.deepEqual({text:status(x),success:x.ids['font-load-status'].classList.contains('success'),active:x.ids['font-load-status'].classList.contains('active')},before);
});

test('same-family docs pairing exports an independent bold heading while single has only body CSS',async()=>{const x=setup();x.pair('docs');x.click();await flush();assert.match(x.writes[0],/\.font-lab-heading\s*\{[^}]*font-weight: 700;/s);assert.match(x.writes[0],/\.font-lab-custom\s*\{[^}]*font-weight: 400;/s);x.pair('single');x.click();await flush();assert.doesNotMatch(x.writes[1],/\.font-lab-heading/);});


for(const preset of ['blog','portfolio','event','docs'])test('paired export heading line height matches visible preview: '+preset,async()=>{
 const x=setup();x.pair(preset);x.click();await flush();
 const exported=x.writes[0].match(/\.font-lab-heading\s*\{[^}]*line-height:\s*([^;]+);/s);
 assert.ok(exported);assert.equal(exported[1],x.ids['preview-title'].style.lineHeight);
});


test('single selected 400 verifies actual body, title and button weights',async()=>{
 const x=setup();x.select("'Noto Sans JP', sans-serif");x.ids['select-weight'].value='400';x.ids['select-weight'].events.change();x.links[0].onload();await flush();
 assert.ok(x.faceRequests.some(r=>r.spec==='400 1em "Noto Sans JP"'&&r.sample==='本文'));
 assert.ok(x.faceRequests.some(r=>r.spec==='500 1em "Noto Sans JP"'&&r.sample==='見出し'));
 assert.ok(x.faceRequests.some(r=>r.spec==='700 1em "Noto Sans JP"'&&r.sample==='操作'));
 assert.equal(status(x),'適用完了！');
});
test('same-family docs verifies body and bold heading/button',async()=>{
 const x=setup();x.pair('docs');x.links[0].onload();await flush();
 assert.ok(x.faceRequests.some(r=>r.spec==='400 1em "Noto Sans JP"'&&r.sample==='本文'));
 assert.ok(x.faceRequests.some(r=>r.spec==='700 1em "Noto Sans JP"'&&r.sample==='見出し 操作'));
 assert.equal(status(x),'適用完了！');
});
test('an empty matching face for a displayed heading warns rather than reporting success',async()=>{
 const x=setup({fontLoad:s=>Promise.resolve(s==='500 1em "Noto Sans JP"'?[]:[{}])});
 x.select("'Noto Sans JP', sans-serif");x.ids['select-weight'].value='400';x.ids['select-weight'].events.change();x.links[0].onload();await flush();
 assert.match(status(x),/確認できません/);assert.equal(x.ids['font-load-status'].classList.contains('success'),false);
 assert.equal(x.ids['preview-container'].classList.contains('loading'),false);
});
test('editing the local preview rechecks new sample without resetting CSS copy',async()=>{
 const x=setup();await flush();x.click();await flush();const before=x.writes[0];
 x.ids['preview-paragraph'].textContent='新しい漢字';x.ids['preview-paragraph'].events.input({isTrusted:true});
 assert.equal(x.ids['font-load-status'].classList.contains('success'),false);
 x.runTimers(120);await flush();
 assert.ok(x.faceRequests.some(r=>r.sample.includes('新しい漢字')));
 assert.equal(status(x),'適用完了！');assert.equal(x.ids['copy-css-btn'].querySelector('.btn-text').textContent,'CSSコピー成功！');
 x.click();await flush();assert.equal(x.writes[1],before);
});
test('late old sample success cannot override failure of newer edited text',async()=>{
 let resolveOld;const x=setup({fontLoad:(s,sample)=>sample.includes('旧サンプル')?new Promise(r=>resolveOld=r):Promise.resolve(sample.includes('新サンプル')?[]:[{}])});await flush();
 x.ids['preview-paragraph'].textContent='旧サンプル';x.ids['preview-paragraph'].events.input({isTrusted:true});x.runTimers(120);await flush();
 assert.equal(typeof resolveOld,'function');
 x.ids['preview-paragraph'].textContent='新サンプル';x.ids['preview-paragraph'].events.input({isTrusted:true});x.runTimers(120);await flush();
 assert.match(status(x),/確認できません/);
 resolveOld([{}]);await flush();assert.match(status(x),/確認できません/);
 assert.equal(x.ids['font-load-status'].classList.contains('success'),false);
});
