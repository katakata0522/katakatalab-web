const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{element}=require('./helpers/tool-controller.cjs');
const source=fs.readFileSync(__dirname+'/../lab-tools/kids-smile-land/app.js','utf8');
function extract(name){const a=source.indexOf('    function '+name+'(');assert(a>=0,name);const z=source.indexOf('\n    }',a)+6;return source.slice(a,z)}
function sound({mobile=false,inGame=false}={}){const es={},timers=new Map();let timerId=0,contexts=0,stops=0,cancels=0;const events={};class Audio{constructor(){contexts++;this.state='running';this.destination={};this.currentTime=0}createGain(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}createOscillator(){return {stop(){stops++},disconnect(){},start(){},connect(){},frequency:{setValueAtTime(){},exponentialRampToValueAtTime(){}}}}};const c={window:{addEventListener:(k,f)=>events[k]=f,AudioContext:Audio,speechSynthesis:{cancel(){cancels++}}},navigator:{},document:{addEventListener:(k,f)=>events[k]=f,getElementById:id=>es[id]??=element(id)},setTimeout(fn){const id=++timerId;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id),console,showToast(){}};c.document.body=element('body');c.document.activeElement=null;
 if(inGame)c.document.body.classList.add('in-game');
 c.window.matchMedia=query=>({matches:mobile&&query==='(max-width: 640px)'});
 const options=c.document.getElementById('sound-options'),button=c.document.getElementById('btn-sound'),enable=c.document.getElementById('btn-enable-sound'),summary=element('sound-summary');
 options.append(enable,summary);
 options.contains=node=>node===options||options.children.includes(node);
 options.querySelector=selector=>selector==='summary'?summary:null;
 for(const node of [button,enable,summary])node.focus=()=>{c.document.activeElement=node};
 vm.createContext(c);vm.runInContext(`let soundEnabled=false,soundEpoch=0,audioOutput=null,audioCtx,audioNotSupported=false,soundHoldTimer=null,suppressSoundClick=false,rewardPointerToken=null,pendingNextActivity=null;const activeSoundNodes=new Set();`+['createSoundOscillator','syncSoundControl','enableSound','stopSound','bindSoundControls','initAudio'].map(extract).join('\n')+';bindSoundControls();globalThis.api={enableSound,stopSound,initAudio,createSoundOscillator,getEnabled:()=>soundEnabled,getEpoch:()=>soundEpoch,getOutput:()=>audioOutput};',c);return {c,es,timers,events,get contexts(){return contexts},get stops(){return stops},get cancels(){return cancels}}}
test('fresh session remains muted even after ordinary app interaction; short press cannot enable',async()=>{const h=sound();h.c.api.initAudio();assert.equal(h.contexts,0);await h.es['btn-sound'].fire('pointerdown',{button:0});await h.es['btn-sound'].fire('pointerup');await h.es['btn-sound'].click();assert.equal(h.c.api.getEnabled(),false);assert(h.es['sound-options'].open);assert.equal(h.timers.size,0)});
test('non-timed explicit enable and one-click stop work; active nodes and speech are stopped',async()=>{const h=sound();await h.es['btn-enable-sound'].click();assert(h.c.api.getEnabled());assert.equal(h.contexts,1);h.c.api.createSoundOscillator();await h.es['btn-sound'].click();assert.equal(h.c.api.getEnabled(),false);assert.equal(h.c.api.getOutput().gain.value,0);assert.equal(h.stops,1);assert.equal(h.cancels,1);assert.equal(h.c.api.getEpoch(),1)});
test('long-press only arms; stationary in-button release enables, then next stop tap is never swallowed',async()=>{
 const h=sound(),button=h.es['btn-sound'];const e={button:0,pointerId:1,clientX:10,clientY:10};
 await button.fire('pointerdown',e);for(const fn of [...h.timers.values()])fn();assert(!h.c.api.getEnabled());await button.fire('pointerup',e);assert(h.c.api.getEnabled());await button.fire('click',{detail:1,pointerId:1});assert(h.c.api.getEnabled());await button.fire('pointerdown',e);await button.fire('pointerup',e);await button.fire('click',{detail:1});assert(!h.c.api.getEnabled());
});
test('hold drag, multitouch, lost capture, blur, visibility, pagehide and cancellation never enable',async()=>{
 for(const action of ['move','second','pointercancel','pointerleave','lostpointercapture','blur','visibilitychange','pagehide']){
  const h=sound(),button=h.es['btn-sound'],e={button:0,pointerId:1,clientX:10,clientY:10};await button.fire('pointerdown',e);const old=[...h.timers.values()][0];
  if(action==='move')await button.fire('pointermove',{...e,clientX:30});else if(action==='second')h.events.pointerdown({...e,pointerId:2});else if(action==='visibilitychange'){h.c.document.hidden=true;h.events.visibilitychange()}else if(['blur','pagehide'].includes(action))h.events[action]();else await button.fire(action,e);
  old();await button.fire('pointerup',e);assert(!h.c.api.getEnabled(),action);assert.equal(h.contexts,0,action);
 }
});
test('cancel after ready but before release does not enable or consume future stop tap',async()=>{const h=sound(),b=h.es['btn-sound'],e={pointerId:1,clientX:10,clientY:10,button:0};await b.fire('pointerdown',e);for(const fn of [...h.timers.values()])fn();await b.fire('pointercancel',e);await h.es['btn-enable-sound'].click();await b.fire('click',{detail:0});assert(!h.c.api.getEnabled())});
test('closing audio options after explicit enable restores focus only from inside the options',async()=>{
 const h=sound(); const {c,es}=h;
 await es['btn-sound'].click();
 assert.equal(c.document.activeElement,es['btn-enable-sound']);
 await es['btn-enable-sound'].click();
 assert.equal(es['sound-options'].open,false);
 assert.equal(c.document.activeElement,es['btn-sound']);
 const elsewhere=element('unrelated');c.document.activeElement=elsewhere;
 await es['btn-enable-sound'].click();
 assert.equal(c.document.activeElement,elsewhere);
});
test('summary closure on narrow game screens returns focus to the visible sound control',async()=>{
 for(const [mobile,inGame] of [[true,true],[false,true],[true,false]]){
  const {c,es}=sound({mobile,inGame}),options=es['sound-options'];
  await es['btn-sound'].click();
  const summary=options.querySelector('summary');summary.focus();
  let prevented=false; await summary.fire('click',{preventDefault(){prevented=true}});
  assert.equal(prevented,mobile&&inGame);
  assert.equal(c.document.activeElement,mobile&&inGame?es['btn-sound']:summary);
  assert.equal(options.open,!(mobile&&inGame));
 }
});
test('reward does not advance with answer release; explicit new pointer or keyboard action advances once',()=>{const es={},c={document:{addEventListener:(k,f)=>events[k]=f,getElementById:id=>es[id]??=element(id)},Date:{now:()=>1000},updateNavigator(){},clearTimeout(){},advance:()=>{c.advanced++},advanced:0};vm.createContext(c);vm.runInContext(`let pendingNextActivity=null,rewardPointerToken=null,currentTab='count',activityGeneration=1,lastActionTime=0;const activityTimers=new Set();`+['setManualNext','closeStickerModal','cancelActivityTimers'].map(extract).join('\n')+`;setManualNext(advance);closeStickerModal({detail:1});`,c);assert.equal(c.advanced,0);vm.runInContext('rewardPointerToken=pendingNextActivity;closeStickerModal({detail:1});closeStickerModal({detail:1});',c);assert.equal(c.advanced,1);vm.runInContext('setManualNext(advance);cancelActivityTimers();closeStickerModal({detail:0});',c);assert.equal(c.advanced,1);vm.runInContext('setManualNext(advance);closeStickerModal({detail:0});',c);assert.equal(c.advanced,2)});
test('obsolete quiz/count buttons cannot award after a new round or leaving activity',()=>{for(const tab of ['count','quiz']){let rewards=0;const c={Date:{now:()=>1000},recordCorrect(){},grantRewardSticker(){rewards++},setManualNext(){},startCountQuiz(){},startQuizGame(){},updateNavigator(){},synthSound(){}};vm.createContext(c);const isCount=tab==='count';const name=isCount?'handleCountAnswer':'handleQuizAnswer';vm.runInContext(`let currentTab='${tab}',countRoundGeneration=2,quizRoundGeneration=2,countAnswered=false,quizAnswered=false,currentCountAnswer=1,currentQuizAnswer=1,lastActionTime=0;`+extract(name)+`;${name}(1,1);currentTab='home';${name}(1,2);`,c);assert.equal(rewards,0)}});
test('home starts with three recommendations and all seven remain under optional details; celebration is finite',()=>{const html=fs.readFileSync(__dirname+'/../lab-tools/kids-smile-land/index.html','utf8'),css=fs.readFileSync(__dirname+'/../lab-tools/kids-smile-land/style.css','utf8');const recommended=html.slice(html.indexOf('id="recommended-games"'),html.indexOf('<details id="all-games"'));assert.equal((recommended.match(/data-tab-target=/g)||[]).length,3);const all=html.slice(html.indexOf('<details id="all-games"'),html.indexOf('</details>',html.indexOf('<details id="all-games"')));assert.equal((all.match(/data-tab-target=/g)||[]).length,7);assert(!html.match(/id="get-sticker-emoji"[^>]*animate-pulse/));assert.match(css,/reward-once .65s ease-out 1/);assert.match(css,/prefers-reduced-motion/);assert(!source.includes('scheduleActivity(startCountQuiz'));assert(!source.includes('scheduleActivity(startQuizGame'))});
