'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../script.js'),'utf8');
const loader=source.slice(source.indexOf('  const loadOptionalScript ='),source.indexOf('  const ensureJsPdfLoaded ='));
function harness(){
  const scripts=[],timers=new Map(),created=[];let id=0,ready=false;
  const c={URL,qrScriptBase:'https://example.test/qrcode/',OPTIONAL_LIB_TIMEOUT_MS:8000,optionalLibPromiseMap:new Map(),
    document:{get scripts(){return scripts;},head:{appendChild(el){scripts.push(el);}},createElement(){const events=new Map();const script={src:'',dataset:{},events,addEventListener(name,cb){events.set(name,cb);},removeEventListener(name,cb){if(events.get(name)===cb)events.delete(name);},remove(){const i=scripts.indexOf(script);if(i>=0)scripts.splice(i,1);},fire(name){events.get(name)?.();}};created.push(script);return script;}},
    setTimeout(fn){timers.set(++id,fn);return id;},clearTimeout(i){timers.delete(i);}};
  vm.runInNewContext(loader+'globalThis.load=loadOptionalScript;',c);
  return {scripts,timers,created,load:()=>c.load('vendor/jszip.min.js',()=>ready),ready(){ready=true;}};
}
for(const failedBy of ['error','timeout','load-without-global']) test(`optional library ${failedBy} releases failed element and can retry`,async()=>{
  const h=harness();const first=h.load(),same=h.load();assert.equal(first,same);assert.equal(h.created.length,1);
  const old=h.scripts[0]; const stale=old.events.get('load');
  if(failedBy==='error')old.fire('error');else if(failedBy==='timeout'){for(const f of [...h.timers.values()])f();}else old.fire('load');
  assert.equal(await first,false);assert.equal(h.scripts.length,0);assert.equal(h.timers.size,0);assert.equal(old.events.size,0);
  const second=h.load();assert.equal(h.created.length,2);assert.equal(h.scripts.length,1);stale();assert.equal(h.scripts.length,1);
  h.ready();h.scripts[0].fire('load');assert.equal(await second,true);assert.equal(h.timers.size,0);assert.equal(await h.load(),true);assert.equal(h.created.length,2);
});
test('a successful shared loading request leaves no timeout or event listeners',async()=>{const h=harness();const first=h.load();assert.equal(first,h.load());h.ready();h.scripts[0].fire('load');assert.equal(await first,true);assert.equal(h.timers.size,0);assert.equal(h.scripts[0].events.size,0);assert.equal(h.created.length,1);});

const pdfSource = source.slice(source.indexOf('  const generatePdfBlob ='), source.indexOf('  const downloadBlob ='));
function pdfHarness(){
  let finish;
  const loading = new Promise(resolve => { finish = resolve; });
  const outputs = [];
  class Pdf {
    constructor(options){this.options=options;}
    addImage(...args){this.args=args;}
    output(kind){const result=JSON.parse(JSON.stringify({options:this.options,args:this.args,kind}));outputs.push(result);return result;}
  }
  const context = {ensureJsPdfLoaded:()=>loading,window:{jspdf:{jsPDF:Pdf}}};
  vm.runInNewContext(pdfSource+'globalThis.buildPdf=generatePdfBlob;',context);
  return {build:context.buildPdf,finish,outputs};
}
for(const [width,height] of [[250,250],[400,200],[200,400]]) test('PDF snapshots content and '+width+'x'+height+' dimensions before library load',async()=>{
  const h=pdfHarness();const canvas={width,height,data:'data:image/png;base64,original',toDataURL(format){assert.equal(format,'image/png');return this.data;}};
  const first=h.build(canvas);
  canvas.width=height+77;canvas.height=width+131;canvas.data='data:image/png;base64,changed';
  const nextWidth=canvas.width,nextHeight=canvas.height;
  const second=h.build(canvas);
  canvas.width=99;canvas.height=101;canvas.data='data:image/png;base64,later';
  h.finish(true);
  const [a,b]=await Promise.all([first,second]);
  assert.deepEqual(a.options,{orientation:width>=height?'landscape':'portrait',unit:'pt',format:[width,height]});
  assert.deepEqual(a.args,['data:image/png;base64,original','PNG',0,0,width,height,null,'FAST']);
  assert.deepEqual(b.options,{orientation:nextWidth>=nextHeight?'landscape':'portrait',unit:'pt',format:[nextWidth,nextHeight]});
  assert.deepEqual(b.args,['data:image/png;base64,changed','PNG',0,0,nextWidth,nextHeight,null,'FAST']);
  assert.equal(a.kind,'blob');assert.equal(b.kind,'blob');assert.equal(h.outputs.length,2);
});
test('PDF library failure still rejects without generating a PDF',async()=>{
  const h=pdfHarness();const result=h.build({width:250,height:250,toDataURL:()=> 'data:image/png;base64,original'});
  h.finish(false);await assert.rejects(result,/jsPDF library is unavailable/);assert.equal(h.outputs.length,0);
});
