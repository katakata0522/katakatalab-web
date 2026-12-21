const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const s=fs.readFileSync(path.join(__dirname,'../password-generator/script.js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../password-generator/index.html'),'utf8');
function section(a,b){const start=s.indexOf(a),end=s.indexOf(b,start);assert(start>=0&&end>start);return s.slice(start,end)}
class El{constructor(tag='div'){this.tag=tag;this.children=[];this.listeners={};this.attrs={};this.style={};this.classList={replace(){},add(){},remove(){}};this._text='';this.value='';this.hidden=false;this.disabled=false;}set textContent(t){this._text=t;this.children=[]}get textContent(){return this._text+this.children.map(n=>n.textContent||'').join('')}replaceChildren(...n){this._text='';this.children=n}appendChild(n){this.children.push(n);return n}addEventListener(k,f){this.listeners[k]=f}setAttribute(k,v){this.attrs[k]=v}querySelectorAll(){return[]}focus(){}}
function renderContext(pin=false){let copied='';const context={logic:{checkStrength:()=>65,getStrengthLabel:()=>({class:'ok',emoji:'',label:'標準'}),lastGeneratedPoolSize:54},resultList:new El(),copyAllBtn:new El(),visibilityAllBtn:new El(),isPinMode:pin,resultsHidden:false,currentPasswords:['Dummy-A7!'],document:{createElement:t=>new El(t)},createHighlightedPassword:p=>{const el=new El();el.textContent=p;return el},getStrengthClass:()=> 'strength-medium',copyTextWithPrivacy:async p=>{copied=p;return true},setTimeout:()=>{},isEnterOrSpace:e=>e.key==='Enter'};vm.runInNewContext(section('    function renderResults(','    const visibilityAllBtn'),context);return{c:context,copied:()=>copied}}
test('render hides/reveals exact text without changing copy payload',async()=>{const {c,copied}=renderContext();c.renderResults(c.currentPasswords);const item=c.resultList.children[0],target=item.children[0],toggle=item.children[1],copy=item.children[2];assert(target.textContent.includes('Dummy-A7!'));toggle.listeners.click();assert(!target.textContent.includes('Dummy-A7!'));assert.equal(toggle.textContent,'表示');await copy.listeners.click({stopPropagation(){}});assert.equal(copied(),'Dummy-A7!');assert(!target.textContent.includes('Dummy-A7!'));toggle.listeners.click();assert(target.textContent.includes('Dummy-A7!'));assert.equal(toggle.textContent,'隠す')});
test('all-hidden mode persists on regeneration; PIN omits password strength meter',()=>{for(const pin of [false,true]){const {c}=renderContext(pin);c.resultsHidden=true;c.renderResults(['Numeric-2345']);const target=c.resultList.children[0].children[0];assert(!target.textContent.includes('Numeric-2345'));assert.equal(target.children.filter(x=>x.tag==='progress').length,pin?0:1)}});
test('purpose follows actual numeric-only settings including URL and manual changes',()=>{const note=new El();const inputs={length:{value:'16'},count:{value:'5'},useLower:{checked:true},useUpper:{checked:true},useNumber:{checked:true},useSymbol:{checked:false},customSymbols:{value:''},excludeAmbiguous:{checked:true}};const c={inputs,$:()=>note,isPinMode:false,currentPasswords:[],logic:{generate:opts=>[JSON.stringify(opts)]},clampLength:x=>x,clampCount:x=>x,normalizeCustomSymbols:x=>x,renderResults(){},addToHistory(){},showToast(){},console};vm.runInNewContext(section('    function generate()','    // ===== レンダリング'),c);c.generate();assert(!c.isPinMode);inputs.useLower.checked=false;inputs.useUpper.checked=false;c.generate();assert(c.isPinMode);assert(note.textContent.includes('数字PIN'));inputs.useLower.checked=true;c.generate();assert(!c.isPinMode);assert(note.textContent.startsWith('パスワード'))});
test('UI has no crack-time estimate and retains range/default settings and split presets',()=>{assert(!s.includes('estimateCrackTime('));assert(!html.includes('check-time'));assert(!html.includes('1秒10億回'));assert.match(html,/パスワード用プリセット/);assert.match(html,/数字PIN（暗証番号）/);assert.match(html,/id="length" min="4" max="64" value="16"/);assert.match(s,/length: 16, count: 5/);assert.match(html,/コピーした内容は別に残ります/)});
test('late vault clipboard completion cannot show success, timer or error after lock',async()=>{for(const failed of [false,true]){let finish,toasts=0,scheduled=0;const c={navigator:{clipboard:{writeText:()=>new Promise((resolve,reject)=>{finish=()=>failed?reject(Error('denied')):resolve()})}},fallbackCopyText:()=>true,showToast:()=>toasts++,inputs:{},scheduleClipboardAutoClear:()=>scheduled++};vm.runInNewContext(section('    async function copyTextWithPrivacy(','    function fallbackCopyText'),c);let active=true;const work=c.copyTextWithPrivacy('dummy','success',null,()=>active);active=false;finish();assert.equal(await work,false);assert.equal(toasts,0);assert.equal(scheduled,0)}});
test('approved generator-only UI has no import, setup or mutation controls',()=>{
 for(const call of ['setup','addEntry','updateEntry','deleteEntry','destroy','importEncrypted']) assert(!s.includes(`vault.${call}(`),call);
 for(const id of ['vault-import-input','vault-import-form','vault-form','vault-add-btn','vault-destroy-btn','vault-reset-corrupt-btn']) assert(!html.includes(`id="${id}"`),id);
 assert.match(html,/support\.google\.com\/accounts\/answer\/6208650/);
 assert.match(html,/data-tab="vault" hidden/);
 assert.match(html,/Google パスワード マネージャーへそのまま読み込む形式ではありません/);
});
test('fallback copy rejection removes and clears temporary plaintext textarea',()=>{let removed=false;const temp={style:{},setAttribute(){},select(){},remove(){removed=true}};const c={document:{createElement:()=>temp,body:{appendChild(){}},execCommand(){throw Error('denied')}}};vm.runInNewContext(section('    function fallbackCopyText(','    function scheduleClipboardAutoClear'),c);assert.equal(c.fallbackCopyText('dummy-secret'),false);assert.equal(temp.value,'');assert(removed)});

test('empty character set disables result actions until a candidate is available', () => {
    const { c } = renderContext();
    c.renderResults([]);
    assert.equal(c.copyAllBtn.disabled, true);
    assert.equal(c.visibilityAllBtn.disabled, true);
    c.renderResults(c.currentPasswords);
    assert.equal(c.copyAllBtn.disabled, false);
    assert.equal(c.visibilityAllBtn.disabled, false);
});


function clipboardTimerHarness() {
    let nextId=0, value='dummy', pendingRead=null, defer=false, clears=0, removed=0;
    const timers=new Map();
    const inputs={autoClearClipboard:{checked:true},clipboardClearSeconds:{value:'5',disabled:false}};
    const c={inputs,DEFAULTS:{clipboardClearSeconds:30},clampClipboardClearSeconds:x=>x,
        navigator:{clipboard:{readText:()=>defer?new Promise(resolve=>{const snapshot=value;pendingRead=()=>resolve(snapshot)}):Promise.resolve(value),
            writeText:async text=>{value=text;if(text==='')clears++}}},
        document:{querySelectorAll:()=>[{remove:()=>removed++}]},showToast(){},
        setTimeout(fn){const id=++nextId;timers.set(id,fn);return id},clearTimeout(id){timers.delete(id)}};
    vm.runInNewContext('let clipboardClearTimer=null;let clipboardClearGeneration=0;'+
        section('    function updateClipboardOptionState()', '    function setHistoryEnabled')+
        section('    function cancelClipboardAutoClear()', '    // ===== Toast ====='),c);
    return {c,inputs,timers,clears:()=>clears,removed:()=>removed,value:()=>value,
        setValue:v=>value=v,setDefer:v=>defer=v,resolveRead:()=>pendingRead(),
        fire:()=>{const [id,fn]=timers.entries().next().value;timers.delete(id);return fn()}};
}

test('turning off auto-clear cancels the scheduled timer and indicator, including off/on',()=>{
    const h=clipboardTimerHarness();
    h.c.scheduleClipboardAutoClear('dummy');
    h.inputs.autoClearClipboard.checked=false;h.c.updateClipboardOptionState();
    assert.equal(h.timers.size,0);assert.equal(h.removed(),1);assert.equal(h.inputs.clipboardClearSeconds.disabled,true);
    h.inputs.autoClearClipboard.checked=true;h.c.updateClipboardOptionState();
    assert.equal(h.timers.size,0);assert.equal(h.clears(),0);assert.equal(h.value(),'dummy');
});

test('pending clipboard reads cannot clear after disable or a newer copy',async()=>{
    for(const mode of ['off','new-copy']){
        const h=clipboardTimerHarness();h.setDefer(true);h.c.scheduleClipboardAutoClear('dummy');
        const pending=h.fire();
        if(mode==='off'){h.inputs.autoClearClipboard.checked=false;h.c.updateClipboardOptionState();}
        else h.c.scheduleClipboardAutoClear('dummy');
        h.resolveRead();await pending;
        assert.equal(h.value(),'dummy');assert.equal(h.clears(),0);
        if(mode==='new-copy'){h.setDefer(false);await h.fire();assert.equal(h.clears(),1)}
    }
});

test('auto-clear still clears matching text and leaves a different clipboard value alone',async()=>{
    const h=clipboardTimerHarness();h.c.scheduleClipboardAutoClear('dummy');await h.fire();assert.equal(h.clears(),1);
    h.setValue('other');h.c.scheduleClipboardAutoClear('dummy');await h.fire();assert.equal(h.value(),'other');assert.equal(h.clears(),1);
});
