const {test}=require('node:test'),assert=require('node:assert/strict');const {controller,element}=require('./helpers/maintenance-batch3/text-diff-harness.cjs');const Diff=require('./fixtures/jsdiff-5.1.0.min.js');const flush=async()=>{for(let n=0;n<12;n++)await Promise.resolve()};
function load(mode='lines'){const m=Object.assign(element(),{value:mode,checked:true});return controller('text-diff','runCompare,handleKeyInput,copyUnifiedDiff,readFileToTextarea',{lists:{'input[name="diffMode"]':[m]},extras:{Diff}})}
function compare(h,a,b){h.es.textOriginal.value=a;h.es.textNew.value=b;h.api.runCompare()}
test('Tab and ShiftTab never mutate selected input',()=>{for(const shiftKey of [false,true]){const h=load();h.es.textOriginal.value='あ😀b';h.es.textOriginal.selectionStart=0;h.es.textOriginal.selectionEnd=4;let prevented=false;h.api.handleKeyInput.call(h.es.textOriginal,{key:'Tab',shiftKey,preventDefault(){prevented=true}});assert.equal(h.es.textOriginal.value,'あ😀b');assert.equal(prevented,false)}});
test('replaced newline-terminated lines have exactly two unified rows',()=>{const h=load();compare(h,'a\n','b\n');const html=h.es.diffUnified.innerHTML;assert.equal((html.match(/class="diff-line /g)||[]).length,2);assert(!/<(?:ins|del)[^>]*>\s*<\/(?:ins|del)>/.test(html))});
test('astral codepoints are not separated by markup',()=>{const h=load('chars');compare(h,'😀','😃');for(const id of ['diffOriginal','diffNew','diffUnified']){const html=h.es[id].innerHTML;assert(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(html),id)}});
test('new-text copy preserves exact raw Unicode and whitespace',async()=>{const h=load();const raw='\t追加 <x>& 😀e\u0301\r\n\r\n';compare(h,'old',raw);h.context.document.getElementById('copyFormat').value='new';h.api.copyUnifiedDiff();await flush();assert.equal(h.context.copied,raw)});
test('old rejection after edit cannot run clipboard fallback',async()=>{const h=load();compare(h,'old','new');let reject,calls=0;h.context.navigator.clipboard.writeText=()=>new Promise((_,r)=>reject=r);h.context.document.execCommand=()=>{calls++;return true};h.api.copyUnifiedDiff();await flush();h.es.textNew.value='newer';await h.es.textNew.fire('input');reject(Error('denied'));await flush();assert.equal(calls,0)});
test('sync clipboard throw exposes exact manual text not uncaught exception',async()=>{const h=load();compare(h,'old','new');h.context.navigator.clipboard.writeText=()=>{throw Error('denied')};assert.doesNotThrow(()=>h.api.copyUnifiedDiff());await flush();assert.equal(h.es.manualCopyDiff.hidden,false);assert.match(h.es.manualCopyDiff.value,/new/)});
test('copy-format change invalidates prior fallback and manual content',async()=>{const h=load();compare(h,'old','new');let reject,calls=0;h.context.navigator.clipboard.writeText=()=>new Promise((_,r)=>reject=r);h.context.document.execCommand=()=>{calls++;return true};h.api.copyUnifiedDiff();await flush();h.context.document.getElementById('copyFormat').value='new';await h.context.document.getElementById('copyFormat').fire('change');reject(Error('denied'));await flush();assert.equal(calls,0);assert.equal(h.es.manualCopyDiff.hidden,true)});
test('unified rows retain genuine empty lines without phantom terminal row',()=>{for(const [a,b,count] of [['a\n\n','a\n\n',2],['','\n',1],['\n','',1],['a','b',2],['same\n','same\n',1]]){const h=load();compare(h,a,b);assert.equal((h.es.diffUnified.innerHTML.match(/class="diff-line /g)||[]).length,count,JSON.stringify([a,b]))}});
test('rejected fallback removes temporary textarea',async()=>{const h=load();compare(h,'a','b');h.context.navigator.clipboard=undefined;h.context.document.execCommand=()=>{throw Error('denied')};h.api.copyUnifiedDiff();await flush();assert(h.context.document.body.children.every(e=>e.removed));assert.equal(h.es.manualCopyDiff.hidden,false)});

test('English page does not load body-wide translation over user text',()=>{const fs=require('node:fs'),path=require('node:path');const root=process.env.SOURCE_ROOT||path.resolve(__dirname,'..');const html=fs.readFileSync(path.join(root,'text-diff/en/index.html'),'utf8');assert.doesNotMatch(html,/<script[^>]+english-runtime\.js/);});

function setupUndo(lang){let tick; const paste=element();paste.dataset.target='original';const mode=Object.assign(element(),{value:'lines',checked:true});const h=controller('text-diff','runCompare',{lang,lists:{'input[name="diffMode"]':[mode],'.btn-paste':[paste]},extras:{Diff,setInterval:fn=>{tick=fn;return 1},clearInterval:()=>{tick=null}}});return {...h,paste,expire(){for(let i=0;i<100&&tick;i++)tick()}}}
async function clearForUndo(h,a='old left',b='old right'){h.es.textOriginal.value=a;h.es.textNew.value=b;await h.es.clearBtn.fire('click');assert.deepEqual([h.es.textOriginal.value,h.es.textNew.value],['','']);}
for(const lang of ['ja','en']){
test(lang+' normal undo',async()=>{const h=setupUndo(lang);await clearForUndo(h);h.es.undoBtn.onclick();assert.deepEqual([h.es.textOriginal.value,h.es.textNew.value],['old left','old right']);});
test(lang+' stale undo after typing',async()=>{const h=setupUndo(lang);await clearForUndo(h);h.es.textOriginal.value='new';await h.es.textOriginal.fire('input');h.es.undoBtn.onclick();assert.deepEqual([h.es.textOriginal.value,h.es.textNew.value],['new','']);});
test(lang+' expired undo',async()=>{const h=setupUndo(lang);await clearForUndo(h);h.expire();h.es.undoBtn.onclick();assert.deepEqual([h.es.textOriginal.value,h.es.textNew.value],['','']);});
test(lang+' second clear undo',async()=>{const h=setupUndo(lang);await clearForUndo(h);await clearForUndo(h,'second','next');h.es.undoBtn.onclick();assert.deepEqual([h.es.textOriginal.value,h.es.textNew.value],['second','next']);});
}

function jumpHarness(lang='ja',kind='distinct') {
 let now=0,seq=0;const pending=new Map();
 function schedule(fn,delay=0){const id=++seq;pending.set(id,{at:now+Number(delay),fn,id});return id}
 function advance(ms){const end=now+ms;for(;;){const next=[...pending.values()].filter(x=>x.at<=end).sort((a,b)=>a.at-b.at||a.id-b.id)[0];if(!next)break;pending.delete(next.id);now=next.at;next.fn()}now=end}
 const mode=Object.assign(element(),{value:'lines',checked:true});
 const h=controller('text-diff','runCompare,scrollDiff',{lang,lists:{'input[name="diffMode"]':[mode]},extras:{Diff,setTimeout:schedule,clearTimeout:id=>pending.delete(id)}});
 const rowA=element(),rowB=kind==='shared'?rowA:element();
 for(const row of new Set([rowA,rowB])){row.restarts=0;Object.defineProperty(row,'offsetWidth',{get(){row.restarts++;return 100}})}
 const a=element(),b=element();a.closest=()=>rowA;b.closest=()=>rowB;
 a.scrollIntoView=()=>{a.jumps=(a.jumps||0)+1};b.scrollIntoView=()=>{b.jumps=(b.jumps||0)+1};
 h.es.diffOriginal.querySelectorAll=sel=>sel==='del'?[a]:[];
 h.es.diffNew.querySelectorAll=sel=>sel==='ins'&&kind!=='single'?[b]:[];
 compare(h,'old','new');
 return {...h,advance,a,b,rowA,rowB};
}
for(const lang of ['ja','en']){
 test(lang+' an earlier jump must not unlock a later smooth jump',async()=>{
  const h=jumpHarness(lang);const left=h.es.diffOriginal,right=h.es.diffNew;
  right.scrollTop=10;h.api.scrollDiff(1);h.advance(400);h.api.scrollDiff(1);
  assert.equal(h.a.jumps,1);assert.equal(h.b.jumps,1);
  h.advance(150);left.scrollTop=40;left.scrollLeft=9;await left.fire('scroll');
  assert.equal(right.scrollTop,10);assert.notEqual(right.scrollLeft,9);
  h.advance(400);left.scrollTop=60;await left.fire('scroll');
  assert.equal(right.scrollTop,60);assert.equal(right.scrollLeft,9);
 });
 test(lang+' repeated same target retains the latest outline and pulse duration',()=>{
  const h=jumpHarness(lang,'single');h.api.scrollDiff(1);h.advance(400);h.api.scrollDiff(-1);
  assert.equal(h.a.jumps,2);assert.equal(h.rowA.restarts,1);h.advance(150);assert.notEqual(h.a.style.outline,'none');
  h.advance(400);assert.equal(h.a.style.outline,'none');h.advance(50);
  assert.equal(h.rowA.classList.contains('pulse-highlight'),true);
  h.advance(400);assert.equal(h.rowA.classList.contains('pulse-highlight'),false);
 });
 test(lang+' newer target in the same row retains that row pulse',()=>{
  const h=jumpHarness(lang,'shared');h.api.scrollDiff(1);h.advance(400);h.api.scrollDiff(1);
  assert.equal(h.rowA.restarts,1);h.advance(600);assert.equal(h.a.style.outline,'none');assert.equal(h.b.style.outline,'none');
  assert.equal(h.rowA.classList.contains('pulse-highlight'),true);h.advance(400);
  assert.equal(h.rowA.classList.contains('pulse-highlight'),false);
 });
 test(lang+' distinct targets still clean up their own highlights',()=>{
  const h=jumpHarness(lang);h.api.scrollDiff(1);h.advance(400);h.api.scrollDiff(1);
  assert.equal(h.rowA.restarts,0);assert.equal(h.rowB.restarts,0);h.advance(150);assert.equal(h.a.style.outline,'none');assert.notEqual(h.b.style.outline,'none');
  h.advance(450);assert.equal(h.rowA.classList.contains('pulse-highlight'),false);
  assert.equal(h.rowB.classList.contains('pulse-highlight'),true);h.advance(400);
  assert.equal(h.rowB.classList.contains('pulse-highlight'),false);
 });
 test(lang+' ordinary scroll synchronization and single jump unlock are unchanged',async()=>{
  const h=jumpHarness(lang);const left=h.es.diffOriginal,right=h.es.diffNew;
  left.scrollTop=15;left.scrollLeft=4;await left.fire('scroll');assert.equal(right.scrollTop,15);
  h.advance(50);right.scrollTop=31;await right.fire('scroll');assert.equal(left.scrollTop,31);
  h.api.scrollDiff(1);h.advance(549);left.scrollTop=77;await left.fire('scroll');assert.equal(right.scrollTop,31);
  h.advance(1);left.scrollTop=89;await left.fire('scroll');assert.equal(right.scrollTop,89);
 });
}

function fileFeedbackHarness(lang) {
 let now=0, seq=0;const tasks=new Map(),readers=[];
 const schedule=(fn,delay=0)=>{const id=++seq;tasks.set(id,{fn,id,at:now+Number(delay)});return id};
 function advance(ms){const end=now+ms;for(;;){const task=[...tasks.values()].filter(x=>x.at<=end).sort((a,b)=>a.at-b.at||a.id-b.id)[0];if(!task)break;tasks.delete(task.id);now=task.at;task.fn()}now=end}
 class Reader {
  readAsText(file,encoding){this.file=file;this.encoding=encoding;readers.push(this)}
  abort(){this.aborted=true}
  finish(text){this.onload({target:{result:text}})}
  fail(){this.onerror()}
 }
 const mode=Object.assign(element(),{value:'lines',checked:true});
 const h=controller('text-diff','readFileToTextarea',{lang,lists:{'input[name="diffMode"]':[mode]},extras:{Diff,FileReader:Reader,setTimeout:schedule,clearTimeout:id=>tasks.delete(id)}});
 for(const area of [h.es.textOriginal,h.es.textNew]){area.restarts=0;Object.defineProperty(area,'offsetWidth',{get(){area.restarts++;return 100}})}
 const start=(area,name)=>{h.api.readFileToTextarea({name},area);return readers.at(-1)};
 const load=(area,name,text)=>{const r=start(area,name);r.finish(text);return r};
 return {...h,advance,start,load,readers};
}
for(const lang of ['ja','en']){
 test(lang+' successive file loads restart the flash and preserve the later duration',()=>{
  const h=fileFeedbackHarness(lang),area=h.es.textOriginal;
  h.load(area,'first.txt','first');h.advance(800);h.load(area,'second.txt','second');
  assert.equal(area.value,'second');assert.equal(area.restarts,1);
  h.advance(400);assert.equal(area.classList.contains('flash-success'),true);
  h.advance(799);assert.equal(area.classList.contains('flash-success'),true);
  h.advance(1);assert.equal(area.classList.contains('flash-success'),false);
 });
 test(lang+' a new file loaded during an old badge fade survives its old hide callback',()=>{
  const h=fileFeedbackHarness(lang),area=h.es.textNew,badge=h.es.fileInfoNew;
  h.load(area,'first.txt','first');h.advance(3100);assert.equal(badge.style.opacity,'0');
  h.load(area,'second.txt','second');assert.match(badge.textContent,/second\.txt/);
  h.advance(200);assert.equal(badge.style.display,'inline-flex');assert.equal(badge.style.opacity,'1');assert.equal(badge.style.transition,'');
  h.advance(2799);assert.equal(badge.style.opacity,'1');
  h.advance(1);assert.equal(badge.style.opacity,'0');h.advance(300);assert.equal(badge.style.display,'none');
 });
 test(lang+' feedback remains isolated between original and new file inputs',()=>{
  const h=fileFeedbackHarness(lang);h.load(h.es.textOriginal,'left.txt','left');h.advance(800);h.load(h.es.textNew,'right.txt','right');
  h.advance(400);assert.equal(h.es.textOriginal.classList.contains('flash-success'),false);assert.equal(h.es.textNew.classList.contains('flash-success'),true);
  h.advance(800);assert.equal(h.es.textNew.classList.contains('flash-success'),false);
  h.advance(1300);assert.equal(h.es.fileInfoOriginal.style.display,'none');assert.equal(h.es.fileInfoNew.style.display,'inline-flex');
  h.advance(800);assert.equal(h.es.fileInfoNew.style.display,'none');
 });
 test(lang+' a superseded reader never reopens feedback or replaces newer content',()=>{
  const h=fileFeedbackHarness(lang),area=h.es.textOriginal,badge=h.es.fileInfoOriginal;
  const old=h.start(area,'old.txt'),latest=h.start(area,'latest.txt');
  assert.equal(old.aborted,true);latest.finish('latest');h.advance(500);old.finish('stale');old.fail();
  assert.equal(area.value,'latest');assert.match(badge.textContent,/latest\.txt/);assert.notEqual(h.es.alertBox.style.display,'block');
  h.advance(700);assert.equal(area.classList.contains('flash-success'),false);
  h.advance(2100);assert.equal(badge.style.display,'none');
 });
 test(lang+' a single successful load retains raw text and all existing timing',()=>{
  const h=fileFeedbackHarness(lang),area=h.es.textNew,badge=h.es.fileInfoNew;
  const raw='\t改行\r\n😀\n';const r=h.load(area,'single.txt',raw);
  assert.equal(r.encoding,'UTF-8');assert.equal(area.value,raw);assert.equal(area.focused,true);assert.equal(area.restarts,0);assert.equal(badge.style.display,'inline-flex');
  h.advance(1199);assert.equal(area.classList.contains('flash-success'),true);h.advance(1);assert.equal(area.classList.contains('flash-success'),false);
  h.advance(1800);assert.equal(badge.style.opacity,'0');h.advance(299);assert.equal(badge.style.display,'inline-flex');h.advance(1);assert.equal(badge.style.display,'none');
 });
 test(lang+' a current read failure preserves the prior input and uses the existing warning',()=>{
  const h=fileFeedbackHarness(lang),area=h.es.textOriginal,badge=h.es.fileInfoOriginal;
  h.load(area,'saved.txt','keep');h.advance(300);h.start(area,'broken.txt').fail();
  assert.equal(area.value,'keep');assert.match(badge.textContent,/saved\.txt/);
  assert.equal(h.es.alertBox.style.display,'block');assert.equal(h.es.alertBox.textContent,lang==='en'?'Could not read the file.':'ファイルの読み込み中にエラーが発生しました。');
  h.advance(900);assert.equal(area.classList.contains('flash-success'),false);
  h.advance(2100);assert.equal(badge.style.display,'none');
 });
}
