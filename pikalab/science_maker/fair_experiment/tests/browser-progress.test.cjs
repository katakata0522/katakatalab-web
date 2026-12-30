const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright');
const lib = require('../cases.js');
const dist = path.resolve(__dirname, '../../../dist');
const key = 'pikalab_experiment_detective_v2';
const built = fs.existsSync(path.join(dist, 'science_maker/fair_experiment/index.html'));

test('実ブラウザ: 別タブの解決・消去を即時表示し、調査操作と未保存記録を保護する', {
  skip: !built && !process.env.CI, timeout: 120000
}, async () => {
  assert.ok(built, 'CIには配信物が必要');
  const {readPrecacheManifest,contentRevision}=require('../../../scripts/finalize-service-worker.cjs');
  const entries=readPrecacheManifest(fs.readFileSync(path.join(dist,'sw.js'),'utf8')).entries;
  for(const asset of ['science_maker/fair_experiment/app.js','science_maker/fair_experiment/cases.js']){
    assert.equal(entries.find(entry=>entry.url===asset)?.revision,contentRevision(fs.readFileSync(path.join(dist,asset))));
  }
  const types = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.json':'application/json','.woff2':'font/woff2'};
  const server = http.createServer((req,res) => {
    try {
      const pathname = new URL(req.url,'http://localhost').pathname;
      assert(pathname.startsWith('/pikalab/'));
      let file = path.resolve(dist, '.'+pathname.slice('/pikalab'.length));
      assert(file.startsWith(dist+path.sep));
      if (fs.statSync(file).isDirectory()) file = path.join(file,'index.html');
      res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'});
      res.end(fs.readFileSync(file));
    } catch (_) {res.writeHead(404).end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({headless:true});
    const base='http://127.0.0.1:'+server.address().port;
    const url=base+'/pikalab/science_maker/fair_experiment/';
    for (const viewport of [{width:390,height:844},{width:1366,height:850}]) {
      const context=await browser.newContext({viewport,serviceWorkers:'block',reducedMotion:'reduce'});
      try {
        await context.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
        await context.addInitScript(key=>{
          const get=Storage.prototype.getItem,set=Storage.prototype.setItem;
          window.qa={deny:false,writes:0,read:()=>JSON.parse(get.call(localStorage,key))?.completed??[]};
          Storage.prototype.setItem=function(k,v) {
            if(this===localStorage&&String(k)===key){
              if(qa.deny) throw new Error('QA write denied');
              qa.writes++;
            }
            return set.call(this,k,v);
          };
        },key);
        const first=await context.newPage(),second=await context.newPage(),errors=[];
        for(const page of [first,second]){
          page.on('pageerror',e=>errors.push(e.message));
          await page.goto(url,{waitUntil:'load'});
          await page.locator('#choiceGroup input').first().waitFor();
        }
        async function solve(page,id){
          await page.locator('[data-case-id="'+id+'"]').click();
          for(const step of lib.getCase(id).steps){
            await page.locator('#choiceGroup label').filter({has:page.locator('input[value="'+step.answer+'"]')}).click();
            await page.locator('#submitButton').click();
            await page.locator('#submitButton').click();
          }
        }
        const radio=first.locator('#choiceGroup input').first();
        await radio.focus(); await first.keyboard.press('Space');
        await radio.evaluate(e=>{window.qaRadio=e;});
        await solve(second,'sugar');
        await first.waitForFunction(()=>document.getElementById('completedCount').textContent==='1 / 9');
        assert.equal(await radio.evaluate(e=>e===window.qaRadio&&e.checked&&document.activeElement===e),true);
        assert.equal(await first.evaluate(()=>qa.writes),0);
        await first.evaluate(()=>{qa.deny=true;}); await solve(first,'plant');
        assert.equal(await first.locator('#completedCount').textContent(),'2 / 9');
        await second.locator('#helpOpen').click();
        second.once('dialog',dialog=>dialog.accept());
        await second.locator('#clearProgress').click();
        await first.waitForFunction(()=>document.getElementById('completedCount').textContent==='0 / 9');
        assert.equal(await first.evaluate(()=>qa.writes),0);
        await first.evaluate(()=>{qa.deny=false;}); await solve(first,'pendulum');
        assert.deepEqual(await first.evaluate(()=>qa.read()),['pendulum']);
        assert.deepEqual(errors,[]);
      } finally {await context.close();}
    }
  } finally {
    try {await browser?.close();}
    finally {await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}
  }
});
