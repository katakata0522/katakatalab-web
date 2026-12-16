'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'../..');
(async()=>{
  const browser = await chromium.launch({headless:true});
  const context = await browser.newContext({viewport:{width:1280,height:900},acceptDownloads:true,serviceWorkers:'block'});
  const errors=[];
  try {
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.pathname==='/license')return route.fulfill({contentType:'application/json',body:JSON.stringify({valid:true})});
      let relative=decodeURIComponent(url.pathname).replace(/^\//,'');if(relative.endsWith('/'))relative+='index.html';
      const file=path.resolve(root,relative);
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
      const ext=path.extname(file);const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json'};
      return route.fulfill({contentType:types[ext]||'application/octet-stream',body:fs.readFileSync(file)});
    });
    await context.addInitScript(()=>{window.__QR_PRO_CONFIG__={licenseApiUrl:'https://fixture.test/license',strictVerification:true,allowLocalLicenseFallback:false,allowManualPlanSwitch:false};});
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    await page.goto('https://fixture.test/qrcode/');
    await page.locator('#qrText').fill('https://example.com/quality-check');
    await page.waitForFunction(()=>!document.querySelector('#downloadBtn').disabled);
    let waiting=page.waitForEvent('download');await page.locator('#downloadBtn').click();let download=await waiting;
    assert.match(download.suggestedFilename(),/\.png$/);
    const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10];
    assert.deepEqual([...fs.readFileSync(await download.path()).subarray(0, 8)], pngHeader);
    await page.locator('#openSidebarBtn').click();
    await page.locator('#licenseKeyInput').locator('xpath=ancestor::details').evaluate(node=>{node.open=true;});
    await page.locator('#licenseKeyInput').fill('PRO-TEST-ABCD');await page.locator('#applyLicenseBtn').click();
    await page.waitForFunction(()=>document.querySelector('#planPro').checked);
    await page.locator('#closeSidebarBtn').click();
    await page.locator('#exportFormat').selectOption('svg');
    assert.match(await page.locator('[data-i18n="pro.exportProNotice"]').textContent(),/PNG画像/);
    assert.match(await page.locator('[data-i18n="pro.logoHelp"]').textContent(),/実機/);
    waiting=page.waitForEvent('download');await page.locator('#downloadBtn').click();download=await waiting;
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),'qr-quality-'));const file=path.join(dir,'result.svg');await download.saveAs(file);
    const svg=fs.readFileSync(file,'utf8');assert.match(svg,/<image href="data:image\/png;base64,/);assert.doesNotMatch(svg,/<path\b/);
    await page.locator('#exportFormat').selectOption('pdf');
    waiting = page.waitForEvent('download');
    await page.locator('#downloadBtn').click();
    download = await waiting;
    assert.equal(download.suggestedFilename(), 'qr_example-com.pdf');
    const pdf = fs.readFileSync(await download.path(), 'latin1');
    assert.match(pdf, /^%PDF-/);
    assert.match(pdf, /\/Subtype\s*\/Image\b/);
    assert.match(pdf, /%%EOF\s*$/);
    await page.locator('#exportFormat').selectOption('png');
    await page.locator('#openSidebarBtn').click();
    await page.locator('#bulkCsvText').locator('xpath=ancestor::details').evaluate(node => { node.open = true; });
    await page.locator('#bulkCsvText').fill('value,name\nMorning workshop,morning\nAfternoon workshop,afternoon');
    await page.locator('#bulkPreviewBtn').click();
    waiting = page.waitForEvent('download');
    await page.locator('#bulkZipBtn').click();
    download = await waiting;
    assert.equal(download.suggestedFilename(), 'qr_bundle.zip');
    const zipData = fs.readFileSync(await download.path(), 'base64');
    const members = await page.evaluate(async data => {
      const archive = await window.JSZip.loadAsync(data, { base64: true, checkCRC32: true });
      return Promise.all(Object.values(archive.files).map(async member => {
        const bytes = await member.async('uint8array');
        return [member.name, Array.from(bytes.slice(0, 8))];
      }));
    }, zipData);
    assert.deepEqual(members, [['qr_morning.png', pngHeader], ['qr_afternoon.png', pngHeader]]);
    await page.locator('#closeSidebarBtn').click();
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await page.locator('#openSidebarBtn').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    await page.goto('https://fixture.test/qrcode/en/');
    await page.locator('#qrText').fill('https://example.com/english');
    await page.locator('#openSidebarBtn').click();
    await page.locator('#closeSidebarBtn').click();
    assert.match(await page.locator('[data-i18n="pro.exportProNotice"]').textContent(),/embed a PNG/);
    assert.match(await page.locator('[data-i18n="pro.logoHelp"]').textContent(),/real devices/);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
    for (const url of ['https://fixture.test/qrcode/', 'https://fixture.test/qrcode/en/']) {
      for (const width of [320, 349, 350, 360]) {
        await page.setViewportSize({width,height:720});
        await page.goto(url);
        const colors = page.locator('#colorDetails');
        await colors.evaluate(el => { el.open = true; });
        const result = await colors.evaluate(async el => {
          const group = el.querySelector('.color-swatches');
          const position = group.getBoundingClientRect();
          window.scrollTo({top:window.scrollY + position.top - 80,left:0,behavior:'instant'});
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const boxes = [...group.querySelectorAll('.color-swatch')].map(button => {
            const bounds = button.getBoundingClientRect();
            let min = 0, max = innerWidth;
            for (let parent=button.parentElement; parent; parent=parent.parentElement) {
              if (!['hidden','clip','auto','scroll'].includes(getComputedStyle(parent).overflowX)) continue;
              min=Math.max(min,parent.getBoundingClientRect().left+parent.clientLeft);
              max=Math.min(max,parent.getBoundingClientRect().left+parent.clientLeft+parent.clientWidth);
            }
            const visible = bounds.left >= min - 0.2 && bounds.right <= max + 0.2;
            const hit = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2) === button;
            return {visible, hit, top:bounds.top, width:bounds.width, height:bounds.height};
          });
          return { boxes, overflow: document.documentElement.scrollWidth - innerWidth };
        });
        assert.equal(result.boxes.length,6,url+' color buttons at '+width);
        assert.ok(result.overflow<=1 && result.boxes.every(b=>b.visible && b.hit && b.width>=44 && b.height>=44),url+' clipped or inaccessible color button at '+width+': '+JSON.stringify(result));
      }
    }
    assert.deepEqual(errors,[]);
    fs.rmSync(dir,{recursive:true});
    console.log('PASS Chromium '+browser.version()+': PNG保存、fixtureライセンス後のSVG・PDF・ZIP出力、日英説明、1280/390pxの表示。');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
