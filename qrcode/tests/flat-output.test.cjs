'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const srcRoot=process.env.QR_SOURCE_ROOT ?? path.resolve(__dirname,'..');
const src=fs.readFileSync(path.join(srcRoot,'script.js'),'utf8');
const vendor=fs.readFileSync(path.join(srcRoot,'vendor/qrious.min.js'),'utf8');
const section=(a,b)=>{const x=src.indexOf(a), y=src.indexOf(b,x+1);assert(x>=0&&y>x);return src.slice(x,y)};
const fn=(a,b)=>section('  const '+a+' =','  const '+b+' =');
const cb=id=>section(`document.getElementById('${id}')?.addEventListener('click', () => {`,'\n    });').split("() => {")[1];
const css=v=>{const s=v.toLowerCase(); if(s==='#ffffff'||s==='white')return 255; if(s==='#000000'||s==='black')return 0; throw Error('color '+s)};
class Canvas {
  constructor(){this.w=1;this.h=1;this.reset(); const c=this; this.ctx={
    fillStyle:'#000000', globalAlpha:1,
    clearRect(){c.reset()},
    fillRect(x,y,w,h){const v=css(this.fillStyle),a=this.globalAlpha*255;if (!a)return;
      for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)if(i>=0&&j>=0&&i<c.w&&j<c.h){const p=(j*c.w+i)*4;c.data.set([v,v,v,a],p)}},
    drawImage(source,x,y){for(let j=0;j<source.h;j++)for(let i=0;i<source.w;i++){const sx=(j*source.w+i)*4,dx=x+i,dy=y+j;if(!source.data[sx+3]||dx<0||dy<0||dx>=c.w||dy>=c.h)continue;c.data.set(source.data.subarray(sx,sx+4),(dy*c.w+dx)*4)}},
    getImageData(){return {data:c.data,width:c.w,height:c.h}}
  }}
  reset(){this.data=new Uint8ClampedArray(this.w*this.h*4)}
  set width(w){this.w=w;this.reset()} get width(){return this.w}
  set height(h){this.h=h;this.reset()} get height(){return this.h}
  getContext(){return this.ctx}
  toBlob(cb,type){cb({type,size:this.data.length,counts:counts(this),pixels:Buffer.from(this.data)})}
  toDataURL(){return 'data:image/png;base64,AA=='}
}
class Image{}
function counts(c){let white=0,opaque=0;for(let i=0;i<c.data.length;i+=4){if(c.data[i+3]===255){opaque++;if(c.data[i]===255)white++}}return {white,opaque,alpha:c.w*c.h-opaque}}
function make({fg='#ffffff',transparent=true,bg='#ffffff',format='jpeg',validate=false}={}){
  const canvas=new Canvas(), output=new Canvas(), files=[], jpeg=[], zip=[], state={renderReady:true,currentDataType:'plain',bulkRows:[{name:'a',value:'https://example.com/'},{name:'b',value:'https://example.org/'}],currentLang:'ja'};
  const els={canvas, fgColor:{value:fg}, bgColor:{value:bg}, transparentBg:{checked:transparent}, size:{value:'250'}, qrPadding:{value:'4'}, exportFormat:{value:format}, filePrefix:{value:'sample'}, downloadBtn:{disabled:false}, bulkDownloadBtn:{disabled:false},bulkZipBtn:{disabled:false},bulkStatus:{},errorMsg:{style:{display:'none'},textContent:''}};
  let printed=0,lib=0;
  const ctx={state,els,HTMLCanvasElement:Canvas,HTMLImageElement:Image,console,Blob,atob,setTimeout,
    document:{createElement(tag){return tag==='canvas'?new Canvas():new Image()},getElementById:()=>output},
    getEffectiveEccLevel:()=> 'M', updatePaddingDisplay(){}, updateQualityReport(){}, applyLogoOverlay(){},
    DEFAULT_FOREGROUND_COLOR:'#000000', validateTemplateInput:()=>({valid:true}), isValidContent:()=>true,
    window:{print(){printed++},JSZip:class{file(name,b){zip.push([name,b])}async generateAsync(){return {zip}}}},
    URL:{createObjectURL(b){return b}}, t:(k,v)=>[k,state.currentLang,v?.count,v?.total].filter(x=>x!==undefined).join(':'),
    generateSmartFileName:()=> 'one.jpeg', getEffectiveMimeType:()=>els.exportFormat.value==='jpeg'?'image/jpeg':'image/png',
    getEffectiveExtension:()=>els.exportFormat.value==='jpeg'?'jpeg':'png', sanitizePrefix:x=>x,sanitizeFileNamePart:x=>x,
    isProOnlyFormat:()=>false,isProPlan:()=>true,setPlanStatus(){},
    ensureJsZipLoaded:async()=>{lib++;if(ctx.mutateOnZipLoad)els.fgColor.value='#ffffff';return true}
  };
  ctx.globalThis=ctx;vm.createContext(ctx);vm.runInContext(vendor,ctx);ctx.window.QRious=ctx.QRious;
  const start=src.includes('  const isWhiteQrOnWhiteOutput =')?'  const isWhiteQrOnWhiteOutput =':'  const getExportCanvasFromSource =';
  const body=section(start,'  const collectCurrentPreset =').replace(/  const wait = .*?;\n/,'  const wait = async () => { if (testMutate) els.fgColor.value = "#ffffff"; };\n');
  const body2=body.replace(/  const downloadBlob = [\s\S]*?\n  };\n/,'  const downloadBlob = (b, n) => { if (b.zip) files.push({zip:b.zip.map(v=>v),name:n}); };\n');
  ctx.files=files; ctx.testMutate=false;
  ctx.triggerDownload=(b,name)=>{jpeg.push({b,name})};
  vm.runInContext(fn('attachQrMetricsHook','setQrWithSafePadding')+fn('setQrWithSafePadding','initQrEngine')+fn('hexToRgb','luminance')+
    body2+'\nfunction printQr(){'+cb('printQrBtn')+'}\n'+
    'globalThis.fns={printQr,downloadQR,downloadBulkQr,downloadBulkZip,getExportCanvas,getExportCanvasFromSource,getCenteredRasterCanvas,createBulkQrEngine,createBulkBlob,setQrWithSafePadding,clear:typeof clearCompatibleWhiteOutputNotice==="function"?clearCompatibleWhiteOutputNotice:null};',ctx);
  const e=new ctx.QRious({element:canvas,size:250,level:'M',padding:4});
  vm.runInContext('globalThis.attach=attachQrMetricsHook',ctx);ctx.attach(e);state.qr=e;
  ctx.fns.setQrWithSafePadding(e,{value:'https://example.com/',size:250,foreground:fg,background:bg,backgroundAlpha:transparent?0:1,padding:4,level:'M'});
  return {ctx,state,els,e,output,files,jpeg,zip,printed:()=>printed,lib:()=>lib};
}
const reproduce=process.env.QR_BASELINE_BLANK==='1';
if(reproduce) test('baseline confirmed blank JPEG and print but original transparent QR remains',async()=>{
  const x=make();
  assert.equal(x.e.safeMatrixWidth,25);assert.equal(x.e.padding,37);
  assert.deepEqual(counts(x.els.canvas),{white:15876,opaque:15876,alpha:46624});
  await x.ctx.fns.downloadQR(); x.ctx.fns.printQr();
  assert.equal(x.printed(),1);assert.deepEqual(counts(x.output),{white:62500,opaque:62500,alpha:0});
  assert.deepEqual(x.jpeg[0].b.counts,{white:62500,opaque:62500,alpha:0});
});
else {
test('Single guards exact-white transparent JPEG/print and does not disable preview or change colors',async()=>{
  const x=make({fg:'#FFFFFF'});
  assert.deepEqual(counts(x.els.canvas),{white:15876,opaque:15876,alpha:46624});
  await x.ctx.fns.downloadQR();assert.equal(x.els.errorMsg.textContent,'error.whiteOnJpeg:ja');
  x.ctx.fns.printQr();assert.equal(x.els.errorMsg.textContent,'error.whiteOnPrint:ja');
  assert.equal(x.printed(),0);assert.equal(x.jpeg.length,0);
  assert.equal(x.els.downloadBtn.disabled,false);assert.equal(x.els.fgColor.value,'#FFFFFF');assert.equal(x.els.transparentBg.checked,true);
});
test('Transparent PNG remains pixel-identical and clears only prior JPEG notice on format change',async()=>{
  const x=make();await x.ctx.fns.downloadQR();x.els.exportFormat.value='png';x.ctx.fns.clear();
  assert.equal(x.els.errorMsg.style.display,'none');await x.ctx.fns.downloadQR();
  assert.deepEqual(x.jpeg[0].b.pixels,Buffer.from(x.els.canvas.data));
  assert.equal(x.jpeg[0].b.type,'image/png');
  x.els.exportFormat.value='jpeg';await x.ctx.fns.downloadQR();x.els.errorMsg.textContent='unrelated';
  x.els.exportFormat.value='png';x.ctx.fns.clear();assert.equal(x.els.errorMsg.textContent,'unrelated');assert.equal(x.els.errorMsg.style.display,'block');
});
for(const c of [{fg:'#000000',bg:'#ffffff',transparent:true},{fg:'#ffffff',bg:'#000000',transparent:false},{fg:'#000000',bg:'#ffffff',transparent:false}]) test('Allowed colors stay contrasting in print/JPEG '+JSON.stringify(c),async()=>{
  const x=make(c);await x.ctx.fns.downloadQR();x.ctx.fns.printQr();assert.equal(x.printed(),1);assert.equal(x.jpeg.length,1);
  for(const q of [counts(x.output),x.jpeg[0].b.counts]){assert.equal(q.opaque,62500);assert(q.white>0&&q.white<62500)}
});
test('Bulk and ZIP initial guard creates no file and never loads ZIP helper',async()=>{
 const x=make();await x.ctx.fns.downloadBulkQr();assert.match(x.els.bulkStatus.textContent,/:0:2$/);
 await x.ctx.fns.downloadBulkZip();assert.equal(x.lib(),0);assert.equal(x.jpeg.length+x.files.length,0);
});
test('Bulk and ZIP stop when white is selected after first row, excluding blank files',async()=>{
 for(const fn of ['downloadBulkQr','downloadBulkZip']){
   const x=make({fg:'#000000'});x.ctx.testMutate=true;await x.ctx.fns[fn]();
   assert.match(x.els.bulkStatus.textContent,/:1:2$/);
   if(fn==='downloadBulkQr')assert.equal(x.jpeg.length,1);
   else { assert.equal(x.files.length,1);assert.equal(x.files[0].zip.length,1) }
   assert.equal(x.els.bulkDownloadBtn.disabled,false);assert.equal(x.els.bulkZipBtn.disabled,false);
 }
});
test('ZIP preserves both same-name dark QR rows and uses the partial status if a later JPEG turns white',async()=>{
  const full=make({fg:'#000000'});
  full.state.bulkRows[1].name=full.state.bulkRows[0].name;
  await full.ctx.fns.downloadBulkZip();
  assert.deepEqual(full.zip.map(x=>x[0]),['sample_a.jpeg','sample_a_2.jpeg']);
  assert.notDeepEqual(full.zip[0][1].pixels,full.zip[1][1].pixels);
  assert.equal(full.els.bulkStatus.textContent,'pro.zipReady:ja');
  const partial=make({fg:'#000000'});
  partial.state.bulkRows[1].name=partial.state.bulkRows[0].name;
  partial.ctx.testMutate=true;
  await partial.ctx.fns.downloadBulkZip();
  assert.deepEqual(partial.zip.map(x=>x[0]),['sample_a.jpeg']);
  assert.match(partial.els.bulkStatus.textContent,/:1:2$/);
  assert.equal(partial.els.bulkZipBtn.disabled,false);
});
test('ZIP guard rechecks after async library load and creates no blank bundle',async()=>{
 const x=make({fg:'#000000'});x.ctx.mutateOnZipLoad=true;await x.ctx.fns.downloadBulkZip();
 assert.equal(x.lib(),1);assert.equal(x.files.length+x.zip.length,0);assert.match(x.els.bulkStatus.textContent,/:0:2$/);
});
test('Starting another language rephrases only the active flat-output alert',async()=>{
 const x=make();
 Object.assign(x.ctx,{SUPPORTED_LANGS:['ja','en'],applyI18nText(){x.els.errorMsg.textContent='legacy'},syncLangTabs(){},
  updateDownloadLabel(){},updateScannerUi(){},updateTemplateHint(){},syncPlanInputs(){},syncProFeatureLock(){},syncPresetSelect(){},updateCharCount(){},updateFileNamePreview(){}});
 x.ctx.document.documentElement={};x.els.scannerStatus={};x.els.text={};x.state.scanning=false;
 vm.runInContext(fn('setLanguage','setControlsDisabled')+'globalThis.setLang=setLanguage;',x.ctx);
 await x.ctx.fns.downloadQR();
 x.ctx.setLang('en',{persist:false});assert.equal(x.els.errorMsg.textContent,'error.whiteOnJpeg:en');
 x.els.errorMsg.textContent='unrelated';
 x.ctx.setLang('ja',{persist:false});assert.equal(x.els.errorMsg.textContent,'legacy');
});
test('An off-center non-white transparent JPEG uses the non-fallback centering path safely',()=>{
 const x=make({fg:'#000000'});const a=new Canvas();a.width=250;a.height=250;
 a.ctx.drawImage(x.els.canvas,3,2);
 const b=x.ctx.fns.getCenteredRasterCanvas(a,'jpeg');assert.notEqual(a,b);
 assert.deepEqual(counts(b),{white:46624,opaque:62500,alpha:0});
});
test('SVG/PDF canvas paths leave alpha intact and are outside guard',()=>{
 for(const format of ['svg','pdf']){
  const x=make({format});assert.deepEqual(counts(x.ctx.fns.getExportCanvas()),counts(x.els.canvas));
  assert(src.includes("(format === 'jpeg' || format === 'print')"));
 }
});
}

test('single and bulk raster export reject wrong MIME and empty output without relabeling', async()=>{
 const original=Canvas.prototype.toBlob, originalUrl=Canvas.prototype.toDataURL;
 try{
   for(const blob of [{type:'image/png',size:8},{type:'image/jpeg',size:0},null]){
     Canvas.prototype.toBlob=function(cb){cb(blob)};
     const x=make({fg:'#000000',format:'jpeg'});
     await x.ctx.fns.downloadQR();assert.equal(x.jpeg.length,0);
     await x.ctx.fns.downloadBulkQr();assert.equal(x.jpeg.length,0);
     await x.ctx.fns.downloadBulkZip();assert.equal(x.files.length+x.zip.length,0);
   }
   Canvas.prototype.toBlob=undefined;
   for(const data of ['data:image/png;base64,AA==','data:image/jpeg;base64,','data:image/jpeg;base64,!!!','data:,']){
     Canvas.prototype.toDataURL=()=>data;
     const x=make({fg:'#000000',format:'jpeg'});
     await x.ctx.fns.downloadQR();assert.equal(x.jpeg.length,0);
     assert.equal(await x.ctx.fns.createBulkBlob(x.els.canvas,'jpeg','image/jpeg'),null);
   }
   Canvas.prototype.toDataURL=()=> 'data:image/jpeg;base64,AA==';
   const y=make({fg:'#000000',format:'jpeg'});
   await y.ctx.fns.downloadQR();assert.equal(y.jpeg.length,1);
   const b=await y.ctx.fns.createBulkBlob(y.els.canvas,'jpeg','image/jpeg');
   assert.equal(b.type,'image/jpeg');assert.equal(b.size,1);
 } finally{Canvas.prototype.toBlob=original;Canvas.prototype.toDataURL=originalUrl}
});