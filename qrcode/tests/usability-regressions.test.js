'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'); const vm=require('node:vm'); const path=require('node:path');
const script=fs.readFileSync(process.env.QR_TEST_SCRIPT || path.join(__dirname,'../script.js'),'utf8');
function bulk(){
 const state={bulkRows:[{value:'previous'}],bulkLoadId:0};
 const els={bulkCsvText:{value:'previous'},bulkSummary:{textContent:'previous'},bulkStatus:{textContent:'previous'}};
 const ctx={state,els,t:x=>x,console:{error(){}},disabled:false,clears:0};
 ctx.clearBulkPreview=()=>ctx.clears++;ctx.setBulkDownloadButtonsDisabled=x=>ctx.disabled=x;
 ctx.parseBulkCsv=()=>{ if(els.bulkCsvText.value==='INVALID'){state.bulkRows=[];ctx.disabled=true;els.bulkSummary.textContent='invalid';}else{state.bulkRows=[{value:els.bulkCsvText.value}];ctx.disabled=false;els.bulkSummary.textContent='loaded';}};
 const start=script.indexOf('  const invalidateBulkRead =')>=0?script.indexOf('  const invalidateBulkRead ='):script.indexOf('  const readBulkCsvFile =');
 const limits=script.match(/^  const BULK_CSV_LIMITS = .*;$/m)?.[0] || '';
 vm.runInNewContext(limits+'\n'+script.slice(start,script.indexOf('  const updateQR =',start))+';this.read=readBulkCsvFile;this.invalidate=typeof invalidateBulkRead === "function" ? invalidateBulkRead : ()=>{};',ctx);
 return ctx;
}
function deferred(){let resolve,reject; const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {file:{text:()=>promise},resolve,reject};}
test('latest CSV selection wins when earlier read completes last',async()=>{const h=bulk(),a=deferred(),b=deferred();const x=h.read(a.file),y=h.read(b.file);b.resolve('new');await y;a.resolve('old');await x;assert.equal(h.els.bulkCsvText.value,'new');});
test('later invalid CSV remains invalid despite older success',async()=>{const h=bulk(),a=deferred(),b=deferred();const x=h.read(a.file),y=h.read(b.file);b.resolve('INVALID');await y;a.resolve('old');await x;assert.equal(h.els.bulkCsvText.value,'INVALID');assert.equal(h.disabled,true);assert.equal(h.state.bulkRows.length,0);});
test('late old read failure does not overwrite newer success',async()=>{const h=bulk(),a=deferred(),b=deferred();const x=h.read(a.file),y=h.read(b.file);b.resolve('new');await y;a.reject(Error('old'));await x;assert.equal(h.disabled,false);assert.equal(h.els.bulkSummary.textContent,'loaded');});
test('later read failure does not resurrect older rows',async()=>{const h=bulk(),a=deferred(),b=deferred();const x=h.read(a.file),y=h.read(b.file);b.reject(Error('new'));await y;a.resolve('old');await x;assert.equal(h.state.bulkRows.length,0);assert.equal(h.disabled,true);assert.equal(h.els.bulkSummary.textContent,'bulk.fileReadFailed');});
test('new pending read disables previous download and clears parsed rows',async()=>{const h=bulk(),a=deferred();const x=h.read(a.file);assert.equal(h.disabled,true);assert.equal(h.state.bulkRows.length,0);a.resolve('new');await x;});
test('manual edit invalidates pending read',async()=>{const h=bulk(),a=deferred();const x=h.read(a.file);h.invalidate();h.els.bulkCsvText.value='manual';a.resolve('old');await x;assert.equal(h.els.bulkCsvText.value,'manual');});
test('empty file selection invalidates pending read',async()=>{const h=bulk(),a=deferred();const x=h.read(a.file);await h.read(null);a.resolve('old');await x;assert.equal(h.state.bulkRows.length,0);assert.equal(h.disabled,true);});
for(const [w,h] of [[400,100],[100,400],[100,100]]) for(const backdrop of [true,false]) test(`logo ${w}x${h} keeps aspect ratio and box, backdrop=${backdrop}`,()=>{
 const calls=[],rects=[];const context={save(){},restore(){},fill(){},drawImage(...a){calls.push(a);}};
 const canvas={width:250,height:250,getContext:()=>context};
 const ctx={state:{logoImage:{naturalWidth:w,naturalHeight:h},qr:{canvas}},els:{logoWarning:{style:{}},logoBackdrop:{checked:backdrop}},hasLogo:()=>true,getLogoPercent:()=>14,drawRoundedRect:(...a)=>rects.push(a)};
 const start=script.indexOf('  const applyLogoOverlay ='); vm.runInNewContext(script.slice(start,script.indexOf('  const updateLogoSizeDisplay =',start))+';applyLogoOverlay();',ctx);
 const [,x,y,dw,dh]=calls[0];assert.equal(dw/dh,w/h);assert.equal(Math.max(dw,dh),35);assert.equal(x+dw/2,125);assert.equal(y+dh/2,125);assert.equal(rects.length,backdrop?1:0);if(backdrop){assert.equal(rects[0][3],44.8);assert.equal(rects[0][4],44.8);}
});
test('manual text edit and explicit parse are wired to invalidate reads',()=>{assert.match(script,/bulkCsvText\.addEventListener\('input', \(\) => \{\s+invalidateBulkRead\(\)/);assert.match(script,/bulkPreviewBtn\.addEventListener\('click', \(\) => \{\s+invalidateBulkRead\(\)/);});

function presetHarness(raw=null,initialReadFails=false){
 let saved=raw,readFails=initialReadFails,writeFails=false,success='',planStatus='',writes=0;
 const els={presetName:{value:'new'},presetSelect:{value:'alpha'}};
 const ctx={els,PRESET_STORAGE_KEY:'fixture',localStorage:{getItem(){if(readFails)throw Error('read');return saved},setItem(_,v){if(writeFails)throw Error('write');saved=v;writes++}},isProPlan:()=>true,t:x=>x,sanitizeTemplateValue:x=>x,collectCurrentPreset:()=>({size:42}),syncPresetSelect(){},setPresetStatus:x=>success=x,setPlanStatus:x=>planStatus=x};
 const i=script.indexOf('  let loadedPresetRaw;')>=0?script.indexOf('  let loadedPresetRaw;'):script.indexOf('  const loadStoredPresets =');
 const a=script.indexOf('  const savePresets ='),b=script.indexOf('  const savePreset ='),c=script.indexOf('  const deleteSelectedPreset =');
 vm.runInNewContext(script.slice(i,script.indexOf('  const runtimeConfig =',i))+'\nconst state={presets:loadStoredPresets()};\n'+script.slice(a,script.indexOf('  const applyI18nText =',a))+'\n'+script.slice(b,script.indexOf('  const loadSelectedPreset =',b))+'\n'+script.slice(c,script.indexOf('  const applySocialQuickPreset =',c))+'\nthis.save=savePreset;this.del=deleteSelectedPreset;this.state=state;',ctx);
 return {ctx,els,read:()=>saved,writes:()=>writes,status:()=>success,plan:()=>planStatus,replace:v=>saved=v,failRead:v=>readFails=v,failWrite:v=>writeFails=v};
}
test('preset write failure keeps picker state and permits explicit retry',()=>{const h=presetHarness('{"alpha":{"size":1}}');h.failWrite(true);h.ctx.save();assert.equal(h.status(),'pro.presetWriteFailed');assert.deepEqual(Object.keys(h.ctx.state.presets),['alpha']);assert.equal(h.read(),'{"alpha":{"size":1}}');h.failWrite(false);h.ctx.save();assert.equal(h.status(),'pro.presetSaved');assert.deepEqual(Object.keys(JSON.parse(h.read())),['alpha','new']);});
test('preset deletion failure leaves stored record and picker intact',()=>{const h=presetHarness('{"alpha":{"size":1}}');h.failWrite(true);h.ctx.del();assert.equal(h.status(),'pro.presetWriteFailed');assert.deepEqual(Object.keys(h.ctx.state.presets),['alpha']);h.failWrite(false);h.ctx.del();assert.equal(h.read(),'{}');assert.equal(h.status(),'pro.presetDeleted');});
test('stale tab never overwrites newer stored presets',()=>{const h=presetHarness('{"alpha":{"size":1}}');h.replace('{"alpha":{"size":3},"beta":{}}');h.ctx.save();h.ctx.del();assert.equal(h.writes(),0);assert.equal(h.read(),'{"alpha":{"size":3},"beta":{}}');assert.equal(h.status(),'pro.presetWriteFailed');});
test('initial unreadable or malformed data is not replaced with an empty list',()=>{for(const [raw,fail]of [['{broken',false],['[]',false],['{"alpha":{}}',true]]){const h=presetHarness(raw,fail);h.failRead(false);h.ctx.save();assert.equal(h.read(),raw);assert.equal(h.writes(),0);assert.equal(h.status(),'pro.presetWriteFailed');}});
test('a transient read failure after initial load permits retry',()=>{const h=presetHarness(null);h.failRead(true);h.ctx.save();assert.equal(h.writes(),0);assert.equal(h.status(),'pro.presetWriteFailed');h.failRead(false);h.ctx.save();assert.equal(h.status(),'pro.presetSaved');assert.equal(h.writes(),1);});
test('preset names matching object prototype are ordinary own keys',()=>{const h=presetHarness(null);h.els.presetName.value='__proto__';h.ctx.save();assert.equal(Object.hasOwn(JSON.parse(h.read()),'__proto__'),true);h.els.presetSelect.value='__proto__';h.ctx.del();assert.equal(h.read(),'{}');});
test('free plan still blocks preset actions',()=>{const h=presetHarness(null);h.ctx.isProPlan=()=>false;h.ctx.save();h.ctx.del();assert.equal(h.writes(),0);assert.equal(h.plan(),'pro.statusNeedPro');});


test('bulk ZIP single-flight cancels when rows or entitlement change, and can retry', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const source = fs.readFileSync(path.join(__dirname,'../script.js'),'utf8');
  const start=source.indexOf('  const downloadBulkZip ='), end=source.indexOf('  const collectCurrentPreset =',start);
  assert.ok(start>=0&&end>start);
  for(const mode of ['double','rows','plan','retry','zip-rows']){
    const state={bulkRows:[{id:1}],bulkZipBusy:false},els={bulkStatus:{},bulkZipBtn:{disabled:false}};
    let pro=true,release,loads=0,downloads=0,resolveZip,startedZip=false;
    class Zip {file(){} async generateAsync(){startedZip=true;if(mode==='zip-rows')await new Promise(r=>resolveZip=r);return {}}}
    const deps={state,els,isProPlan:()=>pro,setPlanStatus(){}, t:k=>k,buildBulkExportContext:()=>({format:'png',prefix:'test'}),isWhiteQrOnWhiteOutput:()=>false,
      ensureJsZipLoaded:()=>{loads++;return loads===1?new Promise(r=>release=r):Promise.resolve(true)},window:{JSZip:Zip},
      bulkWhiteOutputStatus:()=>'',allocateBulkZipFileNames:()=>['first.png'],createBulkQrEngine:()=>({}),processBulkRows:async({isCurrent})=>({successCount:isCurrent()?1:0,stoppedForInputChange:!isCurrent()}),downloadBlob(){downloads++}};
    const f=new Function(...Object.keys(deps),source.slice(start,end)+'\nreturn downloadBulkZip')(...Object.values(deps));
    const first=f();assert.equal(state.bulkZipBusy,true);assert.equal(els.bulkZipBtn.disabled,true);
    if(mode==='double')await f();if(mode==='rows')state.bulkRows=[{id:2}];if(mode==='plan')pro=false;
    release(mode!=='retry');
    if(mode==='zip-rows'){while(!startedZip)await new Promise(r=>setImmediate(r));state.bulkRows=[{id:3}];resolveZip();}
    await first;assert.equal(loads,1,mode);assert.equal(downloads,mode==='double'?1:0,mode);assert.equal(state.bulkZipBusy,false,mode);assert.equal(els.bulkZipBtn.disabled,mode==='plan',mode);
    if(mode==='retry'){await f();assert.equal(downloads,1);}
  }
});
