const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const key='qr_meker_details_state_v1',page='/qrcode/pro-plan.html',other='/qrcode/en/';
function fixture({raw,failRead=false,failWrite=false}={}) {
  const storage=new Map([['qa-unrelated','keep']]);if(raw!==undefined)storage.set(key,raw);
  let readsDenied=failRead,writesDenied=failWrite,writes=0;const queued=new Set();
  const eventNode=()=>({disabled:false,listeners:{},addEventListener(name,cb){this.listeners[name]=cb;},fire(name){this.listeners[name]?.();}});
  function detail(id,open=false){const n=eventNode();n.dataset={detailsId:id};let current=open;Object.defineProperty(n,'open',{get(){return current},set(value){value=Boolean(value);if(value!==current){current=value;queued.add(n);}}});return n;}
  const nodes=[detail('a'),detail('b'),detail('outside')],openAll=eventNode(),closeAll=eventNode(),faq={querySelector(selector){return selector==='[data-faq-open-all]'?openAll:closeAll},querySelectorAll(){return nodes.slice(0,2)}};let ready;
  const document={addEventListener(name,cb){if(name==='DOMContentLoaded')ready=cb},querySelectorAll(){return nodes},querySelector(){return faq}};
  const localStorage={getItem(k){if(k===key&&readsDenied)throw Error('QA read denied');return storage.get(k)??null},setItem(k,v){if(writesDenied)throw Error('QA write denied');if(k===key)writes++;storage.set(k,v)}};
  const url='https://example.invalid'+page;
  const source=fs.readFileSync(path.resolve(process.env.QR_SOURCE_ROOT||path.join(__dirname,'..'),'js/details-ui.js'),'utf8');
  vm.runInNewContext(source,{document,localStorage,window:{location:{href:url,pathname:page}},URL});ready();
  const flush=()=>{for(const n of [...queued]){queued.delete(n);n.fire('toggle')}};
  return {nodes,openAll,closeAll,storage,flush,toggle(i,value){nodes[i].open=value;flush()},writes:()=>writes,setReadDenied:v=>{readsDenied=v},setWriteDenied:v=>{writesDenied=v}};
}
const seed=(pageData={a:false,b:false,outside:true})=>JSON.stringify({[page]:pageData,[other]:{x:true}});
test('restoring a saved value does not generate a redundant storage write',()=>{const raw=seed({a:true,b:false,outside:true}),h=fixture({raw});h.flush();assert.equal(h.nodes[0].open,true);assert.equal(h.writes(),0);assert.equal(h.storage.get(key),raw);});
for(const raw of ['{broken','[]','']) test('an unreadable stored object remains untouched: '+JSON.stringify(raw),()=>{const h=fixture({raw});h.flush();h.toggle(0,true);assert.equal(h.storage.get(key),raw);assert.equal(h.writes(),0);});
test('a storage access failure cannot erase another page and recovery allows the next toggle',()=>{const raw=seed(),h=fixture({raw});h.flush();h.setReadDenied(true);h.toggle(0,true);assert.equal(h.storage.get(key),raw);h.setReadDenied(false);h.toggle(1,true);const result=JSON.parse(h.storage.get(key));assert.deepEqual(result[other],{x:true});assert.equal(result[page].b,true);});
test('a stale single toggle preserves another tab’s changes to other details and pages',()=>{const h=fixture({raw:seed()});h.flush();const newer=seed({a:false,b:true,outside:false});h.storage.set(key,newer);h.toggle(0,true);const result=JSON.parse(h.storage.get(key));assert.deepEqual(result[page],{a:true,b:true,outside:false});assert.deepEqual(result[other],{x:true});});
test('bulk FAQ open or close persists one write, not one write for each generated toggle',()=>{const h=fixture({raw:seed()});h.flush();const count=h.writes();h.openAll.fire('click');h.flush();assert.equal(h.writes()-count,1);assert.deepEqual(JSON.parse(h.storage.get(key))[page],{a:true,b:true,outside:true});const count2=h.writes();h.closeAll.fire('click');h.flush();assert.equal(h.writes()-count2,1);assert.deepEqual(JSON.parse(h.storage.get(key))[page],{a:false,b:false,outside:true});assert.equal(h.closeAll.disabled,true);});
test('normal fresh toggle saves current page without touching unrelated storage',()=>{const h=fixture();h.flush();h.toggle(0,true);assert.equal(JSON.parse(h.storage.get(key))[page].a,true);assert.equal(h.storage.get('qa-unrelated'),'keep');});
