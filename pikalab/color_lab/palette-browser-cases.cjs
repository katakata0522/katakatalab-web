'use strict';
const assert=require('node:assert/strict');
const key='color_lab_saved_colors',old={r:250,g:5,b:5,name:'QA old',meta:7},seed=[old,null,null,null];
const cases=['queued-different','queued-same-conflict','same-tab-reversal','stale-delete','normal-delete','deny-read-delete','deny-write-delete','read-denied-recovery','write-denied-recovery','corrupt-latest','preserve-metadata'];
async function verifyColorPalette(browser,base,views=[[390,850],[667,375]]){
 const url=base+'/pikalab/color_lab/';let pass=0,fail=0;
for(const [width,height] of views)for(const scenario of cases){const c=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});try{
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 await c.addInitScript(key=>{const get=Storage.prototype.getItem,set=Storage.prototype.setItem;window.qa={denyRead:false,denyWrite:false,writes:[]};Storage.prototype.getItem=function(k){if(k===key&&qa.denyRead)throw Error('synthetic read failure');return get.call(this,k)};Storage.prototype.setItem=function(k,v){if(k===key){if(qa.denyWrite)throw Error('synthetic write failure');qa.writes.push(v)}return set.call(this,k,v)};window.qaRaw=k=>get.call(localStorage,k)},key);
 const [h,a,b,d]=await Promise.all(Array.from({length:4},()=>c.newPage())),errors=[];[h,a,b,d].forEach(p=>p.on('pageerror',e=>errors.push(e.message)));
 await h.goto(url);await h.evaluate(({key,seed})=>localStorage.setItem(key,JSON.stringify(seed)),{key,seed});
 for(const p of [a,b,d]){await p.goto(url);await p.locator('.palette-use-btn').first().waitFor({state:'visible'});}
 const save=(p,i)=>p.locator('.palette-use-btn').nth(i).click(),del=(p,i)=>p.locator('.palette-slot').nth(i).locator('.palette-delete-btn').click();
 const color=async(p,r,g,b)=>{for(const [id,v] of [['r',r],['g',g],['b',b]])await p.locator('#slider-'+id).evaluate((el,v)=>{el.value=String(v);el.dispatchEvent(new Event('input',{bubbles:true}));},v);};
 const warn=p=>p.locator('#toast-container').getByText('保存できなかったよ。このページでは いろをつかえるよ。',{exact:true}).first().waitFor({state:'visible'});
 const warning=p=>p.locator('.toast-warning').getByText('ほぞんは できなかったよ。ページを ひらきなおすと もとに もどることがあるよ。',{exact:true}).first().waitFor({state:'visible'});
 const held=async()=>{await h.evaluate(key=>{navigator.locks.request(key,()=>new Promise(r=>window.qaRelease=r))},key);await h.waitForFunction(()=>typeof qaRelease==='function')};
 const pending=n=>h.waitForFunction(({key,n})=>navigator.locks.query().then(q=>q.pending.filter(l=>l.name===key).length===n),{key,n},{timeout:5000});
 const release=()=>h.evaluate(()=>qaRelease()),raw=()=>h.evaluate(k=>qaRaw(k),key);
 const settled=()=>h.waitForFunction(key=>navigator.locks.query().then(q=>!q.held.some(l=>l.name===key)&&!q.pending.some(l=>l.name===key)),key,{timeout:5000});
 const rgb=(x,r,g,b)=>x?.r===r&&x?.g===g&&x?.b===b;const waitRows=async(pred)=>{let rows;for(let i=0;i<40;i++){rows=JSON.parse(await raw());if(pred(rows))return rows;await new Promise(r=>setTimeout(r,25));}throw Error('expected palette not observed: '+JSON.stringify(rows));};
 if(scenario==='queued-different'||scenario==='queued-same-conflict'||scenario==='same-tab-reversal'){
  await color(a,255,0,0);await color(b,0,0,255);await color(d,0,255,0);await held();try{
    await save(a,1);await pending(1);
    if(scenario==='same-tab-reversal'){await del(a,1);await pending(2);}
    else{await save(b,scenario==='queued-same-conflict'?1:2);await pending(2);if(scenario==='queued-different'){await save(d,3);await pending(3);}}
    assert.equal(await raw(),JSON.stringify(seed));
  }finally{await release();}
  await settled();const saved=await waitRows(rows=>scenario==='queued-different'?rgb(rows[1],255,0,0)&&rgb(rows[2],0,0,255)&&rgb(rows[3],0,255,0):scenario==='queued-same-conflict'?rgb(rows[1],255,0,0):rows[1]===null);assert.deepEqual(saved[0],old);
  if(scenario==='queued-different'){assert.ok(rgb(saved[1],255,0,0)&&rgb(saved[2],0,0,255)&&rgb(saved[3],0,255,0));}
  if(scenario==='same-tab-reversal'){assert.equal(saved[1],null);}
  if(scenario==='queued-same-conflict'){
   assert.ok(rgb(saved[1],255,0,0));await warn(b);assert.ok(await b.locator('.palette-slot').nth(1).locator('.palette-delete-btn').isVisible());
   await del(b,1);await settled();assert.ok(rgb(JSON.parse(await raw())[1],255,0,0));
   await save(b,2);await settled();const result=await waitRows(rows=>rgb(rows[1],255,0,0)&&rgb(rows[2],0,0,255));assert.ok(rgb(result[1],255,0,0)&&rgb(result[2],0,0,255));assert.deepEqual(result[0],old);
  }
 }else if(scenario==='stale-delete'){
  await del(a,0);await settled();await color(a,0,255,0);await save(a,0);await settled();
  await del(b,0);await settled();assert.ok(rgb(JSON.parse(await raw())[0],0,255,0));await warning(b);assert.equal(await b.locator('.toast-info').getByText('パレットから けしたよ！',{exact:true}).count(),0);
 }else if(['normal-delete','deny-read-delete','deny-write-delete'].includes(scenario)){
  if(scenario!=='normal-delete')await a.evaluate(s=>{qa.denyRead=s==='deny-read-delete';qa.denyWrite=s==='deny-write-delete'},scenario);
  await del(a,0);await settled();
  if(scenario==='normal-delete'){await a.locator('.toast-info').getByText('パレットから けしたよ！',{exact:true}).first().waitFor({state:'visible'});assert.equal(JSON.parse(await raw())[0],null);}
  else{assert.deepEqual(JSON.parse(await raw()),seed);await warning(a);assert.equal(await a.locator('.toast-info').getByText('パレットから けしたよ！',{exact:true}).count(),0);}
 }else if(scenario==='read-denied-recovery'||scenario==='write-denied-recovery'){
  await a.evaluate(s=>{if(s==='read-denied-recovery')qa.denyRead=true;else qa.denyWrite=true},scenario);
  await color(a,255,0,0);await save(a,1);await warn(a);assert.equal(await raw(),JSON.stringify(seed));
  await a.evaluate(()=>{qa.denyRead=false;qa.denyWrite=false});await color(a,0,0,255);const success=a.locator('.toast-success').getByText("おきにいりに 保存したよ！",{exact:true});assert.equal(await success.count(),0);await save(a,2);await success.first().waitFor({state:'visible'});await settled();
  const result=JSON.parse(await raw());assert.deepEqual(result[0],old);assert.ok(rgb(result[1],255,0,0)&&rgb(result[2],0,0,255));
 }else if(scenario==='corrupt-latest'){
  await h.evaluate(k=>localStorage.setItem(k,'{bad'),key);await save(a,1);await warn(a);assert.equal(await raw(),'{bad');
 }else if(scenario==='preserve-metadata'){
  await h.evaluate(({key,seed})=>{seed[0].future='external';seed[3]={r:0,g:255,b:0,name:'QA other',extra:9};localStorage.setItem(key,JSON.stringify(seed))},{key,seed});await color(a,0,0,255);const success=a.locator('.toast-success').getByText('おきにいりに 保存したよ！',{exact:true});assert.equal(await success.count(),0);await save(a,1);await success.first().waitFor({state:'visible'});await settled();
  const result=JSON.parse(await raw());assert.equal(result[0].future,'external');assert.equal(result[0].meta,7);assert.equal(result[3].extra,9);assert.ok(rgb(result[1],0,0,255));
 }
 assert.deepEqual(errors,[]);assert.ok(await a.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));pass++;
 console.log(JSON.stringify({width,height,scenario,ok:true}));
 }catch(e){console.log(JSON.stringify({width,height,scenario,error:e.message,ok:false}));fail++;}finally{await c.close()}}
 console.log(JSON.stringify({colorPaletteLock:'summary',pass,fail,total:views.length*cases.length}));assert.equal(fail,0);assert.equal(pass,views.length*cases.length);
}
module.exports={verifyColorPalette};
