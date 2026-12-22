'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const script = fs.readFileSync(path.join(__dirname,'../script.js'),'utf8');
function harness() {
  const images=[];
  const state={logoLoadId:0,logoImage:null,logoDataUrl:'',currentPlan:'pro'};
  const scope={state,MAX_LOGO_FILE_BYTES:2*1024*1024,els:{logoFile:{value:''},logoPreview:{src:'',hidden:true},logoWarning:{style:{}}},
    t:key=>key, isProPlan:()=>state.currentPlan==='pro',setPlanStatus:()=>{},updateQR:()=>{},
    FileReader:class { readAsDataURL(file) {this.result='data:image/png;base64,'+file.name;queueMicrotask(()=>this.onload());}},
    Image:class {constructor(){this.complete=false;images.push(this);} set src(value){this.source=value;}}
  };
  const from=script.indexOf('  const clearLogoState =');
  const to=script.indexOf('  const getTemplateGroups =',from);
  vm.runInNewContext(script.slice(from,to)+'\nglobalThis.api={clearLogoState,loadLogoFromFile};',scope);
  return {state,scope,api:scope.api,images,complete(image){image.complete=true;image.naturalWidth=100;image.naturalHeight=100;image.onload();}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('先に選んだロゴの読み込みが遅れても、後から選んだロゴを上書きしない',async()=>{
  const h=harness();
  const first=h.api.loadLogoFromFile({name:'first',size:20});await tick();
  const second=h.api.loadLogoFromFile({name:'second',size:20});await tick();
  h.complete(h.images[1]);await second;
  h.complete(h.images[0]);await first;
  assert.equal(h.state.logoDataUrl,'data:image/png;base64,second');
  assert.equal(h.scope.els.logoPreview.src,h.state.logoDataUrl);
});

test('読み込み中に削除したロゴは、完了しても復活しない',async()=>{
  const h=harness();const pending=h.api.loadLogoFromFile({name:'first',size:20});await tick();
  h.api.clearLogoState();h.complete(h.images[0]);await pending;
  assert.equal(h.state.logoImage,null);assert.equal(h.scope.els.logoPreview.hidden,true);
});

test('読み込み中にProが無効になるとロゴを反映しない',async()=>{
  const h=harness();const pending=h.api.loadLogoFromFile({name:'first',size:20});await tick();
  h.state.currentPlan='free';h.complete(h.images[0]);await pending;
  assert.equal(h.state.logoImage,null);
});

test('容量超過の次ファイルを選んだ場合も、前の未完了ファイルを復活させない',async()=>{
  const h=harness();const pending=h.api.loadLogoFromFile({name:'first',size:20});await tick();
  await h.api.loadLogoFromFile({name:'oversize',size:3*1024*1024});h.complete(h.images[0]);await pending;
  assert.equal(h.state.logoImage,null);
});

function resetHarness() {
  const h=harness(), {state,scope}=h;
  const el=value=>({value,checked:false});
  for(const name of ['text','size','fgColor','bgColor','transparentBg','eccLevel','qrPadding','filePrefix','dataType','logoSizePercent','logoBackdrop','presetSelect'])scope.els[name]=el('');
  state.presets={alpha:{size:300,logoDataUrl:'data:image/png;base64,alpha'},plain:{size:250}};
  const statuses=[];
  Object.assign(scope,{DEFAULT_FOREGROUND_COLOR:'#000000',clamp:(n,a,b)=>Math.max(a,Math.min(n,b)),updateCharCount(){},updateSizeDisplay(){},updateBackgroundMode(){},checkContrast(){},updatePaddingDisplay(){},updateFileNamePreview(){},applyDataType(){},updateLogoSizeDisplay(){},sanitizeTemplateValue:x=>x,setPresetStatus:s=>statuses.push(s),document:{getElementById:()=>null}});
  const extract=(begin,end)=>{const a=script.indexOf(begin),b=script.indexOf(end,a+begin.length);assert.ok(a>=0&&b>a,begin);return script.slice(a,b);};
  vm.runInNewContext(extract('  const applyPresetData =','  const savePreset =')+extract('  const loadSelectedPreset =','  const deleteSelectedPreset =')+extract('  const resetAllSettings =','  const bindEvents =')+'\nglobalThis.resetApi={resetAllSettings,loadSelectedPreset};',scope);
  return {...h,reset:scope.resetApi.resetAllSettings,preset:scope.resetApi.loadSelectedPreset,statuses};
}
test('reset invalidates a logo before FileReader completion and during image decode',async()=>{
  for(const stage of ['read','decode']){
    const h=resetHarness(),pending=h.api.loadLogoFromFile({name:'pending',size:20});
    if(stage==='decode')await tick();
    h.reset();
    if(stage==='decode')h.complete(h.images[0]);
    await pending;
    assert.equal(h.state.logoImage,null);assert.equal(h.scope.els.logoPreview.hidden,true);assert.equal(h.state.logoDataUrl,'');
    const fresh=h.api.loadLogoFromFile({name:'fresh',size:20});await tick();h.complete(h.images.at(-1));await fresh;
    assert.equal(h.state.logoDataUrl,'data:image/png;base64,fresh');
  }
});
test('reset cancels pending preset and does not announce a stale success; fresh preset still loads',async()=>{
  const h=resetHarness();h.scope.els.presetSelect.value='alpha';const pending=h.preset();await tick();h.reset();h.complete(h.images[0]);await pending;
  assert.equal(h.state.logoImage,null);assert.equal(h.scope.els.logoPreview.hidden,true);assert.deepEqual(h.statuses,[]);
  const next=h.preset();await tick();h.complete(h.images.at(-1));await next;
  assert.equal(h.state.logoDataUrl,'data:image/png;base64,alpha');assert.deepEqual(h.statuses,['pro.presetLoaded']);
});
test('new preset without logo and Pro downgrade invalidate stale preset completion',async()=>{
  for(const mode of ['new','downgrade']){
    const h=resetHarness();h.scope.els.presetSelect.value='alpha';const pending=h.preset();await tick();
    if(mode==='new'){h.scope.els.presetSelect.value='plain';await h.preset();}else h.state.currentPlan='free';
    h.complete(h.images[0]);await pending;assert.equal(h.state.logoImage,null);
    assert.deepEqual(h.statuses,mode==='new'?['pro.presetLoaded']:[]);
  }
});
