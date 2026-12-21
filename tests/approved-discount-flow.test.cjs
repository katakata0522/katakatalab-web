const test=require('node:test'),assert=require('node:assert/strict'),{controller,element}=require('./helpers/tool-controller.cjs');
const key='discountCalcShoppingMemoV1';
function load(options={}){return controller('discount-calc','state,localDate,validDate,loadMemo,persistMemo,addToCart,removeFromCart',options)}
async function fill(h,price='10000',rate='20'){h.es.price.value=price;await h.es.price.fire('input');h.es.customRate.value=rate;await h.es.customRate.fire('input')}
test('payment stays unselected initially; valid chosen rate supports zero and hundred percent',async()=>{const h=load();assert(h.es.btnCartCustom.disabled);await fill(h);assert.match(h.es.customPrice.innerHTML,/8,000/);await fill(h,'0','100');assert(!h.es.btnCartCustom.disabled);assert.match(h.es.customPrice.innerHTML,/>0$/)});
test('invalid price and rates keep raw input and prevent copy/save; correction restores',async()=>{const h=load();for(const raw of ['-100','12.5','9999999999','abc']){await fill(h,raw);assert.equal(h.es.price.value,raw);assert(h.es.btnCartCustom.disabled);assert(h.es.copyPriceBtn.disabled);await h.es.btnCartCustom.click();assert.equal(h.api.state.cart.length,0)}for(const raw of ['101','-1','abc']){await fill(h,'100',raw);assert.equal(h.es.customRate.value,raw);assert(h.es.btnCartCustom.disabled)}await fill(h,'１２,３４５','12.5');assert.equal(h.api.state.price,12345);assert(!h.es.btnCartCustom.disabled)});
test('extra rate invalidity matters only while enabled and stays raw',async()=>{const h=load();await fill(h);h.es.extraDisc.value='101';await h.es.extraDisc.fire('input');assert(!h.es.btnCartCustom.disabled);h.es.extraToggle.checked=true;await h.es.extraToggle.fire('change');assert(h.es.btnCartCustom.disabled);assert.equal(h.es.extraDisc.value,'101');h.es.extraDisc.value='10';await h.es.extraDisc.fire('input');assert.match(h.es.customPrice.innerHTML,/7,200/)});
test('optional shop and editable local date persist immutable calculation snapshot',async()=>{const h=load();await fill(h);h.context.document.getElementById('memoShop').value='<script>店</script>';h.es.memoDate.value='2026-02-28';await h.es.memoDate.fire('input');await h.es.btnCartCustom.click();const saved=h.storage.get(key);const r=load({saved:{[key]:saved}});assert.equal(r.api.state.cart.length,1);assert.equal(r.api.state.cart[0].date,'2026-02-28');assert.equal(r.api.state.cart[0].shopName,'<script>店</script>');assert.equal(r.api.state.cart[0].finalPrice,8000);assert(r.es.cartItems.children[0].children[0].textContent.includes('<script>店</script>'));await fill(r,'200','50');assert.equal(r.api.state.cart[0].finalPrice,8000);assert.equal(r.writes.length,0)});
test('invalid or deliberately cleared date blocks save without replacing it with today',async()=>{const h=load();await fill(h);for(const date of ['2026-02-30','']){h.es.memoDate.value=date;await h.es.memoDate.fire('input');await h.es.btnCartCustom.click();assert.equal(h.api.state.cart.length,0);assert.equal(h.es.memoDate.value,date)}});
test('local date helper uses device calendar components, not UTC date',()=>{const h=load();assert.equal(h.api.localDate({getFullYear:()=>2026,getMonth:()=>9,getDate:()=>12,toISOString(){throw Error('UTC is wrong')}}),'2026-10-12')});
test('read corruption/unknown version never overwrite original saved bytes on edit',async()=>{for(const raw of ['bad','{"version":2,"items":[]}','{"version":1,"items":[{}]}']){const h=load({saved:{[key]:raw}});assert.equal(h.writes.length,0);await fill(h);await h.es.btnCartCustom.click();assert.equal(h.storage.get(key),raw);assert.match(h.es.memoStatus.textContent,/保存できていません/)}});
test('quota failure keeps previous snapshot; retry uses same item without duplication',async()=>{const h=load();await fill(h);await h.es.btnCartCustom.click();const before=h.storage.get(key),originalSet=h.context.localStorage.setItem;h.context.localStorage.setItem=()=>{throw Error('quota')};await h.es.btnCartCustom.click();const ids=h.api.state.cart.map(x=>x.id);assert.equal(h.storage.get(key),before);assert.equal(ids.length,2);assert.match(h.es.memoStatus.textContent,/まだ保存できていません/);h.context.localStorage.setItem=originalSet;await h.es.memoRetry.click();assert.equal(h.api.state.cart.length,2);assert.deepEqual(h.api.state.cart.map(x=>x.id),ids);assert.equal(JSON.parse(h.storage.get(key)).items.length,2)});
test('reset keeps memo; all-delete confirmation cancel keeps it; confirmed empty persists',async()=>{let allow=false;const h=load({extras:{confirm:()=>allow}});await fill(h);await h.es.btnCartCustom.click();await h.es.resetAllBtn.click();assert.equal(h.api.state.cart.length,1);await h.es.cartClearBtn.click();assert.equal(h.api.state.cart.length,1);allow=true;await h.es.cartClearBtn.click();assert.equal(h.api.state.cart.length,0);assert.equal(JSON.parse(h.storage.get(key)).items.length,0)});

test('manual emptying followed by quick add starts from zero, never a retained old price',async()=>{const quick=element();quick.dataset.add='100';const h=load({lists:{'.quick-add-buttons button':[quick]}});await fill(h);h.es.price.value='';await h.es.price.fire('input');await quick.click();assert.equal(h.api.state.price,100);assert.equal(h.es.price.value,100)});

for(const scenario of ['untouched','draft','delete-success','delete-failure','delete-retry','stale-delete']){
 test('discard warning reflects unsaved memo: '+scenario,async()=>{
  let handler;const item={id:'qa',price:1000,percent:20,extraDisc:0,origPrice:1000,finalPrice:800,savedAmount:200,shopName:'QA',date:'2026-12-21',taxType:'included',taxRate:1.1,isExtraEnabled:false};const raw=JSON.stringify({version:1,items:[item]});const h=load({saved:{[key]:raw},extras:{window:{addEventListener(k,f){if(k==='beforeunload')handler=f},scrollTo(){},requestAnimationFrame:f=>f()}}});assert.equal(h.api.state.cart.length,1);assert.equal(typeof handler,'function');const set=h.context.localStorage.setItem;
  if(scenario==='draft')await fill(h,'500','20');
  if(scenario.startsWith('delete')||scenario==='stale-delete'){
    if(scenario==='delete-failure'||scenario==='delete-retry')h.context.localStorage.setItem=()=>{throw Error('quota')};
    if(scenario==='stale-delete')h.storage.set(key,JSON.stringify({version:1,items:[{...item,id:'replacement'}]}));
    h.api.removeFromCart('qa');assert.equal(h.api.state.cart.length,0);
    if(scenario==='delete-retry'){h.context.localStorage.setItem=set;await h.es.memoRetry.click();}
  }
  const event={prevented:false,preventDefault(){this.prevented=true}};handler(event);
  const expected=['draft','delete-failure','stale-delete'].includes(scenario);assert.equal(event.prevented,expected);
  assert.equal(JSON.parse(h.storage.get(key)).items.length,['delete-success','delete-retry'].includes(scenario)?0:1);
 });
}

test('calculator-only edits do not rebuild saved memo rows, but actual mutations still redraw',async()=>{
 const h=load({extras:{confirm:()=>true}});await fill(h,'1000','20');await h.es.btnCartCustom.click();
 const stored=h.storage.get(key);const list=h.es.cartItems;
 const originalAppend=list.appendChild;let appends=0;list.appendChild=function(node){appends++;return originalAppend.call(this,node)};
 const originalReset=list.replaceChildren;let resets=0;list.replaceChildren=function(...nodes){resets++;return originalReset.apply(this,nodes)};
 for(const [price,rate] of [['10000','30'],['','20'],['400','10'],['20','101'],['500','20']])await fill(h,price,rate);
 assert.equal(appends,0);assert.equal(resets,0);assert.equal(h.storage.get(key),stored);assert.equal(h.api.state.cart.length,1);
 await h.es.btnCartCustom.click();assert.equal(h.api.state.cart.length,2);assert.ok(resets>0);assert.ok(appends>0);
 const before=resets;await h.es.cartClearBtn.click();assert.equal(h.api.state.cart.length,0);assert.ok(resets>before);assert.equal(JSON.parse(h.storage.get(key)).items.length,0);
});

for(const reason of ['date','shop','capacity']) {
 test('memo retry survives '+reason+' validation without duplicating or overwriting records',async()=>{
   const seed=load();await fill(seed);await seed.es.btnCartCustom.click();const sample=JSON.parse(seed.storage.get(key)).items[0];
   const raw=JSON.stringify({version:1,items:Array.from({length:reason==='capacity'?199:1},(_,i)=>({...sample,id:'seed-'+i}))});
   const h=load({saved:{[key]:raw}});await fill(h);const original=h.context.localStorage.setItem;
   h.context.localStorage.setItem=()=>{throw Error('quota')};await h.es.btnCartCustom.click();
   const ids=h.api.state.cart.map(x=>x.id);assert.equal(h.storage.get(key),raw);assert.equal(h.es.memoRetry.hidden,false);
   if(reason==='date'){h.es.memoDate.value='';await h.es.memoDate.fire('input');}
   if(reason==='shop')h.es.memoShop.value='x'.repeat(101);
   await h.es.btnCartCustom.click();assert.equal(h.es.memoRetry.hidden,false);assert.deepEqual(h.api.state.cart.map(x=>x.id),ids);
   assert.equal(h.storage.get(key),raw);h.context.localStorage.setItem=original;await h.es.memoRetry.click();
   assert.equal(h.es.memoRetry.hidden,true);assert.deepEqual(JSON.parse(h.storage.get(key)).items.map(x=>x.id),Array.from(ids));
 });
}
