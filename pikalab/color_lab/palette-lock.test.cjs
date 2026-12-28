const test=require('node:test'),assert=require('node:assert/strict');
const {createRuntime}=require('./runtime-fixture.cjs');
const key='color_lab_saved_colors',red={r:255,g:0,b:0,name:'R',meta:7},blue={r:0,g:0,b:255,name:'B',future:9};
const raw=h=>JSON.parse(h.storage.get(key));
const save=(h,index)=>h.click(h.paletteButton(index));
const remove=(h,index)=>h.click(h.slots()[index].querySelector('.palette-delete-btn'));
const setColor=(h,r,g,b)=>{for(const [ch,v] of [['r',r],['g',g],['b',b]])h.input('slider-'+ch,v);};
test('a normal stale palette only writes its edited empty slot, preserving remote color and unknown fields',()=>{
 const h=createRuntime({storage:{[key]:JSON.stringify([red,null,null,null])}});h.storage.set(key,JSON.stringify([red,blue,null,null]));
 save(h,2);const result=raw(h);assert.deepEqual(result[0],red);assert.deepEqual(result[1],blue);assert.ok(result[2]);assert.equal(h.state.lab.savedColors[1].name,'B');
});
test('an intentional same-slot conflict preserves the recorded color and can be cleared as temporary local work',()=>{
 const h=createRuntime({storage:{[key]:JSON.stringify([null,null,null,null])}});h.storage.set(key,JSON.stringify([red,null,null,null]));
 setColor(h,0,0,255);save(h,0);assert.deepEqual(raw(h)[0],red);assert.equal(h.state.lab.savedColors[0].b,255);
 remove(h,0);assert.deepEqual(raw(h)[0],red);assert.equal(h.state.lab.savedColors[0].name,'R');
 save(h,1);assert.deepEqual(raw(h)[0],red);assert.ok(raw(h)[1]);
});
test('stale deletion does not delete a replacement previously saved by another tab',()=>{
 const h=createRuntime({storage:{[key]:JSON.stringify([red,null,null,null])}});h.storage.set(key,JSON.stringify([blue,null,null,null]));
 remove(h,0);assert.deepEqual(raw(h)[0],blue);assert.equal(h.byId('toast-container').querySelectorAll('.toast-warning').length,1);
});
test('failed ordinary storage writes retain unsaved colors and a later distinct save merges them',()=>{
 const options={storage:{[key]:JSON.stringify([red,null,null,null])}},h=createRuntime(options);
 options.storageWriteBlocked=true;save(h,1);assert.equal(raw(h)[1],null);
 options.storageWriteBlocked=false;h.storage.set(key,JSON.stringify([red,null,null,blue]));save(h,2);
 const result=raw(h);assert.deepEqual(result[0],red);assert.deepEqual(result[3],blue);assert.ok(result[1]&&result[2]);
});
test('a queued save then local reversal cannot revive the canceled temporary color',async()=>{
 let release,chain=new Promise(r=>release=r);const locks={request(_name,fn){const p=chain.then(fn);chain=p.then(()=>{});return p;}};
 const h=createRuntime({navigator:{locks},storage:{[key]:JSON.stringify([red,null,null,null])}});
 save(h,1);remove(h,1);assert.equal(raw(h)[1],null);release();await chain;
 assert.deepEqual(raw(h),[red,null,null,null]);
});
