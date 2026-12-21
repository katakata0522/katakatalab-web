'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=process.env.SOURCE_ROOT||__dirname+'/..';
const qr=fs.readFileSync(root+'/qrcode/script.js','utf8');
const kids=fs.readFileSync(root+'/lab-tools/kids-smile-land/app.js','utf8');
function between(s,a,b){const i=s.indexOf(a),j=s.indexOf(b,i);assert(i>=0&&j>i);return s.slice(i,j);}
const safeSource=between(qr,'  const attachQrMetricsHook =','  const initQrEngine =');
function safeContext(extra={}){const c={state:{},updatePaddingDisplay(){},...extra};vm.runInNewContext(safeSource+'globalThis.api={attachQrMetricsHook,setQrWithSafePadding};',c);return c;}
class Canvas{constructor(){this.rects=[];}getContext(){const canvas=this;return{clearRect(){canvas.rects=[]},fillRect(x,y,w,h){canvas.rects.push({x,y,w,h,color:this.fillStyle})}};}toDataURL(){return 'data:image/png;base64,TEST';}}
class Image{}
const vendor={HTMLCanvasElement:Canvas,HTMLImageElement:Image,document:{createElement:t=>t==='canvas'?new Canvas():new Image()}};
vm.runInNewContext(fs.readFileSync(root+'/qrcode/vendor/qrious.min.js','utf8'),vendor);
function actualEngine(){const e=new vendor.QRious({element:new Canvas(),size:250,padding:4});const c=safeContext();c.state.qr=e;c.api.attachQrMetricsHook();return {e,c};}
function assertQuietZone(e){const m=e.safeMatrixWidth,k=Math.floor((e.size-2*e.padding)/m);assert(k>=1);for(const rect of e.canvas.rects.filter(r=>r.color==='#000000')){assert(rect.x>=4*k);assert(rect.y>=4*k);assert(e.size-rect.x-rect.w>=4*k);assert(e.size-rect.y-rect.h>=4*k);}assert(e.canvas.rects.length>1);}
test('QR real bundled encoder: short, URL, unicode, dense, sizes and requested margins',()=>{const {e,c}=actualEngine();for(const value of ['hello','https://example.com/a?b=123','日本語のサンプル','A'.repeat(600)])for(const size of [250,500,1000])for(const padding of [0,4,20]){c.api.setQrWithSafePadding(e,{value,size,padding,level:'H',foreground:'#000000'});assertQuietZone(e);assert.equal(c.state.lastQrPaddingPx,e.padding);}});
test('QR all 40 matrix widths, sizes, margins: four edges or explicit size failure',()=>{const c=safeContext();for(let width=21;width<=177;width+=4)for(const size of [21,28,29,30,100,250,500,1000])for(const padding of [0,4,20]){const e={safeMatrixWidth:width,set(o){Object.assign(this,o)}};const p=Math.max(padding,Math.ceil(4*size/(width+8)));if(Math.floor((size-2*p)/width)<1){assert.throws(()=>c.api.setQrWithSafePadding(e,{value:'matrix',level:'H',size,padding}),/too small/);continue;}c.api.setQrWithSafePadding(e,{value:'matrix',level:'H',size,padding});const k=Math.floor((size-2*e.padding)/width);assert(e.padding>=4*k);assert(size-e.padding-width*k>=4*k);}});
test('QR missing/noninteger measurement refuses successful render',()=>{const c=safeContext();for(const width of [null,undefined,NaN,0,21.5]){assert.throws(()=>c.api.setQrWithSafePadding({safeMatrixWidth:width,set(){}},{value:'measurement',level:'H',size:250,padding:4}),/matrix size/);}});
test('QR actual dense small output rejected; next valid render recovers',()=>{const {e,c}=actualEngine();assert.throws(()=>c.api.setQrWithSafePadding(e,{value:'A'.repeat(600),size:50,padding:4,level:'H'}));c.api.setQrWithSafePadding(e,{value:'recovered',size:250,padding:4,level:'H',foreground:'#000000'});assertQuietZone(e);});
test('QR repeat identical settings retains measured width and safe padding',()=>{const {e,c}=actualEngine();for(let i=0;i<4;i++){c.api.setQrWithSafePadding(e,{value:'repeat',size:250,padding:4,level:'H',foreground:'#000000'});assertQuietZone(e);}});
test('QR applied label distinguishes desired and actual without changing input',()=>{const c={state:{lastQrPaddingPx:28,currentLang:'ja'},els:{paddingValue:{},qrPadding:{value:'4'}}};vm.runInNewContext(between(qr,'  const updatePaddingDisplay =','  const updateDownloadLabel =')+'updatePaddingDisplay();',c);assert.equal(c.els.paddingValue.textContent,'4（適用: 28）');assert.equal(c.els.qrPadding.value,'4');});
test('QR single and bulk use safe render before logo; requested preset zero preserved',()=>{for(const [a,b] of [['  const updateQR =','  const triggerDownload ='],['  const buildBulkRowCanvas =','  const processBulkRows =']]){const s=between(qr,a,b);assert(s.indexOf('setQrWithSafePadding(')<s.indexOf('applyLogoOverlay('));}assert.match(qr,/Number\.isFinite\(presetPadding\) \? presetPadding : 4/);assert.match(between(qr,'  const createBulkQrEngine =','  const wait ='),/attachQrMetricsHook\(engine\)/);});
test('QR invalid rendering hides canvas, disables saving and explains recovery',()=>{const s=between(qr,"      console.error('QR update failed:', error);",'  const triggerDownload =');assert.match(s,/canvas.style.display = 'none'/);assert.match(s,/downloadBtn.disabled = true/);assert.match(s,/サイズを大きく/);});
function kidsFn(name){return between(kids,'    function '+name+'(', '\n    }')+'\n    }';}
function audioContext(){let now=1000;const c={soundEnabled:true,smileVoiceVolume:1,smileSynthVolume:1,lastSpeechTime:0,activeVoice:null,Date:{now:()=>now},document:{getElementById:id=>id==='voice-volume-range'?c.voice:id==='synth-volume-range'?c.synth:null},voice:{value:'1'},synth:{value:'1'},window:{speechSynthesis:{cancel(){c.cancels++},speak(u){c.spoken.push(u)}}},SpeechSynthesisUtterance:function(text){this.text=text},initAudio(){},saveSettings(){c.saved++},console,cancels:0,spoken:[],saved:0};vm.runInNewContext(kidsFn('updateAudioLevels')+kidsFn('speakText')+'globalThis.api={updateAudioLevels,speakText};',c);c.advance=()=>now+=300;return c;}
test('Kids mute cancels active speech, skips muted requests, then new speech uses restored volume',()=>{const c=audioContext();c.api.speakText('first');assert.equal(c.spoken.length,1);c.voice.value='0';c.api.updateAudioLevels();assert.equal(c.cancels,2);c.advance();c.api.speakText('muted');assert.equal(c.spoken.length,1);c.voice.value='0.4';c.api.updateAudioLevels();c.api.speakText('again');assert.equal(c.spoken.length,2);assert.equal(c.spoken[1].volume,0.4);});
test('Kids changing synth alone does not cancel audible voice',()=>{const c=audioContext();c.synth.value='0';c.api.updateAudioLevels();assert.equal(c.cancels,0);assert.equal(c.smileSynthVolume,0);});
test('Kids no synthesis API and cancel failure do not prevent settings save',()=>{for(const mode of ['absent','throws']){const c=audioContext();if(mode==='absent')c.window={};else c.window.speechSynthesis.cancel=()=>{throw Error('fixture')};c.console={warn(){}};c.voice.value='0';c.api.updateAudioLevels();assert.equal(c.saved,1);}});
test('Discount reset label, accessible name and notification accurately describe scope',()=>{const html=fs.readFileSync(root+'/discount-calc/index.html','utf8'),js=fs.readFileSync(root+'/discount-calc/script.js','utf8');assert.match(html,/aria-label="入力・計算設定をリセット"/);assert.match(html,/買物メモは保持/);assert(!html.includes('↩ 全リセット'));assert.match(js,/入力・計算設定をリセットしました（買物メモは保持）/);});
test('Diff title matches explicit compare action',()=>{const html=fs.readFileSync(root+'/text-diff/index.html','utf8');assert(!between(html,'<title>','</title>').includes('リアルタイム'));assert.match(fs.readFileSync(root+'/text-diff/script.js','utf8'),/compareBtn.addEventListener\('click'/);});

test('Kids repeated muted input does not cancel unrelated speech; positive change preserves playback',()=>{const c=audioContext();c.voice.value='0.5';c.api.updateAudioLevels();assert.equal(c.cancels,0);c.voice.value='0';c.api.updateAudioLevels();assert.equal(c.cancels,1);c.api.updateAudioLevels();c.synth.value='0.2';c.api.updateAudioLevels();assert.equal(c.cancels,1);assert.equal(c.saved,4);});
test('Password backup warning and neutral numeric preset label retain internal key and defaults',()=>{const html=fs.readFileSync(root+'/password-generator/index.html','utf8');assert.match(html,/暗号化バックアップの復元にも同じマスターパスワードが必要/);assert.match(html,/data-preset="bank">🔢 数字6桁（PIN）/);assert(!html.includes('銀行PIN'));});
test('QR expiry and logo copy clarify limits in static and translated text',()=>{for(const name of ['qrcode/index.html','qrcode/en/index.html','qrcode/script.js']){const s=fs.readFileSync(root+'/'+name,'utf8');assert(!s.includes('読み取り安全性を自動判定'));assert(!s.includes('automatically review likely scan safety'));assert(!s.includes('リンク切れQRではありません'));}assert.match(fs.readFileSync(root+'/qrcode/index.html','utf8'),/リンク先の公開やドメインが終了/);});
test('QR ZIP all failures do not download; mixed reports counts; full succeeds',async()=>{for(const count of [0,1,2]){const c={state:{bulkRows:[{},{}]},isProPlan:()=>true,ensureJsZipLoaded:async()=>true,window:{JSZip:class{file(){}async generateAsync(){c.generated++;return 'blob'}}},buildBulkExportContext:()=>({format:'png',prefix:'test'}),isWhiteQrOnWhiteOutput:()=>false,allocateBulkZipFileNames:()=>['alpha.png','beta.png'],els:{bulkZipBtn:{disabled:false},bulkStatus:{},filePrefix:{value:'test'}},createBulkQrEngine:()=>({}),processBulkRows:async()=>({successCount:count,stoppedForWhiteBackground:false}),sanitizePrefix:x=>x,downloadBlob(){c.downloads++},t:(key,p={})=>key+JSON.stringify(p),setPlanStatus(s){c.status=s},console:{error(){}},generated:0,downloads:0};vm.runInNewContext(between(qr,'  const downloadBulkZip =','  const collectCurrentPreset =')+'globalThis.run=downloadBulkZip;',c);await c.run();assert.equal(c.downloads,count?1:0);assert.equal(c.generated,count?1:0);assert.equal(c.els.bulkZipBtn.disabled,false);assert.match(c.status,count===0?/zipFailed/:count===1?/"failed":1/:/zipReady/);}});


test('QR ZIP keeps the start-time prefix for both archive and member names during editing', async () => {
  const files = [], downloads = [];
  const c = {
    state: {bulkRows: [{name:'one'}, {name:'two'}]}, isProPlan: () => true,
    els: {bulkZipBtn:{disabled:false}, bulkStatus:{}, filePrefix:{value:'original'}},
    window: {JSZip: class {file(name) {files.push(name);} async generateAsync() {c.els.filePrefix.value='edited'; return 'archive';}}},
    ensureJsZipLoaded: async () => true,
    buildBulkExportContext: () => ({format:'png', prefix:c.els.filePrefix.value}),
    isWhiteQrOnWhiteOutput: () => false,
    allocateBulkZipFileNames: (rows, context) => rows.map(row => `${context.prefix}_${row.name}.png`),
    createBulkQrEngine: () => ({}),
    processBulkRows: async ({rows,onBlob}) => {for(let i=0;i<rows.length;i++) await onBlob('blob','unused',i);return {successCount:rows.length,stoppedForWhiteBackground:false};},
    sanitizePrefix: x => x, downloadBlob: (blob,name) => downloads.push(name),
    t: x => x, setPlanStatus() {}, console:{error(){}},
  };
  vm.runInNewContext(between(qr,'  const downloadBulkZip =','  const collectCurrentPreset =')+'globalThis.run=downloadBulkZip;',c);
  await c.run();
  assert.deepEqual(files, ['original_one.png','original_two.png']);
  assert.deepEqual(downloads,['original_bundle.zip']);
  await c.run();
  assert.deepEqual(files.slice(2),['edited_one.png','edited_two.png']);
  assert.deepEqual(downloads,['original_bundle.zip','edited_bundle.zip']);
});


test('QR per-file export never mixes rows or overwrites status after CSV replacement',async()=>{
  for(const scenario of ['normal','during-first','after-first','clear-after-first','after-last','new-job']){
    const rows=[{name:'a'},{name:'b'},{name:'c'}],fresh=[{name:'x'},{name:'y'}],downloads=[];
    const c={state:{bulkRows:rows},els:{bulkDownloadBtn:{disabled:false},bulkStatus:{textContent:'preview'}},buildBulkExportContext:()=>({format:'png',mimeType:'image/png',prefix:'qr',extension:'png'}),isProOnlyFormat:()=>false,isProPlan:()=>true,isWhiteQrOnWhiteOutput:()=>false,createBulkQrEngine:()=>({}),buildBulkRowCanvas:(_,row)=>row,buildBulkRowFileName:row=>row.name,URL:{createObjectURL:x=>x},triggerDownload:(_,name)=>downloads.push(name),t:(key,p={})=>key+JSON.stringify(p),console:{error(){}},setPlanStatus(){},wait:async()=>{}};
    const replace=(next)=>{c.state.bulkRows=next;c.els.bulkStatus.textContent='new-preview';c.els.bulkDownloadBtn.disabled=next.length===0;};
    let calls=0, waits=0;
    c.createBulkBlob=async(row)=>{calls++;if(calls===1&&scenario==='during-first')replace(fresh);return row.name;};
    c.wait=async()=>{waits++;if(waits===1&&['after-first','clear-after-first','new-job'].includes(scenario)){replace(scenario==='clear-after-first'?[]:fresh);if(scenario==='new-job')await c.run();}if(waits===3&&scenario==='after-last')replace(fresh);};
    vm.runInNewContext(between(qr,'  const processBulkRows =','  const downloadBulkZip =')+'globalThis.run=downloadBulkQr;',c);
    await c.run();
    if(scenario==='normal'){assert.deepEqual(downloads,['a','b','c']);assert.match(c.els.bulkStatus.textContent,/bulk.saved/);assert.equal(c.els.bulkDownloadBtn.disabled,false);}
    else if(scenario==='new-job'){assert.deepEqual(downloads,['a','x','y']);assert.match(c.els.bulkStatus.textContent,/bulk.saved/);assert.equal(c.els.bulkDownloadBtn.disabled,false);}
    else{assert.deepEqual(downloads,scenario==='during-first'?[]:scenario==='after-last'?['a','b','c']:['a']);assert.equal(c.els.bulkStatus.textContent,'new-preview');assert.equal(c.els.bulkDownloadBtn.disabled,scenario==='clear-after-first');}
  }
});
