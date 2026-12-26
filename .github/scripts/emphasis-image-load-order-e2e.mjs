import assert from 'node:assert/strict';
const VIEWS=[[390,844],[1440,900]];
const CASES=['late-A-success','A-success-while-B-pending','B-error-then-A-success','A-error-then-B-success','A-error-while-B-pending','sequential-history','single-error'];
function installGate(){
 const nativeRead=FileReader.prototype.readAsDataURL, desc=Object.getOwnPropertyDescriptor(HTMLImageElement.prototype,'src');
 const pending=new Map(), dataNames=new Map(), status={}, readerNames=new WeakMap();
 const resultDesc=Object.getOwnPropertyDescriptor(FileReader.prototype,'result');
 Object.defineProperty(FileReader.prototype,'result',{...resultDesc,get:function(){const val=resultDesc.get.call(this);const name=readerNames.get(this);if(name&&typeof val==='string')dataNames.set(val,name);return val;}});
 const isFixture=f=>/^dot-fixture-[ABCX]\.(?:png|jpg)$/.test(f.name);
 FileReader.prototype.readAsDataURL=function(file){
   if(!isFixture(file))return nativeRead.call(this,file);
   const reader=this,name=file.name;readerNames.set(reader,name);
   if(pending.has(name)||status[name])throw Error('duplicate fixture '+name);
   status[name]='queued';
   reader.addEventListener('load',()=>{dataNames.set(reader.result,name);status[name]='read';},{once:true,capture:true});
   reader.addEventListener('error',()=>{status[name]='read-error';},{once:true});
   pending.set(name,()=>nativeRead.call(reader,file));
 };
 Object.defineProperty(HTMLImageElement.prototype,'src',{...desc,set:function(value){
   const name=dataNames.get(value);
   if(name){
     this.addEventListener('load',()=>{status[name]='decoded';},{once:true});
     this.addEventListener('error',()=>{status[name]='decode-error';},{once:true});
   }
   return desc.set.call(this,value);
 }});
 window.__dotImageGate={status,release(name){const run=pending.get(name);if(!run)throw Error('not queued '+name);pending.delete(name);status[name]='released';run();}};
}
async function makeFixtures(p){
 const raw=await p.evaluate(()=>{
   function fixture(name,w,h,color,mime){
     const c=document.createElement('canvas');c.width=w;c.height=h;
     const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,h);
     return {name,w,h,mime,base64:c.toDataURL(mime,0.98).split(',')[1]};
   }
   return [fixture('dot-fixture-C.png',73,57,'rgb(30,200,70)','image/png'),
    fixture('dot-fixture-A.png',83,61,'rgb(230,30,40)','image/png'),
    fixture('dot-fixture-B.jpg',97,67,'rgb(30,40,220)','image/jpeg')];
 });
 const by=Object.fromEntries(raw.map(f=>[f.name[12],{name:f.name,mimeType:f.mime,buffer:Buffer.from(f.base64,'base64'),w:f.w,h:f.h}]));
 by.X={name:'dot-fixture-X.jpg',mimeType:'image/jpeg',buffer:Buffer.from('not-a-jpeg')};
 return by;
}
async function choose(p,f,route){
 if(route==='input')await p.locator('#fileInput').setInputFiles({name:f.name,mimeType:f.mimeType,buffer:f.buffer});
 else await p.locator('#imageUploadLabel').evaluate((el,{name,mime,bytes})=>{
   const dt=new DataTransfer();dt.items.add(new File([new Uint8Array(bytes)],name,{type:mime}));
   el.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
 },{name:f.name,mime:f.mimeType,bytes:[...f.buffer]});
 await p.waitForFunction(name=>window.__dotImageGate.status[name]==='queued',f.name);
}
async function release(p,f,bad=false){
 await p.evaluate(name=>window.__dotImageGate.release(name),f.name);
 try{await p.waitForFunction(({name,bad})=>window.__dotImageGate.status[name]===(bad?'decode-error':'decoded'),{name:f.name,bad},{timeout:5000});}catch(e){throw Error('fixture decode status '+JSON.stringify(await p.evaluate(()=>window.__dotImageGate.status))+' '+e.message);}
 await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function snapshot(p){
 return await p.evaluate(()=>{
   const bg=document.getElementById('bgCanvas'),line=document.getElementById('lineCanvas'),label=document.getElementById('imageUploadLabel');
   const pix=[...bg.getContext('2d').getImageData(Math.floor(bg.width/2),Math.floor(bg.height/2),1,1).data];
   return {w:bg.width,h:bg.height,lw:line.width,lh:line.height,pix,
     loading:!document.getElementById('loadingOverlay').classList.contains('hidden'),
     success:label.classList.contains('border-green-500'),error:label.classList.contains('border-red-500'),
     undo:!document.getElementById('btnUndo').disabled,redo:!document.getElementById('btnRedo').disabled,
     viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth};
 });
}
const colors={C:[30,200,70],A:[230,30,40],B:[30,40,220]};
function isImage(s,f,k){return s.w===f.w&&s.h===f.h&&s.lw===f.w&&s.lh===f.h&&s.pix[3]===255&&colors[k].every((n,i)=>Math.abs(s.pix[i]-n)<=8);}
async function run(browser,origin,v,lang,scenario,isNew){
 const ctx=await browser.newContext({viewport:{width:v[0],height:v[1]},hasTouch:true,locale:lang==='en'?'en-US':'ja-JP',serviceWorkers:'block'});
 const pageErrors=[],localFailures=[],consoleErrors=[];
 try{
  await ctx.route('**/*',r=>(new URL(r.request().url()).origin===origin||r.request().url().startsWith('data:')||r.request().url().startsWith('blob:'))&&r.request().resourceType()!=='media'?r.continue():r.abort());
  await ctx.addInitScript(installGate);
  const p=await ctx.newPage();p.on('pageerror',e=>pageErrors.push(String(e)));p.on('console',m=>{if(m.type()==='error')consoleErrors.push(m.text())});
  p.on('response',r=>{if(r.url().startsWith(origin+'/')&&/\.(?:m?js|css)(?:\?|$)/.test(r.url())&&r.status()>=400)localFailures.push(r.status()+' '+r.url())});
  p.on('requestfailed',r=>{if(r.url().startsWith(origin+'/')&&/\.(?:m?js|css)(?:\?|$)/.test(r.url()))localFailures.push(String(r.failure()?.errorText)+' '+r.url())});
  const response=await p.goto(origin+'/emphasis-lines/'+(lang==='en'?'en/':''),{waitUntil:'domcontentloaded'});assert(response?.ok());
  await p.waitForFunction(()=>document.getElementById('btnUndo')?.disabled===true&&document.getElementById('bgCanvas')?.width>0);
  const f=await makeFixtures(p),states={},checks=[];
  const expect=(name,ok)=>checks.push({name,ok:!!ok});
  async function snap(name,k,opts={}){const s=states[name]=await snapshot(p);expect(name+' image',isImage(s,f[k],k));for(const [key,val] of Object.entries(opts))expect(name+' '+key,s[key]===val);expect(name+' no root horizontal clipping',s.scroll<=s.viewport+1);return s;}
  const chooseK=(k,route)=>choose(p,f[k],route);
  const releaseK=(k)=>release(p,f[k],k==='X');
  await chooseK('C','input');await releaseK('C');await snap('initial','C',{loading:false,success:true});
  if(scenario==='late-A-success'){
    await chooseK('A','input');await chooseK('B','drop');await releaseK('B');await snap('B first','B',{loading:false,success:true});await releaseK('A');await snap('A late','B',{loading:false,success:true});
    await p.locator('#btnUndo').click();await snap('undo','C');await p.locator('#btnRedo').click();await snap('redo','B');
  }else if(scenario==='A-success-while-B-pending'){
    await chooseK('A','drop');await chooseK('B','input');await releaseK('A');await snap('B pending','C',{loading:true,success:true});await releaseK('B');await snap('B final','B',{loading:false,success:true});
    await p.locator('#btnUndo').click();await snap('undo','C');
  }else if(scenario==='B-error-then-A-success'){
    await chooseK('A','input');await chooseK('X','drop');await releaseK('X');await snap('latest error','C',{loading:false,error:true});await releaseK('A');await snap('A late','C',{loading:false,error:true});
  }else if(scenario==='A-error-then-B-success'){
    await chooseK('X','drop');await chooseK('B','input');await releaseK('B');await snap('B first','B',{loading:false,success:true});await releaseK('X');await snap('old error late','B',{loading:false,success:true,error:false});
  }else if(scenario==='A-error-while-B-pending'){
    await chooseK('X','input');await chooseK('B','drop');await releaseK('X');await snap('B pending','C',{loading:true,success:true,error:false});await releaseK('B');await snap('B final','B',{loading:false,success:true});
  }else if(scenario==='sequential-history'){
    await chooseK('A','drop');await releaseK('A');await snap('A','A',{loading:false,success:true});await chooseK('B','input');await releaseK('B');await snap('B','B',{loading:false,success:true});
    await p.locator('#btnUndo').click();await snap('undo','A');await p.locator('#btnRedo').click();await snap('redo','B');
  }else{
    await chooseK('X','input');await releaseK('X');await snap('ordinary error','C',{loading:false,error:true});
  }
  assert.deepEqual(pageErrors,[]);assert.deepEqual(localFailures,[]);
  const failed=checks.filter(c=>!c.ok);const bugCase=!['sequential-history','single-error'].includes(scenario);
  const racePrefix={'late-A-success':'A late image','A-success-while-B-pending':'B pending loading','B-error-then-A-success':'A late image','A-error-then-B-success':'old error late error','A-error-while-B-pending':'B pending loading'}[scenario];
  const independentFailure=failed.some(c=>c.name.startsWith('initial ')||c.name.endsWith('no root horizontal clipping'));
  return {version:isNew?'candidate':'old',v,lang,scenario,expected:(!isNew&&bugCase)?!independentFailure&&failed.some(c=>c.name===racePrefix):failed.length===0,failed,states,pageErrors,localFailures,consoleErrors};
 }finally{await ctx.close();}
}
export async function verifyEmphasisImageLoadOrder(browser, base) {
    const origin = new URL(base).origin;
    for (const viewport of VIEWS) for (const lang of ['ja', 'en']) for (const scenario of CASES) {
        const result = await run(browser, origin, viewport, lang, scenario, true);
        assert.equal(result.expected, true, JSON.stringify(result));
        console.log(JSON.stringify({emphasisImageLoadOrder: 'PASS', viewport, lang, scenario}));
    }
}