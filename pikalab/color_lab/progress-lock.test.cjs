const test=require('node:test'),assert=require('node:assert/strict');
const {createRuntime}=require('./runtime-fixture.cjs');
const lockName='color_lab_progress_v1',palette=JSON.stringify([{r:255,g:0,b:0,name:'R'},{r:0,g:0,b:255,name:'B'},null,null]);
function queued(){
 let release,chain=new Promise(r=>release=r);const names=[];
 return {names,locks:{request(name,operation){names.push(name);const result=chain.then(operation);chain=result.then(()=>{});return result;}},release,settle:()=>chain};
}
function answer(h,exact=true){
 const rgb=h.byId('game-target-rgb').textContent.match(/\d+/g).map(Number);
 ['r','g','b'].forEach((ch,i)=>h.input('game-'+ch,exact?rgb[i]:(rgb[i]+128)%256));h.click('check-btn');h.click('next-level-btn');
}
function course(h,mode,low=false){
 h.click('tab-game');h.click('start-'+mode+'-game');for(let i=0;i<10;i++)answer(h,!low||i!==0);assert.equal(h.state.game.state,'complete');
}
test('queued save counts read the latest value and increment exactly once per explicit save',async()=>{
 const q=queued(),h=createRuntime({navigator:{locks:q.locks},storage:{color_lab_saved_colors:palette,color_lab_save_count:'9'}});
 h.click(h.paletteButton(2));h.click(h.paletteButton(3));assert.equal(h.storage.get('color_lab_save_count'),'9');
 h.storage.set('color_lab_save_count','12');q.release();await q.settle();
 assert.equal(h.storage.get('color_lab_save_count'),'14');assert.deepEqual(q.names.filter(name=>name===lockName),[lockName,lockName]);assert.equal(q.names.filter(name=>name==='color_lab_saved_colors').length,2);
});
test('queued lower score cannot overwrite a newer maximum or its award',async()=>{
 const q=queued(),h=createRuntime({navigator:{locks:q.locks},storage:{color_lab_best_normal:'100'}});
 course(h,'normal',true);h.storage.set('color_lab_best_normal','1000');h.storage.set('color_lab_award_medal_normal','prior medal');h.storage.set('color_lab_award_title_normal','prior title');
 q.release();await q.settle();assert.equal(h.storage.get('color_lab_best_normal'),'1000');assert.equal(h.storage.get('color_lab_award_medal_normal'),'prior medal');assert.equal(h.storage.get('color_lab_award_title_normal'),'prior title');
 assert.equal(q.names.filter(x=>x===lockName).length,2);
});
test('daily stamp merges the latest dates and avoids duplicating the same day',async()=>{
 const q=queued(),h=createRuntime({navigator:{locks:q.locks},storage:{color_lab_daily_stamps:'["2026-09-30"]'}});
 course(h,'normal');h.click('exit-game-from-complete');course(h,'normal');
 h.storage.set('color_lab_daily_stamps','["2026-09-30","2026-10-01"]');q.release();await q.settle();
 assert.deepEqual(JSON.parse(h.storage.get('color_lab_daily_stamps')),['2026-09-30','2026-10-01','2026-10-03']);
});
test('storage write refusal never announces an unsaved stamp',()=>{
 const options={storage:{color_lab_daily_stamps:'["2026-09-30"]'}},h=createRuntime(options);options.storageWriteBlocked=true;
 course(h,'normal');assert.equal(h.storage.get('color_lab_daily_stamps'),'["2026-09-30"]');
 const toasts=h.byId('toast-container').querySelectorAll('.toast-success');assert.equal([...toasts].some(x=>x.textContent.includes('きょうのスタンプ')),false);
});
