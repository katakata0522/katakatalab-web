
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../analytics.js'),'utf8');
const contract=JSON.parse(fs.readFileSync(path.join(__dirname,'../docs/analytics-event-contract.json'),'utf8')).events.tool_outcome;
const domain='https://katakatalab.com';
const omittedEnglish=new Set(['screenshot-crop','doujin-calc']);
function load(pagePath,{origin=domain,queue,brokenQueue=false}={}){
 const records=[];
 const w={location:{origin,pathname:pagePath,href:origin+pagePath+'?input=SYNTHETIC_PRIVATE#secret'},dataLayer:[],gtag:(...args)=>records.push(args),innerHeight:800,addEventListener(){}};
 if(queue!==undefined)w.__katakataPendingToolOutcomes=queue;
 if(brokenQueue)Object.defineProperty(w,'__katakataPendingToolOutcomes',{get(){throw new Error('broken queue')}});
 const doc={referrer:domain+'/test/SYNTHETIC_PRIVATE?x=SYNTHETIC_PRIVATE',readyState:'loading',querySelector:()=>null,createElement:()=>({setAttribute(){}}),head:{appendChild(){}},addEventListener(){}};
 vm.runInNewContext(source,{window:w,document:doc,URL});
 return {w,records,outcomes:()=>records.filter(x=>x[0]==='event'&&x[1]==='tool_outcome').map(x=>JSON.parse(JSON.stringify(x[2])))};
}
for(const [tool,actions] of Object.entries(contract.allowed_actions)){
 test(tool+' only emits fixed successful action ids and canonical page metadata',()=>{
  for(const suffix of ['','/','/index.html','/en','/en/','/en/index.html']){
   const {w,records,outcomes}=load('/'+tool+suffix);
   for(const action of actions){w.KatakataAnalytics.trackToolOutcome(action);w.KatakataAnalytics.trackToolOutcome(action)}
   w.KatakataAnalytics.trackToolOutcome('SYNTHETIC_PRIVATE');
   const english=suffix.startsWith('/en');
   if(english&&omittedEnglish.has(tool)){assert.equal(outcomes().length,0);continue}
   assert.deepEqual(outcomes().map(x=>x.action_id),actions);
   for(const event of outcomes()){
    assert.equal(event.page_location,domain+'/'+tool+(english?'/en/':'/'));
    assert.equal(event.page_referrer,'');
    assert.equal(event.tool_id,tool);
    assert.ok(event.content_group);
    assert.ok(!JSON.stringify(event).includes('SYNTHETIC_PRIVATE'));
   }
   w.KatakataAnalytics.trackToolAction('legacy_test');
   assert.ok(records.some(x=>x[1]==='tool_action'&&x[2].action_id==='legacy_test'));
  }
 });
 test(tool+' drains bounded pending actions and rejects invalid routes',()=>{
  const action=actions[0],next=actions[1];
  const queue=[action,action,'SYNTHETIC_PRIVATE',...Array(13).fill(null),next];
  const {w,outcomes}=load('/'+tool+'/',{queue});
  assert.deepEqual(outcomes().map(x=>x.action_id),[action]);
  assert.equal(w.__katakataPendingToolOutcomes,undefined);
  w.KatakataAnalytics.trackToolOutcome(next);assert.deepEqual(outcomes().map(x=>x.action_id),[action,next]);
  for(const {pathname,origin} of [{pathname:'/'+tool+'/guide.html',origin:domain},{pathname:'/'+tool+'/',origin:'http://localhost'}]){
   const x=load(pathname,{origin,queue:[action]});x.w.KatakataAnalytics.trackToolOutcome(action);assert.equal(x.outcomes().length,0)
  }
  const broken=load('/'+tool+'/',{brokenQueue:true});broken.w.KatakataAnalytics.trackToolOutcome(action);assert.equal(broken.outcomes().length,1);
 });
}
test('education remains tracking-free even if loader is present',()=>{
 for(const pathname of ['/pikalab/','/PikaLab/space/','/lab-tools/kids-smile-land/','/usagi-app/','/kirarin-play-park/','/pikalab-story.html','/%70ikalab/']){
  const {w,records}=load(pathname,{queue:['copy_css']});assert.equal(w.KatakataAnalytics,undefined);assert.equal(records.length,0);
 }
});
