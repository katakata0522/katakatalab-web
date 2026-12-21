const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{controller,element}=require('./helpers/tool-controller.cjs');
const Diff=require('./fixtures/jsdiff-5.1.0.min.js');
function load(options={}){return controller('text-diff','runCompare,alignedRows,rawDiffLines,copyUnifiedDiff,readFileToTextarea,getSnapshot:()=>lastComparison,isDirty:()=>comparisonDirty',{extras:{Diff,...options.extras},...options});}
const flush=()=>new Promise(setImmediate);
function timers(h){const pending=[...h.timers];h.timers.clear();for(const [,fn]of pending)fn()}
async function input(h,old,newText){h.es.textOriginal.value=old;await h.es.textOriginal.fire('input');h.es.textNew.value=newText;await h.es.textNew.fire('input')}
test('real jsdiff line pairing keeps insertions and deletions aligned without modifying text',()=>{const h=load();for(const [a,b]of [['a\nb\n','a\nx\nb\n'],['a\nx\nb','a\nb'],['','一\n二'],['一\n二',''],['  const x = 1;\n','    const x = 2;\n']]){const rows=h.api.alignedRows(Diff.diffLines(a,b));const left=rows.filter(r=>r.left!==null).map(r=>r.left).join('\n');const right=rows.filter(r=>r.right!==null).map(r=>r.right).join('\n');assert.equal(left,a.replace(/\n$/,''));assert.equal(right,b.replace(/\n$/,''));}const r=h.api.alignedRows(Diff.diffLines('a\nb\n','a\nx\nb\n'));assert.equal(r[1].left,null);assert.equal(r[1].right,'x');assert.equal(r[2].left,'b');assert.equal(r[2].right,'b')});
test('comparison requires button; edits and method changes invalidate copy without recomparing',async()=>{const mode=Object.assign(element(),{value:'lines',checked:true});const h=load({lists:{'input[name="diffMode"]':[mode]}});await input(h,'old','new');assert.equal(h.api.getSnapshot(),null);await h.es.compareBtn.click();timers(h);assert.equal(h.api.getSnapshot().newText,'new');await input(h,'old','changed');assert(h.es.btnCopyDiff.disabled);assert.equal(h.api.getSnapshot().newText,'new');mode.value='chars';await mode.fire('change');timers(h);assert.equal(h.api.getSnapshot().newText,'new');await h.es.compareBtn.click();timers(h);assert.equal(h.api.getSnapshot().mode,'chars');assert.equal(h.api.getSnapshot().newText,'changed')});
test('compare-click then clear or edit cancels delayed result revival; repeated compare coalesces',async()=>{const h=load();await input(h,'a','b');await h.es.compareBtn.click();await h.es.clearBtn.click();timers(h);assert.equal(h.api.getSnapshot(),null);await input(h,'a','b');timers(h);assert.equal(h.api.getSnapshot(),null);assert.equal(h.timers.size,0);await h.es.compareBtn.click();await h.es.compareBtn.click();assert.equal(h.timers.size,1);timers(h);assert.equal(h.api.getSnapshot().newText,'b')});
test('copy +/- lines preserves literal markup/entities and separates deletions/additions',async()=>{const h=load();await input(h,'<p>&lt; old</p>\n','<p>&lt; 新😀</p>\n');h.api.runCompare();h.api.copyUnifiedDiff();await flush();assert.equal(h.context.copied,'- <p>&lt; old</p>\n+ <p>&lt; 新😀</p>\n');assert(!h.context.copied.includes('≠'));h.context.document.getElementById('copyFormat').value='new';h.api.copyUnifiedDiff();await flush();assert.equal(h.context.copied,'<p>&lt; 新😀</p>\n')});
test('full changed copy keeps original CRLF; identical and one-sided empty results are supported',async()=>{const h=load();for(const [a,b]of [['','x\r\ny\r\n'],['same','same'],['x','']]){await input(h,a,b);h.api.runCompare();h.context.document.getElementById('copyFormat').value='new';h.api.copyUnifiedDiff();await flush();assert.equal(h.context.copied,b)}});
test('clipboard failure exposes exact readonly text; edit blocks stale asynchronous error',async()=>{const h=load();await input(h,'a','b');h.api.runCompare();h.context.navigator.clipboard.writeText=async()=>{throw Error('denied')};h.api.copyUnifiedDiff();await flush();assert.equal(h.es.manualCopyDiff.hidden,false);assert.equal(h.es.manualCopyDiff.value,'- a\n+ b\n');assert(h.es.manualCopyDiff.selected);let reject;h.context.navigator.clipboard.writeText=()=>new Promise((_,r)=>reject=r);h.api.copyUnifiedDiff();await input(h,'a','new edit');reject(Error('denied'));await flush();assert(h.es.manualCopyDiff.hidden);assert.equal(h.es.manualCopyDiff.value,'')});
test('newer paste wins, and clear cancels a pending paste',async()=>{const paste=element();paste.dataset.target='original';const pending=[];const h=load({lists:{'.btn-paste':[paste]},extras:{Diff,navigator:{userAgent:'Linux',clipboard:{readText:()=>new Promise(r=>pending.push(r))}}}});const old=paste.click(),latest=paste.click();pending[1]('latest');await latest;pending[0]('old');await old;assert.equal(h.es.textOriginal.value,'latest');const next=paste.click();await h.es.clearBtn.click();pending[2]('late');await next;assert.equal(h.es.textOriginal.value,'')});
test('static layout contract keeps two columns and local pane overflow on mobile',()=>{const css=fs.readFileSync(__dirname+'/../text-diff/style.css','utf8');assert.match(css,/@media\(max-width: 768px\) \{\s*\.two-pane, \.split-view \{ grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\)/);for(const page of ['index.html','en/index.html']){const html=fs.readFileSync(__dirname+'/../text-diff/'+page,'utf8');assert.match(html,/name="diffMode" value="lines" checked/);assert.match(html,/id="manualCopyDiff" readonly hidden/);assert.match(html,/id="copyFormat"/);}});

test('line comparison reuses the computed line diff while character mode preserves line-based copy',async()=>{
  for(const value of ['lines','chars']){
    let calls=0;
    const wrapped={...Diff,diffLines(...args){calls++;return Diff.diffLines(...args)}};
    const mode=Object.assign(element(),{value,checked:true});
    const h=load({lists:{'input[name="diffMode"]':[mode]},extras:{Diff:wrapped}});
    await input(h,'a\nb\n','a\nc\n');
    h.api.runCompare();
    assert.equal(calls,1);
    h.api.copyUnifiedDiff();await flush();
    assert.equal(h.context.copied,'  a\n- b\n+ c\n');
    assert.equal(calls,1);
    h.context.document.getElementById('copyFormat').value='new';
    h.api.copyUnifiedDiff();await flush();
    assert.equal(h.context.copied,'a\nc\n');
    assert.equal(calls,1);
  }
});