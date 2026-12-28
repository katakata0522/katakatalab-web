'use strict';
const assert=require('node:assert/strict');
const key='color_lab_progress_v1',palette=JSON.stringify([{r:255,g:0,b:0,name:'R'},{r:0,g:0,b:255,name:'B'},null,null]);
const cases=['save-three','blend-two','normal-best','challenge-best','timeattack-and-stamps','read-change','write-denied-stamp'];
const countSave='color_lab_save_count',countBlend='color_lab_blend_count',stamp='color_lab_daily_stamps',ta='color_lab_best_timeattack';
async function verifyColorProgress(browser,base,views=[[390,850],[667,375]]){
 const url=base+'/pikalab/color_lab/';let pass=0,fail=0;
for(const [width,height] of views)for(const scenario of cases){const c=await browser.newContext({viewport:{width,height},timezoneId:'Asia/Tokyo',reducedMotion:'reduce',serviceWorkers:'block'});try{
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await c.addInitScript(()=>{Math.random=()=>0.1;const get=Storage.prototype.getItem,set=Storage.prototype.setItem;window.qa={swap:null,denyKey:null,writes:[]};Storage.prototype.getItem=function(k){const v=get.call(this,k);if(qa.swap?.key===k){const next=qa.swap.value;qa.swap=null;set.call(this,k,next);}return v};Storage.prototype.setItem=function(k,v){if(qa.denyKey===k)throw Error('synthetic write refusal');if(k.startsWith('color_lab_'))qa.writes.push({k,v});return set.call(this,k,v)}});
 const [h,a,b,d]=await Promise.all(Array.from({length:4},()=>c.newPage())),errors=[];[h,a,b,d].forEach(p=>p.on('pageerror',e=>errors.push(e.message)));
 const dateA='2026-12-26T12:00:00+09:00',dateB='2026-12-27T12:00:00+09:00';
 if(['timeattack-and-stamps','write-denied-stamp'].includes(scenario)){
  await a.clock.install({time:new Date(dateB)});
 }
 await h.goto(url);await h.evaluate(({palette,countSave,countBlend,stamp,ta})=>{localStorage.setItem('color_lab_saved_colors',palette);localStorage.setItem(countSave,'9');localStorage.setItem(countBlend,'9');localStorage.setItem(stamp,JSON.stringify(['2026-12-25']));localStorage.setItem(ta,'0');localStorage.setItem('color_lab_best_normal','0');localStorage.setItem('color_lab_best_challenge','0')},{palette,countSave,countBlend,stamp,ta});
 for(const p of [a,b,d]){await p.goto(url);await p.locator('.palette-use-btn').first().waitFor({state:'visible'});}
 if(scenario==='timeattack-and-stamps' || scenario==='write-denied-stamp')await a.evaluate(()=>{const Base=window.Date,offset=86400000;window.Date=class extends Base{constructor(...args){super(...(args.length?args:[Base.now()-offset]));}static now(){return Base.now()-offset;}};});
 const hold=async()=>{await h.evaluate(key=>{navigator.locks.request(key,()=>new Promise(r=>window.qaRelease=r))},key);await h.waitForFunction(()=>typeof qaRelease==='function')};
 const release=()=>h.evaluate(()=>qaRelease()),pending=n=>h.waitForFunction(({key,n})=>navigator.locks.query().then(q=>q.pending.filter(l=>l.name===key).length===n),{key,n},{timeout:5000});
 const read=k=>h.evaluate(k=>localStorage.getItem(k),k),awaitValue=(k,v)=>h.waitForFunction(({k,v})=>localStorage.getItem(k)===v,{k,v});
 const answer=async(p,exact,finish=true)=>{const rgb=(await p.locator('#game-target-rgb').textContent()).match(/\d+/g).map(Number);for(const [i,ch] of ['r','g','b'].entries())await p.locator('#game-'+ch).evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},exact?rgb[i]:(rgb[i]+128)%256);await p.locator('#check-btn').click();if(finish)await p.locator('#next-level-btn').click();};
 const start=async(p,mode)=>{await p.locator('#tab-game').click();await p.locator('#start-'+mode+'-game').click();};
 if(scenario==='save-three'){
  await hold();try{for(const [n,p] of [a,b,d].entries()){await p.locator('.palette-use-btn').nth(2+n%2).click();await pending(n+1);}assert.equal(await read(countSave),'9');}finally{await release();}
  await awaitValue(countSave,'12');
 }else if(scenario==='blend-two'){
  await hold();try{for(const [n,p] of [a,b].entries()){await p.locator('.palette-use-btn').nth(0).click();await p.locator('.palette-use-btn').nth(1).click();await p.locator('#blend-colors-btn').click();await pending(n+1);}assert.equal(await read(countBlend),'9');}finally{await release();}
  await awaitValue(countBlend,'11');
 }else if(scenario==='normal-best'||scenario==='challenge-best'){
  const mode=scenario.split('-')[0],best='color_lab_best_'+mode;
  for(const [i,p] of [a,b].entries()){await start(p,mode);for(let n=0;n<9;n++)await answer(p,i===0||n!==0);await answer(p,true,false);}
  await hold();try{await a.locator('#next-level-btn').click();await pending(2);await b.locator('#next-level-btn').click();await pending(4);assert.equal(await read(best),'0');}finally{await release();}
  await awaitValue(best,'1000');const award=await a.evaluate(()=>window.ColorLabLogic.getAward(1000));await awaitValue('color_lab_award_medal_'+mode,award.medalEmoji);await awaitValue('color_lab_award_title_'+mode,award.title);
 }else if(scenario==='timeattack-and-stamps'||scenario==='write-denied-stamp'){
  await start(a,'timeattack');if(scenario==='timeattack-and-stamps'){await answer(a,true);await answer(a,true);await start(b,'timeattack');await answer(b,true);}
  const finish=async(p)=>{const left=Number((await p.locator('#game-timer-display').textContent()).match(/\d+/)[0]);await p.clock.runFor((left+1)*1000);await p.locator('#game-complete').waitFor({state:'visible'});};
  if(scenario==='write-denied-stamp'){await a.evaluate(stamp=>qa.denyKey=stamp,stamp);await finish(a);await h.waitForFunction(key=>navigator.locks.query().then(q=>!q.held.some(l=>l.name===key)&&!q.pending.some(l=>l.name===key)),key);assert.equal(await read(stamp),'["2026-12-25"]');assert.equal(await a.locator('#toast-container').getByText('きょうのスタンプを ゲットしたよ！',{exact:true}).count(),0);}
  else{await hold();try{await finish(a);await pending(2);await finish(b);await pending(4);assert.equal(await read(ta),'0');}finally{await release();}
   await awaitValue(ta,'2');await h.waitForFunction(k=>{const days=JSON.parse(localStorage.getItem(k));return days.length===3&&days[0]==='2026-12-25'&&days.includes('2026-12-26')&&days.includes('2026-12-27')},stamp);
  }
 }else if(scenario==='read-change'){
  await a.evaluate(key=>qa.swap={key,value:'11'},countSave);await a.locator('.palette-use-btn').nth(2).click();await awaitValue(countSave,'12');
 }
 assert.deepEqual(errors,[]);assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));pass++;
 console.log(JSON.stringify({width,height,scenario,ok:true}));
 }catch(e){console.log(JSON.stringify({width,height,scenario,error:e.message,ok:false}));fail++;}finally{await c.close()}}
 console.log(JSON.stringify({colorProgressLock:'summary',pass,fail,total:views.length*cases.length}));assert.equal(fail,0);assert.equal(pass,views.length*cases.length);
}
module.exports={verifyColorProgress};
