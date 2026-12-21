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
