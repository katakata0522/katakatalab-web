'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function runSourceCases(source) {
    const anchor = '        // 内部状態へのアクセス（テスト用）';
    if (source.split(anchor).length!==2) throw Error('test anchor mismatch');
    const instrument = source.replace(anchor, `        // 保存経路だけを露出する検査用フック。製品差分には含めない。
        __autosaveTest: {
            load: loadAutosaveFromStorage,
            save: saveAutosaveImmediately,
            schedule: saveAutosaveToStorage,
            setTempo: updateTempo,
            initialSnapshot: () => { lastAutosaveSnapshot = JSON.stringify(currentAutosaveProject()); },
            setErrorToast: (el) => { domCache.errorToast = el; },
            setGuardElements: (label, notice) => {
                domCache.autosaveStatusLabel = label;
                domCache.autosaveDefaultLabel = label.textContent;
                domCache.autosaveGuardNotice = notice;
            }
        },
` + anchor);
    const V2='rhythmlab_autosave_project_v2', LEGACY='rhythmlab_autosave_grid', other='rhythmlab_user_projects_v2';
    const empty=Object.fromEntries(['hihat','clap','snare','tom','kick'].map(k=>[k,Array(16).fill(0)]));
    const raw=JSON.stringify({schemaVersion:2,tempo:181,pattern:empty,updatedAt:42});
    const legacy=JSON.stringify(empty);
    function make(seed={}, failedRead=[]) {
        const values=new Map(Object.entries(seed)), denied=new Set(failedRead), writes=[], notices=[];
        let writeDenied=false;
        const storage={
            getItem(k){if(denied.has(k))throw Error('synthetic get denied');return values.has(k)?values.get(k):null},
            setItem(k,v){if(writeDenied)throw Error('synthetic set denied');writes.push(k);values.set(k,String(v))},
            removeItem(k){values.delete(k)}
        };
        let pending=new Map(),timer=0;
        const api=new Function('localStorage','console','setTimeout','clearTimeout','document','module',instrument+'\nreturn RhythmLab;')(
            storage,{error(){},warn(){},log(){}},fn=>{pending.set(++timer,fn);return timer},id=>pending.delete(id),undefined,undefined).__autosaveTest;
        const msg={textContent:''}, label={textContent:'マイルーム (自動保存)'};
        const notice={textContent:'',hidden:true,classList:{remove(k){if(k==='hidden')notice.hidden=false},add(k){if(k==='hidden')notice.hidden=true}}};
        api.setErrorToast({querySelector(){return msg},classList:{remove(k){if(k==='hidden')notices.push(msg.textContent)},add(){}}});
        api.setGuardElements(label,notice);
        const start=()=>{let ok=api.load();if(!ok)api.initialSnapshot();return ok};
        const edit=(bpm=144)=>{api.setTempo(bpm);api.schedule();return api.save()};
        return {api,storage,start,edit,values,denied,writes,notices,label,notice,failWrite(v){writeDenied=v},flush(){const copy=[...pending.values()];pending.clear();copy.forEach(fn=>fn())}};
    }
    const tests=[
        ['初回v2読取拒否→編集',()=>{let x=make({[V2]:raw},[V2]);x.start();return x.edit()===false&&x.values.get(V2)===raw&&x.notices.length===2&&x.notices.every(n=>n==='自動保存を止めています。')}],
        ['初回v2拒否→回復→既存保持',()=>{let x=make({[V2]:raw},[V2]);x.start();x.denied.clear();return x.edit()===false&&x.values.get(V2)===raw}],
        ['初回旧キー拒否→回復→旧記録保持',()=>{let x=make({[LEGACY]:legacy},[LEGACY]);x.start();x.denied.clear();return x.edit()===false&&!x.values.has(V2)&&x.values.get(LEGACY)===legacy}],
        ['初回拒否したが保存先空→回復して保存',()=>{let x=make({},[V2]);x.start();x.denied.clear();return x.edit()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['初回拒否→空→書込拒否→別タブ保存→再試行',()=>{let x=make({},[V2]);x.start();x.denied.clear();x.failWrite(true);if(x.edit()!==false)return false;x.failWrite(false);x.values.set(V2,raw);return x.api.save()===false&&x.values.get(V2)===raw}],
        ['初回拒否→空→書込拒否→再試行成功',()=>{let x=make({},[V2]);x.start();x.denied.clear();x.failWrite(true);if(x.edit()!==false)return false;x.failWrite(false);return x.api.save()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['初回拒否→何もせず離脱',()=>{let x=make({[V2]:raw},[V2]);x.start();return x.api.save()===true&&x.values.get(V2)===raw&&x.writes.length===0}],
        ['正常既存読取→無操作',()=>{let x=make({[V2]:raw});return x.start()&&x.api.save()&&x.values.get(V2)===raw&&x.writes.length===0}],
        ['正常既存読取→編集',()=>{let x=make({[V2]:raw});return x.start()&&x.edit()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['正常旧記録移行',()=>{let x=make({[LEGACY]:legacy});return x.start()&&x.values.has(V2)&&!x.values.has(LEGACY)&&JSON.parse(x.values.get(V2)).tempo===120}],
        ['初回データなし→新規保存',()=>{let x=make();x.start();return x.edit()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['読取成功・壊れたJSON→従来の再作成',()=>{let x=make({[V2]:'broken'});x.start();return x.edit()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['別キーは不変',()=>{let x=make({[V2]:raw,[other]:'fixture'},[V2]);x.start();x.edit();return x.values.get(other)==='fixture'&&x.writes.every(k=>k===V2)}],
        ['通常の書込拒否→再試行',()=>{let x=make();x.start();x.failWrite(true);if(x.edit()!==false)return false;x.failWrite(false);return x.api.save()===true&&JSON.parse(x.values.get(V2)).tempo===144}],
        ['初回拒否→デバウンス発火→旧データ保持',()=>{let x=make({[V2]:raw},[V2]);x.start();x.api.setTempo(144);x.api.schedule();x.flush();return x.values.get(V2)===raw&&x.writes.length===0}],
        ['初回拒否→再読込で復旧→編集可',()=>{let x=make({[V2]:raw},[V2]);x.start();x.edit();let y=make({[V2]:x.values.get(V2)});return y.start()&&y.edit(155)===true&&JSON.parse(y.values.get(V2)).tempo===155}],
        ['初回拒否で読み上げ説明を表示し、保存先の空確認と書込成功で通常表示へ戻る',()=>{let x=make({},[V2]);x.start();if(x.notice.hidden||x.label.textContent!=='マイルーム（自動保存停止中）'||x.notice.textContent!=='前のリズムは上書きしていません。今のリズムを残すには、なまえを入れて「保存」を試してください。')return false;x.denied.clear();return x.edit()&&x.notice.hidden&&x.notice.textContent===''&&x.label.textContent==='マイルーム (自動保存)'}],
        ['一般的な書込失敗は既存エラーを維持し、読込拒否の説明を出さない',()=>{let x=make();x.start();x.failWrite(true);return x.edit()===false&&x.notice.hidden&&x.label.textContent==='マイルーム (自動保存)'&&x.notices.at(-1)==='保存できませんでした。ブラウザの保存容量や設定を確認してください。'}]
    ];
    return tests.map(([name,fn])=>{try{return {name,pass:fn()===true}}catch(e){return {name,pass:false,error:String(e)}}});
}

const source = fs.readFileSync(path.resolve(__dirname, '..', 'script.js'), 'utf8');
for (const result of runSourceCases(source)) {
    test('自動保存: ' + result.name, () => assert.equal(result.pass, true, result.error || result.name));
}
