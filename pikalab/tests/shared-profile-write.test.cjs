const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { randomUUID } = require('node:crypto');
const { setup } = require('./helpers/homepage-runtime.cjs');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const helper = read('js/shared-profile-write.js'), edu = read('eduplay/common.js');
const fSource = read('fraction_lab/script.js');
const fraction = fSource.slice(fSource.indexOf('let userSettings ='), fSource.indexOf('function applySettings()')) + '\nfunction applySettings(){}';
const space = read('space_lab/state.js').replace(/^import .*?;\n/gm, '').replace(/export /g, '');
const CURRENT='pikalab_profile_v1', LEGACY='wonder_school_profile_v2', PREFIX='pikalab_visit_pending_v1:';
const initial = () => ({ name:'QA', textSize:'normal', darkMode:false, reduceMotion:false, isMuted:false, volumeDb:-20,
    badges:['color-lab'], playCounts:{'color-lab':2}, loginCount:1, future:{keep:1}, visitEpochV1:randomUUID() });
function fixture(profile = initial(), legacy = null) {
    const data = new Map();
    if (profile !== null) data.set(CURRENT,JSON.stringify(profile));
    if (legacy !== null) data.set(LEGACY,JSON.stringify(legacy));
    const queue=[], events=[];
    let held=false, reject=false, denyRead=false, denyWrite=false, denyRemove=false, denyJournal=false;
    const locks={ request(name, options, work) {
        assert.equal(name,'pikalab-profile-v1'); assert.equal(options.mode,'exclusive');
        if (reject) return Promise.reject(new Error('lock denied'));
        return new Promise((resolve,reject)=>queue.push({work,resolve,reject}));
    }};
    const storage = {
        getItem(k){ if (denyRead) throw Error('read denied'); return data.get(k)??null; },
        setItem(k,v){
            if (k===CURRENT || k===LEGACY) {
                assert(held,'canonical writes must be under shared lock');
                if (denyWrite) throw Error('write denied');
            }
            if (k.startsWith(PREFIX) && denyJournal) throw Error('journal denied');
            events.push(['set',k]);data.set(k,v);
        },
        removeItem(k){ if(denyRemove && k.startsWith(PREFIX)) throw Error('cleanup denied');events.push(['remove',k]);data.delete(k); },
        key:i=>[...data.keys()][i]??null,get length(){return data.size}
    };
    function step() { const job=queue.shift(); if(!job) return false; assert(!held);held=true;try {job.resolve(job.work());}catch(e){job.reject(e)}finally{held=false}return true; }
    async function drain(){ while(step()) await Promise.resolve(); await Promise.resolve(); }
    const current=()=>JSON.parse(data.get(CURRENT)??'null');
    function child(source, withHelper=true){
        const scope={localStorage:storage,navigator:{locks},crypto:{randomUUID},console:{log(){},warn(){},error(){}},setTimeout(){},CONFIG:{STORAGE_KEY_BGM_MUTED:'space-mute'}};
        scope.window=scope;vm.createContext(scope);if(withHelper)vm.runInContext(helper,scope);if(source)vm.runInContext(source,scope);
        return { run:s=>vm.runInContext(s,scope), api:scope.PikaProfileWriter };
    }
    return {data,events,locks,storage,queue,step,drain,current,child, reject:v=>reject=v, denyRead:v=>denyRead=v,
        denyWrite:v=>denyWrite=v,denyRemove:v=>denyRemove=v,denyJournal:v=>denyJournal=v };
}
async function startTop(f) { const top=setup({storage:f.storage,locks:f.locks});assert(top.loadProfile());await f.drain();await top.waitForProfileReady();return top; }
function topChanges(top) { top.userProfile.textSize='large';top.userProfile.loginCount=7;top.saveProfile(); }
const cases=[
    ['EduPlay sound',edu,'saveEduSoundSettings(localStorage,false,0.2)',p=>assert.equal(p.isMuted,true)],
    ['EduPlay badge',edu,'EduUtils.awardEduplayBadge()',p=>assert.ok(p.badges.includes('eduplay'))],
    ['Fraction setting',fraction,'userSettings.darkMode=true;saveSettings("darkMode")',p=>assert.equal(p.darkMode,true)],
    ['Space mute',space,'State.isMuted=true;State.saveMute()',p=>assert.equal(p.isMuted,true)]
];
for(const [name,src,action,check] of cases) for(const order of ['TOP first','child first']){
    test(name+' + actual TOP '+order+' preserve both updates and unrelated fields',async()=>{
        const f=fixture(),top=await startTop(f),child=f.child(src);
        let pending;
        if(order==='TOP first'){topChanges(top);pending=child.run(action);}
        else {pending=child.run(action);topChanges(top);}
        assert(f.queue.length>=2,'both operations wait on the same lock');
        await f.drain();await pending;await top.waitForProfileReady();
        const saved=f.current();check(saved);assert.equal(saved.textSize,'large');assert.equal(saved.loginCount,7);
        assert.deepEqual(saved.future,{keep:1});assert.deepEqual(saved.playCounts,{'color-lab':2});
        assert.equal([...f.data.keys()].filter(k=>k.startsWith(PREFIX)).length,0);
        const fresh=await startTop(f);assert.equal(fresh.userProfile.textSize,'large');
    });
}
test('two quick settings in same child are applied in intent order; independent fields and unknown fields preserved',async()=>{
    const f=fixture(),a=f.child(),b=f.child();
    const x=a.api.write(f.storage,{fields:{isMuted:true}});
    const y=a.api.write(f.storage,{fields:{isMuted:false}});
    const z=b.api.write(f.storage,{fields:{darkMode:true}});
    await f.drain();assert((await x).saved);assert((await y).saved);assert((await z).saved);
    assert.equal(f.current().isMuted,false);assert.equal(f.current().darkMode,true);assert.deepEqual(f.current().future,{keep:1});
});
test('queued child op processed by actual TOP before its turn is not replayed after later field intent',async()=>{
    const f=fixture(),top=await startTop(f),child=f.child();
    top.userProfile.textSize='large';top.saveProfile();
    const a=child.api.write(f.storage,{fields:{isMuted:true}});
    assert(f.step());await top.waitForProfileReady();assert.equal(f.current().isMuted,true);
    // Newer same-tab intent is durable before the old callback.
    const b=child.api.write(f.storage,{fields:{isMuted:false}});
    await f.drain();assert((await a).saved);assert((await b).saved);assert.equal(f.current().isMuted,false);
});
test('child badge journal can be recovered by TOP even if child callback never ran; no visit increment or duplicate award',async()=>{
    const f=fixture(),top=await startTop(f),child=f.child();
    top.userProfile.textSize='large';top.saveProfile();
    const a=child.api.write(f.storage,{badge:'eduplay'});
    const b=child.api.write(f.storage,{badge:'eduplay'});
    assert(f.step());await top.waitForProfileReady();assert.equal(f.current().badges.filter(x=>x==='eduplay').length,1);
    assert.deepEqual(f.current().playCounts,{'color-lab':2});
    await f.drain();assert((await a).saved);assert((await b).saved);assert.equal(f.current().badges.filter(x=>x==='eduplay').length,1);
});
test('child-only duplicate badges award exactly once; no visit-count change',async()=>{
    const f=fixture(),a=f.child(),b=f.child();
    const x=a.api.write(f.storage,{badge:'eduplay'}),y=b.api.write(f.storage,{badge:'eduplay'});
    await f.drain();assert.equal(Number((await x).awarded)+Number((await y).awarded),1);
    assert.deepEqual(f.current().playCounts,{'color-lab':2});assert.equal(f.current().badges.filter(x=>x==='eduplay').length,1);
});
test('child consumes pending field journals but leaves a genuine visit for TOP',async()=>{
    const f=fixture(),child=f.child();const epoch=f.current().visitEpochV1,id=randomUUID();
    const catalog=JSON.parse(read('js/app-data.json')).apps, app=catalog.find(a=>a.id&&a.url&&a.url!=='#');
    assert(app);const journal=PREFIX+epoch+':'+id;f.data.set(journal,JSON.stringify({id,order:Date.now(),kind:'visit',appId:app.id,appName:app.appName||app.id,url:app.url.trim(),missionDate:''}));
    const a=child.api.write(f.storage,{fields:{darkMode:true}});await f.drain();assert((await a).saved);
    assert(f.data.has(journal));const before=f.current().playCounts[app.id]||0;
    await startTop(f);assert.equal(f.current().playCounts[app.id],before+1);assert(!f.data.has(journal));
});
test('canonical replacement or clearing while waiting never revives prior profile or old journal',async()=>{
    for(const reset of ['replace','clear']){
        const f=fixture(),a=f.child(),old=f.current();
        const p=a.api.write(f.storage,{fields:{darkMode:true}});
        if(reset==='replace')f.data.set(CURRENT,JSON.stringify({...initial(),name:'New profile'}));else f.data.delete(CURRENT);
        await f.drain();assert.equal((await p).saved,false);
        assert.equal(f.data.has(LEGACY),false);
        assert.equal([...f.data.keys()].filter(k=>k.startsWith(PREFIX+old.visitEpochV1)).length,0);
        if(reset==='replace'){assert.equal(f.current().darkMode,false);assert.equal(f.current().name,'New profile');}else assert.equal(f.current(),null);
    }
});
test('read failure, corrupt current, malformed receipt, and journal denial never overwrite current or legacy',async()=>{
    for(const scenario of ['read','corrupt','receipt','journal']){
        const f=fixture(initial(),{name:'old',darkMode:false}),a=f.child();
        if(scenario==='read')f.denyRead(true);
        if(scenario==='corrupt')f.data.set(CURRENT,'{broken');
        if(scenario==='receipt')f.data.set(CURRENT,JSON.stringify({...f.current(),visitAppliedV1:['bad']}));
        if(scenario==='journal')f.denyJournal(true);
        const before=f.data.get(CURRENT),old=f.data.get(LEGACY),p=a.api.write(f.storage,{fields:{darkMode:true}});
        await f.drain();assert.equal((await p).saved,false);assert.equal(f.data.get(CURRENT),before);assert.equal(f.data.get(LEGACY),old);
    }
});
test('lock rejection does not write canonical directly; durable intent is recovered by TOP',async()=>{
    const f=fixture(),a=f.child();f.reject(true);
    const p=a.api.write(f.storage,{fields:{isMuted:true}});assert.equal((await p).saved,false);assert.equal(f.current().isMuted,false);
    f.reject(false);await startTop(f);assert.equal(f.current().isMuted,true);
});
test('failed canonical save keeps journal, actual TOP recovers fields after retry',async()=>{
    const f=fixture(),a=f.child();f.denyWrite(true);
    const p=a.api.write(f.storage,{fields:{isMuted:true}});await f.drain();assert.equal((await p).saved,false);assert.equal(f.current().isMuted,false);
    f.denyWrite(false);await startTop(f);assert.equal(f.current().isMuted,true);
});
test('failed journal removal does not replay already committed value over later intent',async()=>{
    const f=fixture(),a=f.child();f.denyRemove(true);
    const p=a.api.write(f.storage,{fields:{isMuted:true}});await f.drain();assert((await p).saved);assert.equal(f.current().isMuted,true);assert.equal(f.current().visitAppliedV1.length,1);
    f.denyRemove(false);const q=a.api.write(f.storage,{fields:{isMuted:false}});await f.drain();assert((await q).saved);assert.equal(f.current().isMuted,false);
    await startTop(f);assert.equal(f.current().isMuted,false);
});
test('legacy sequential behavior and missing-profile policy; queued migration cannot target another profile',async()=>{
    const f=fixture(null,{name:'legacy',isMuted:false,other:1}),a=f.child();
    const p=a.api.write(f.storage,{fields:{isMuted:true}});await f.drain();assert((await p).saved);assert.equal(JSON.parse(f.data.get(LEGACY)).isMuted,true);
    const q=a.api.write(f.storage,{fields:{darkMode:true}});f.data.set(CURRENT,JSON.stringify(initial()));await f.drain();assert.equal((await q).saved,false);assert.equal(f.current().darkMode,false);
    const m=fixture(null,null),b=m.child();assert.equal((await b.api.write(m.storage,{fields:{isMuted:true},createLegacy:false})).saved,false);assert.equal(m.data.size,0);
    const v=b.api.write(m.storage,{fields:{darkMode:true}});await m.drain();assert((await v).saved);assert.equal(JSON.parse(m.data.get(LEGACY)).darkMode,true);
});
test('no generation on current profile: establish witness under lock and keep rapid same-document intent',async()=>{
    const p=initial();delete p.visitEpochV1;const f=fixture(p),a=f.child();
    const x=a.api.write(f.storage,{fields:{isMuted:true}}),y=a.api.write(f.storage,{fields:{isMuted:false}});
    await f.drain();assert((await x).saved);assert((await y).saved);assert.equal(f.current().isMuted,false);assert.match(f.current().visitEpochV1,/^[\da-f-]{36}$/);
});
test('helper missing with native lock: child cannot fall back to unprotected canonical writes',async()=>{
    for(const [,src,action] of cases){const f=fixture(),c=f.child(src,false),before=f.data.get(CURRENT);await c.run(action);assert.equal(f.data.get(CURRENT),before);}
});
test('child field validation matches actual TOP contract for valid and ordinary invalid values',async()=>{
    const f=fixture(),a=f.child(),top=await startTop(f);
    const fields=['name','avatar','textSize','darkMode','reduceMotion','isMuted','volumeDb','unknown'];
    const values=[undefined,null,'',' ', 'QA','a'.repeat(41),'face','robot_2','normal','large',true,false,0,-20,-40,-41,1,NaN,Infinity,{},[],['face']];
    for(const k of fields)for(const v of values)assert.equal(a.api.validField(k,v),top.validFieldIntent(k,v),k+':'+String(v));
});
test('EduPlay actual mute toggle does not overwrite latest volume; local button state is immediate',async()=>{
    const f=fixture(),top=await startTop(f),a=f.child(edu);
    top.userProfile.volumeDb=-12;top.saveProfile();
    a.run('EduSound.toggle()');
    assert.equal(a.run('EduSound.isOn'),false);
    await f.drain();await top.waitForProfileReady();
    assert.equal(f.current().isMuted,true);assert.equal(f.current().volumeDb,-12);
    assert.equal(a.run('EduSound.isOn'),false);
});
test('Fraction actual rapid theme and motion actions preserve both choices and do not roll back UI',async()=>{
    const f=fixture(),c=f.child(fraction);
    const a=c.run('userSettings.darkMode=true;saveSettings("darkMode")');
    const b=c.run('userSettings.darkMode=false;saveSettings("darkMode")');
    const d=c.run('userSettings.reduceMotion=true;saveSettings("reduceMotion")');
    assert.equal(c.run('userSettings.darkMode'),false);assert.equal(c.run('userSettings.reduceMotion'),true);
    await f.drain();assert(await a);assert(await b);assert(await d);
    assert.equal(f.current().darkMode,false);assert.equal(f.current().reduceMotion,true);
    assert.equal(c.run('userSettings.darkMode'),false);assert.equal(c.run('userSettings.reduceMotion'),true);
});
test('Space local mute stays effective when localStorage property itself is inaccessible',()=>{
    const f=fixture(),c=f.child(space);
    c.run('Object.defineProperty(globalThis,"localStorage",{get(){throw Error("blocked")}})');
    assert.doesNotThrow(()=>c.run('State.isMuted=true;State.saveMute()'));
    assert.equal(c.run('State.isMuted'),true);assert.equal(f.current().isMuted,false);
});
test('already earned badge is a no-op without a redundant lock, journal, or canonical write',async()=>{
    const p=initial();p.badges.push('eduplay');const f=fixture(p),a=f.child();
    const result=await a.api.write(f.storage,{badge:'eduplay'});
    assert(result.saved);assert.equal(result.awarded,false);assert.equal(f.queue.length,0);assert.equal(f.events.length,0);
});
test('journal enumeration shift cannot omit the writer own durable intent',async()=>{
    const f=fixture(),a=f.child(),p=a.api.write(f.storage,{fields:{isMuted:true}});
    const realKey=f.storage.key;f.storage.key=i=>{const key=realKey(i);return key?.startsWith(PREFIX)?null:key;};
    await f.drain();assert((await p).saved);assert.equal(f.current().isMuted,true);assert.equal([...f.data.keys()].filter(k=>k.startsWith(PREFIX)).length,0);
});
