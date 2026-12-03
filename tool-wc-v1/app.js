/* UIの状態管理と端末保存。入力・出力を送信する通信処理は持たない。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const api = globalThis.WordChangerConversions;
  const groups = globalThis.WordChangerMethods;
  if (!api || !groups) {
    $('startupError').textContent = 'ツールのファイルを読み込めませんでした。通信を確認して再読み込みしてください。';
    return;
  }
  const prefix = 'jmn_v2_';
  const keys = {category:prefix+'mainCategory', sub:prefix+'subTab_', history:prefix+'inputHistory', remember:prefix+'rememberInput'};
  const read = (key, fallback = null) => {try{return localStorage.getItem(key) ?? fallback;}catch{return fallback;}};
  const write = (key, value) => {try{localStorage.setItem(key,value);return true;}catch{return false;}};
  const methods = new Map(Object.entries(groups).flatMap(([category, list])=>list.map(method=>[method.id,{...method,category}])));
  if (methods.size !== Object.keys(api.strategies).length || [...methods.keys()].some(id=>!Object.hasOwn(api.strategies,id))) {
    $('startupError').textContent = '変換方法を読み込めませんでした。再読み込みしてください。';
    return;
  }
  const input = $('inputText'), result = $('resultText');
  const savedCategory = read(keys.category);
  let category = Object.hasOwn(groups,savedCategory) ? savedCategory : 'practical';
  let methodId = null, output = null, undo = null, revision = 0, composing = false, copyPending = false, pastePending = false;
  const categoryButtons = new Map(Object.keys(groups).map(c=>[c,$('tab-'+c)]));
  const methodButtons = new Map();
  const compactMethods = window.matchMedia('(max-width:760px)');
  const methodToggle = $('methodToggle');
  const choices = $('methodChoices');
  function showChoices(open) {
    const expanded = compactMethods.matches && open;
    methodToggle.hidden = !compactMethods.matches;
    choices.hidden = compactMethods.matches && !expanded;
    methodToggle.setAttribute('aria-expanded', String(expanded));
    $('methodToggleAction').textContent = expanded ? '閉じる' : '変更';
  }
  methodToggle.addEventListener('click', () => showChoices(choices.hidden));
  choices.addEventListener('keydown', event => {
    if (event.key === 'Escape' && compactMethods.matches) {
      event.preventDefault();
      showChoices(false);
      methodToggle.focus({preventScroll:true});
    }
  });
  compactMethods.addEventListener('change', () => {
    const focusInChoices = choices.contains(document.activeElement);
    const focusOnToggle = document.activeElement === methodToggle;
    showChoices(false);
    if (focusInChoices && compactMethods.matches) methodToggle.focus({preventScroll:true});
    if (focusOnToggle && !compactMethods.matches) methodButtons.get(methodId)?.focus({preventScroll:true});
  });
  showChoices(false);
  const status = (message='', error=false)=>{$('operationStatus').textContent=message;$('operationStatus').classList.toggle('error',error);};
  function updateInput() {
    const count = input.value.length;
    const visible = count<=api.MAX_INPUT ? api.segments(input.value).length : count;
    $('charCounter').textContent = `${visible!==count?visible+'文字 · ':''}${count.toLocaleString('ja-JP')} / ${api.MAX_INPUT}`;
    const over = count > api.MAX_INPUT;
    $('charCounter').classList.toggle('over',over);
    input.setAttribute('aria-invalid',String(over));
    $('inputError').textContent=over?'2000文字以内で入力してください。原文は保持されています。':'';
    $('inputError').hidden=!over;
    $('clearInputBtn').disabled=!input.value;
    $('undoClearBtn').hidden=undo===null;
    $('convertBtn').disabled=over || composing;
  }
  function invalidate() {
    revision++; output=null; result.textContent=''; $('resultArea').hidden=true; $('copyBtn').textContent='コピー'; status();
  }
  function choose(id, {focus=false}={}) {
    const method = methods.get(id);
    if (!method) return;
    category=method.category;methodId=id;
    for (const [c,button] of categoryButtons) {
      const selected=c===category;
      button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
      $(c+'Panel').hidden=!selected;
    }
    for (const [value,button] of methodButtons) button.setAttribute('aria-pressed',String(value===id));
    $('exampleText').textContent=method.example;
    $('activeMethodName').textContent = method.label;
    $('methodNote').textContent=method.note??''; $('methodNote').hidden=!method.note;
    write(keys.category,category);write(keys.sub+category,id);
    invalidate();
    if(focus)methodButtons.get(id).focus();
  }
  function chooseCategory(c) {
    const list=groups[c];if(!list)return;
    const saved=read(keys.sub+c);choose(list.some(m=>m.id===saved)?saved:list[0].id);
  }
  for (const [c,list] of Object.entries(groups)) {
    const panel=$(c+'TabsContainer');
    for (const method of list) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.tabId = method.id;
      button.setAttribute('aria-pressed', 'false');
      const [from, to] = method.label.split('→');
      if (to) {
        const source = document.createElement('span');
        source.className = 'method-source';
        source.textContent = from;
        const target = document.createElement('strong');
        target.className = 'method-target';
        target.textContent = '→' + to;
        button.setAttribute('aria-label', method.label);
        button.append(source, target);
      } else {
        button.textContent = method.label;
      }
      button.addEventListener('click', () => {
        choose(method.id);
        if (compactMethods.matches) {
          showChoices(false);
          methodToggle.focus({preventScroll:true});
        }
      });
      panel.append(button);methodButtons.set(method.id,button);
    }
    categoryButtons.get(c).addEventListener('click',()=>chooseCategory(c));
    categoryButtons.get(c).addEventListener('keydown',event=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();const order=[...categoryButtons.keys()];const i=order.indexOf(c);
      const next=event.key==='Home'?order[0]:event.key==='End'?order.at(-1):order[(i+(event.key==='ArrowRight'?1:-1)+order.length)%order.length];
      chooseCategory(next);categoryButtons.get(next).focus();
    });
  }
  function historyValues() {
    try {const data=JSON.parse(read(keys.history,'[]'));return Array.isArray(data)?[...new Set(data.filter(v=>typeof v==='string'&&v.length>0&&v.length<=api.MAX_INPUT))].slice(0,3):[];}
    catch{return [];}
  }
  function updateHistory() {
    $('restoreInput').hidden=historyValues().length===0;
    // 読めない・壊れた保存内容でも削除操作を残す。
    $('rememberInput').checked=read(keys.remember)==='true';
  }
  function saveHistory(value) {
    // 他のタブで停止した場合にも新規保存しない。
    if(read(keys.remember)!=='true')return;
    const history=[value,...historyValues().filter(v=>v!==value)].slice(0,3);
    $('historyStatus').textContent=write(keys.history,JSON.stringify(history))?'この端末に入力を保存しました。':'保存できませんでした。';updateHistory();
  }
  $('rememberInput').addEventListener('change',()=>{
    const wanted=$('rememberInput').checked;
    $('historyStatus').textContent=write(keys.remember,String(wanted))?(wanted?'次の変換から保存します。':'新しい保存を停止しました。既存履歴は削除できます。'):'保存設定を変更できませんでした。';updateHistory();
  });
  $('restoreInput').addEventListener('click',()=>{
    const value=historyValues()[0];if(value===undefined){updateHistory();return;}
    replaceInput(value,true);status('前回の入力を復元しました。');
  });
  $('forgetInput').addEventListener('click',()=>{
    try {localStorage.removeItem(keys.history);$('historyStatus').textContent='端末に保存した入力を削除しました。';}
    catch{$('historyStatus').textContent='保存した入力を削除できませんでした。';}
    updateHistory();
  });
  function replaceInput(value, keepUndo=false) {
    if(keepUndo)undo=input.value;else undo=null;
    input.value=value;invalidate();updateInput();input.focus();
  }
  $('clearInputBtn').addEventListener('click',()=>replaceInput('',true));
  $('undoClearBtn').addEventListener('click',()=>{if(undo!==null){const before=undo;replaceInput(before);status('直前の入力に戻しました。');}});
  input.addEventListener('input',()=>{undo=null;invalidate();updateInput();});
  input.addEventListener('compositionstart',()=>{composing=true;updateInput();});
  input.addEventListener('compositionend',()=>{composing=false;updateInput();});
  input.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&(event.ctrlKey||event.metaKey)&&!event.isComposing&&!composing&&event.keyCode!==229){event.preventDefault();execute();}
  });
  $('pasteBtn').addEventListener('click',async()=>{
    if(pastePending)return;pastePending=true;
    const initialRevision=revision,original=input.value,start=input.selectionStart,end=input.selectionEnd;
    try {
      if(!navigator.clipboard?.readText)throw Error('clipboard unavailable');
      const text=await navigator.clipboard.readText();
      if(revision!==initialRevision)return;
      if(!text){status('クリップボードに文字がありません。',true);return;}
      replaceInput(original.slice(0,start)+text+original.slice(end),true);input.setSelectionRange(start+text.length,start+text.length);status('貼り付けました。');
    } catch {if(revision===initialRevision)status('貼り付けできません。入力欄を長押し、または Ctrl / ⌘ + V で貼り付けてください。',true);}
    finally {pastePending=false;}
  });
  function execute() {
    if(composing)return;
    invalidate();updateInput();
    if(input.value.length>api.MAX_INPUT)return;
    if(input.value.length===0){$('inputError').textContent='変換したい文章を入力してください。';$('inputError').hidden=false;input.setAttribute('aria-invalid','true');input.focus();return;}
    try{
      output=api.convert(methodId,input.value);
      result.textContent=output;const isArt=methodId==='suddenDeath';result.classList.toggle('art',isArt);result.dir=isArt?'ltr':'auto';
      $('resultCounter').textContent=api.segments(output).length.toLocaleString('ja-JP')+'文字';
      $('emptyResult').hidden=output!=='';$('copyBtn').disabled=output==='';$('reuseBtn').disabled=output==='';
      $('reverseBtn').hidden=!methods.get(methodId).pair || output==='';
      $('resultArea').hidden=false;
      // 狭い画面では画面外にある結果の先頭を見せる。フォーカスや入力は変更しない。
      if(window.matchMedia('(max-width:760px)').matches && $('resultArea').getBoundingClientRect().top>innerHeight-100) $('resultArea').scrollIntoView({block:'start',behavior:'auto'});
      status(output===''?'変換結果は空です。':'変換しました。');
      saveHistory(input.value);
    }catch(error){output=null;status(error instanceof Error?error.message:'変換できませんでした。',true);}
  }
  $('convertBtn').addEventListener('click',execute);
  function fallbackCopy(value){
    const active=document.activeElement, box=document.createElement('textarea');
    box.value=value;box.readOnly=true;box.style.cssText='position:fixed;left:-10000px;top:0;';document.body.append(box);box.select();
    try{return document.execCommand('copy');}catch{return false;}finally{box.remove();active?.focus();}
  }
  $('copyBtn').addEventListener('click',async()=>{
    if(!output||copyPending)return;
    copyPending=true;const value=output,initialRevision=revision;
    let success=false;
    try{if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');await navigator.clipboard.writeText(value);success=true;}
    catch{if(revision===initialRevision)success=fallbackCopy(value);}
    finally{copyPending=false;}
    if(revision!==initialRevision)return;
    $('copyBtn').textContent=success?'コピー済み':'コピー';status(success?'結果をコピーしました。':'コピーできませんでした。結果を選択して手動でコピーしてください。',!success);
  });
  $('reuseBtn').addEventListener('click',()=>{if(output){const value=output;replaceInput(value,true);status('結果を入力欄へ移しました。');}});
  $('reverseBtn').addEventListener('click',()=>{const pair=methods.get(methodId)?.pair;if(pair&&output){const value=output;replaceInput(value,true);choose(pair);status('反対方向の変換方法を選びました。');}});
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === keys.remember || event.key === keys.history) updateHistory();
  });
  chooseCategory(category);updateInput();updateHistory();$('startupError').hidden=true;$('toolLayout').hidden=false;
  // オフライン対応は他のKatakataLabツールと同じ配信runtimeを利用。更新時は作業中の入力を失わない。
  const workers = navigator.serviceWorker;
  if (workers) {
    const workerUrl = new URL('./service-worker.js', document.baseURI).href;
    let registration, preparationFailed = false;
    let previousController = workers.controller;
    let refreshPending = false, refreshTimer;
    let lastUpdateCheck = 0, checking = false;

    function checkForUpdate() {
      if (!registration?.active || registration.installing || checking || document.hidden || !navigator.onLine) return;
      const now = Date.now();
      if (now - lastUpdateCheck < 60_000) return;
      lastUpdateCheck = now;
      checking = true;
      // 通信が戻れば再確認できる。取得に失敗した版で今の画面を置き換えない。
      registration.update().catch(() => {}).finally(() => { checking = false; });
    }

    function refreshWhenIdle() {
      if (!refreshPending) return;
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => {
        // 入力履歴が無効な端末でも、下書き・結果・クリア直後の「元に戻す」はタブのメモリに残す。
        if (input.value || output !== null || undo !== null || composing || pastePending || copyPending) return;
        if (!document.hidden && document.activeElement === input) return;
        refreshPending = false;
        window.location.reload();
      }, 1500);
    }

    function updatePwaStatus() {
      const notice = $('pwaStatus');
      // トップのWorkerも初訪問の画面を制御する。文字変換専用のWorkerが引き継いだ時点で準備完了とする。
      if (workers.controller?.scriptURL !== workerUrl) {
        notice.textContent = preparationFailed
          ? 'オフライン利用を準備できませんでした。オンラインでの変換は引き続き使えます。'
          : 'オフライン利用の準備中です。';
      } else if (refreshPending) {
        notice.textContent = '最新版を取得しました。作業中の入力や結果はこの画面で引き続き使えます。';
      } else {
        notice.textContent = navigator.onLine ? 'オフライン利用の準備ができています。' : 'オフラインで利用中です。';
      }
    }

    function onInstallationChange(event) {
      if (event.target.state === 'redundant' && !registration.installing) preparationFailed = true;
      updatePwaStatus();
    }

    function watchInstallation() {
      if (registration.installing) {
        preparationFailed = false;
        registration.installing.addEventListener('statechange', onInstallationChange);
      }
      updatePwaStatus();
    }

    workers.addEventListener('controllerchange', () => {
      const next = workers.controller;
      // 初回インストールや、トップページのWorkerからの引き継ぎでリロードしない。
      if (next?.scriptURL === workerUrl && previousController?.scriptURL === workerUrl && next !== previousController) {
        refreshPending = true;
        refreshWhenIdle();
      }
      previousController = next;
      updatePwaStatus();
    });
    for (const event of ['input', 'compositionend', 'focusout', 'pointerdown', 'keydown', 'click']) {
      document.addEventListener(event, refreshWhenIdle);
    }
    document.addEventListener('visibilitychange', () => { checkForUpdate(); refreshWhenIdle(); });
    window.addEventListener('focus', checkForUpdate);
    window.addEventListener('online', () => { lastUpdateCheck = 0; checkForUpdate(); updatePwaStatus(); });
    window.addEventListener('offline', updatePwaStatus);
    updatePwaStatus();
    workers.register('./service-worker.js', {updateViaCache:'none'}).then(reg => {
      registration = reg;
      reg.addEventListener('updatefound', watchInstallation);
      watchInstallation();
      checkForUpdate();
      window.setInterval(checkForUpdate, 5 * 60_000);
    }).catch(() => {
      preparationFailed = true;
      updatePwaStatus();
    });
  }
})();
