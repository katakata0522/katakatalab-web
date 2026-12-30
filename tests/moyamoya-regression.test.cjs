const test=require('node:test'),assert=require('node:assert/strict'),{harness}=require('./helpers/maintenance-batch2/moyamoya-controller.cjs');const tick=()=>new Promise(setImmediate);const arr=JSON.stringify([{id:1,text:'秘密',action:'a',date:'d'}]);
test('M1 clearing both key generations prevents resurrection; other keys remain',()=>{const l=harness().logic,h=harness({saved:{[l.STORAGE_KEY]:arr,[l.OLD_STORAGE_KEY]:arr,other:'keep'}});h.es.clearHistoryBtn.click();assert.equal(h.logic.getSafeHistory().length,0);assert.equal(h.storage.get('other'),'keep');assert(!h.storage.has(l.OLD_STORAGE_KEY))});
test('M2 deletion failure never claims success',()=>{const k=harness().logic.STORAGE_KEY,h=harness({saved:{[k]:arr},removeFail:true});h.es.clearHistoryBtn.click();h.flush(100);assert(!/すべて.*削除しました/.test(h.es.a11yAnnouncer.textContent));assert.equal(h.storage.get(k),arr);assert.match(h.es.historyStorageStatus.textContent,/できません/)});
test('M2 save refusal shows accurate banner and preserves old records',()=>{const k=harness().logic.STORAGE_KEY,h=harness({saved:{[k]:arr},writeFail:true});h.es.moyamoyaText.value='仕事';h.es.sortBtn.click();h.es.actNowBtn.click();assert.equal(h.storage.get(k),arr);assert.match(h.es.actNowSaveStatus?.textContent || "",/できません/)});
test('M3 fallback false offers manual selection not success',()=>{const h=harness();h.es.copyResultBtn.click();h.flush(100);assert(!h.es.copyResultBtn.innerHTML.includes('コピーしました'));assert(h.es.manualCopyResult.selected);assert.match(h.es.a11yAnnouncer.textContent,/できません/)});
test('M3 repeated successes restore original label',()=>{const h=harness({copyReturn:true}),orig=h.es.copyResultBtn.innerHTML;h.es.copyResultBtn.click();h.es.copyResultBtn.click();h.flush();assert.equal(h.es.copyResultBtn.innerHTML,orig)});
test('M4 retry stops timer; next session starts at120 and normal pause/resume works',()=>{const h=harness();h.es.startTimerBtn.click();h.es.retryBtn.click();assert.equal(h.logic.State.timer.isRunning,false);assert.equal(h.intervals.size,0);h.advance(200000);assert.equal(h.logic.State.timer.remainingSeconds,120);h.es.startTimerBtn.click();h.advance(30000);h.es.startTimerBtn.click();h.advance(5000);h.es.startTimerBtn.click();h.advance(10000);assert.equal(h.logic.State.timer.remainingSeconds,80)});
test('M5 oversized preset refuses entire append, retaining original input',()=>{const h=harness();for(const n of[999,1000]){h.es.moyamoyaText.value='あ'.repeat(n);const chip={dataset:{text:'仕事が多い'},classList:{add(){}},setAttribute(){},closest(){return this}};h.es.presetChips.fire('click',{target:chip});assert.equal(h.es.moyamoyaText.value.length,n)}});
test('M6 pending paint uses current action in copy',()=>{let copied;const h=harness({navigator:{clipboard:{writeText:t=>{copied=t;return Promise.resolve()}}}});h.es.actionText.textContent='old';h.es.sortBtn.click();h.es.copyResultBtn.click();assert(copied.includes(h.logic.ACTION_DATABASE[h.logic.State.currentActionIndex].action));assert(!copied.includes('\nold\n'))});
test('M7 same clock records have distinct ids and single deletion',()=>{const h=harness();h.es.moyamoyaText.value='A';h.es.sortBtn.click();h.es.moyamoyaText.value='B';h.es.sortBtn.click();const a=h.logic.getSafeHistory();assert.notEqual(a[0].id,a[1].id);const btn=h.es.historyList.children.at(-1).children[0].children.at(-1);h.es.historyList.fire('click',{target:btn});assert.equal(h.logic.getSafeHistory().length,1)});
test('M7 preexisting duplicate ids delete only selected index',()=>{const k=harness().logic.STORAGE_KEY,h=harness({saved:{[k]:JSON.stringify([{id:1,text:'A',action:'a',date:'d'},{id:1,text:'B',action:'a',date:'d'}])}});const btn=h.es.historyList.children.at(-1).children[1].children.at(-1);h.es.historyList.fire('click',{target:btn});const a=h.logic.getSafeHistory();assert.equal(a.length,1);assert.equal(a[0].text,'A')});
test('corrupted bytes survive load and later save attempts',()=>{const k=harness().logic.STORAGE_KEY,h=harness({saved:{[k]:'broken'}});h.es.sortBtn.click();assert.equal(h.storage.get(k),'broken')});
test('M3 rejection after retry cannot copy stale content',async()=>{let reject,calls=0;const h=harness({navigator:{clipboard:{writeText:()=>new Promise((_,r)=>reject=r)}}});h.c.document.execCommand=()=>{calls++;return true};h.es.copyResultBtn.click();h.es.retryBtn.click();reject(Error());await tick();assert.equal(calls,0)});

// Stale rendered-row identity regressions (synthetic records only).
const key = 'moyamoya_history_v2';
const row = (id,text,action='一歩テスト',date='12/26') => ({id,text,action,date});
function setRows(h,records){h.storage.set(key,JSON.stringify(records));}
function rows(h){return JSON.parse(h.storage.get(key));}
function displayedButton(h,index){return h.es.historyList.children.at(-1).children[index].children.at(-1);}
function click(h,button){h.es.historyList.fire('click',{target:button});}
function start(records){return harness({saved:{[key]:JSON.stringify(records),unrelated:'keep'}});}

test('a stale duplicate-ID delete cannot remove the other remaining record',()=>{
  const first=row(1,'TEST A'),second=row(1,'TEST B');
  const h=start([first,second]),selected=displayedButton(h,0);
  setRows(h,[second]); // A different tab removed A before this click.
  click(h,selected);
  assert.deepEqual(rows(h),[second]);
  assert.equal(h.storage.get('unrelated'),'keep');
  assert.doesNotMatch(h.es.a11yAnnouncer.textContent,/削除しました/);
});
test('a stale duplicate-ID delete finds the exact record after list order changes',()=>{
  const first=row(1,'TEST A'),second=row(1,'TEST B'),third=row(2,'TEST C');
  const h=start([first,second]),selected=displayedButton(h,1);
  setRows(h,[third,first,second]); // New entry moves each original record.
  click(h,selected);
  assert.deepEqual(rows(h),[third,first]);
  assert.equal(h.storage.get('unrelated'),'keep');
});
test('same ID and text but distinct action/date cannot select the wrong row',()=>{
  const first=row(1,'TEST A','action A','12/25'),second=row(1,'TEST A','action B','12/26');
  const h=start([first,second]),selected=displayedButton(h,0);
  setRows(h,[second,first]);
  click(h,selected);
  assert.deepEqual(rows(h),[second]);
});
test('unchanged rows and uniquely moved IDs retain normal one-row deletion',()=>{
  const a=row(1,'TEST A'),b=row(2,'TEST B'),c=row(3,'TEST C');
  const h=start([a,b]),selected=displayedButton(h,1);
  setRows(h,[c,a,b]); click(h,selected); assert.deepEqual(rows(h),[c,a]);
  click(h,displayedButton(h,0)); assert.deepEqual(rows(h),[a]);
});
test('a rejected write does not remove the displayed row or claim success',()=>{
  const a=row(1,'TEST A'),b=row(2,'TEST B'),h=start([a,b]);
  h.c.localStorage.setItem=()=>{throw Error('denied');};
  click(h,displayedButton(h,0)); assert.deepEqual(rows(h),[a,b]);
  assert.match(h.es.historyStorageStatus.textContent,/削除できません/);
  assert.doesNotMatch(h.es.a11yAnnouncer.textContent,/削除しました/);
});
test('a read failure does not remove an old record or write new storage',()=>{
  const a=row(1,'TEST A'),b=row(1,'TEST B'),h=start([a,b]);
  h.c.localStorage.getItem=()=>{throw Error('denied');};
  click(h,displayedButton(h,0)); assert.deepEqual(rows(h),[a,b]);
  assert.match(h.es.historyStorageStatus.textContent,/削除できません/);
  assert.doesNotMatch(h.es.a11yAnnouncer.textContent,/削除しました/);
});
