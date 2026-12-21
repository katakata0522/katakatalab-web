const test=require('node:test'),assert=require('node:assert/strict'),path=require('path');
const {boot}=require('./helpers/maintenance-batch3/seireki-harness.cjs');
const L=require(path.join(process.env.SOURCE_ROOT||path.resolve(__dirname,'..'),'seireki/seireki-logic.js'));
const invalid=b=>{assert.equal(b.es.copyBtn.disabled,true);assert.equal(b.es.copyAllResumeBtn.disabled,true);assert.equal(b.out().copyVisible,false);assert.doesNotMatch(b.out().result,/2000年.*生まれ/);};
test('元号を指定した月日は矛盾を知らせ、西暦入力では月日に合わせて元号とコピーが更新される', () => {
  const form = boot();
  form.set('eraName', '平成', 'change');
  form.set('eraYear', '31');
  form.set('birthMonth', 12, 'change');
  form.set('birthDay', 1, 'change');
  invalid(form);
  form.set('inputYear', 2019);
  assert.equal(form.out().era, '令和');
  form.set('birthMonth', 4, 'change');
  assert.equal(form.out().era, '平成');
  form.es.copyBtn.fire('click');
  assert.match(form.writes[0], /2019年（平成31年）/);
});
for(const value of ['0000','-2000','2000.5','2e3','20000'])test(`western invalid input clears old result: ${value}`,()=>{const b=boot();b.set('inputYear',2000);b.set('inputYear',value);invalid(b);b.es.copyBtn.fire('click');assert.equal(b.writes.length,0);});
for(const value of ['',0])test(`wareki ${JSON.stringify(value)} clears old western result`,()=>{const b=boot();b.set('inputYear',2000);b.set('eraYear',value);invalid(b);assert.equal(b.es.inputYear.value,'');});
for(const [era,last] of [['明治',45],['大正',15],['昭和',64],['平成',31]])test(`${era} final year accepted and next refused`,()=>{assert.equal(typeof L.warekiToWestern(era,last),'number');assert.equal(L.warekiToWestern(era,last+1),null);const b=boot();b.set('inputYear',2000);b.set('eraName',era,'change');b.set('eraYear',last+1);invalid(b);});
for(const [year,month,day] of [[2000,2,31],[1900,2,29],[2000,4,31],[2026,12,31]])test(`invalid or future date ${year}/${month}/${day} cannot be copied`,()=>{const b=boot();b.set('inputYear',year);b.set('birthMonth',month,'change');b.set('birthDay',day,'change');invalid(b);b.es.copyBtn.fire('click');assert.equal(b.writes.length,0);});
test('leap year change revalidates early birth and restores on valid year',()=>{const b=boot();b.set('inputYear',2000);b.set('birthMonth',2,'change');b.set('birthDay',29,'change');assert.equal(b.es.earlyBirth.checked,true);b.set('inputYear',2001);invalid(b);assert.equal(b.es.earlyBirth.disabled,false);b.set('inputYear',2000);assert.equal(b.es.earlyBirth.checked,true);assert.equal(b.es.copyBtn.disabled,false);});
test('manual early birth survives omitted date and 4/1 vs 4/2 remains correct',()=>{const b=boot();b.set('inputYear',2000);b.es.earlyBirth.checked=true;b.es.earlyBirth.fire('change');assert.equal(b.es.earlyBirth.checked,true);b.set('birthMonth',4,'change');b.set('birthDay',1,'change');assert.equal(b.es.earlyBirth.checked,true);b.set('birthDay',2,'change');assert.equal(b.es.earlyBirth.checked,false);b.set('birthDay','','change');assert.equal(b.es.earlyBirth.checked,true);});
for(const year of [1867,2027])test(`out of range year ${year} cannot be copied`,()=>{const b=boot();b.set('inputYear',year);b.es.copyBtn.fire('click');assert.equal(b.writes.length,0);assert.equal(b.es.copyBtn.disabled,true);});
test('normal year, fullwidth and year suffix preserve supported normalization',()=>{for(const value of ['2000','２０００',' 2000年 ']){const b=boot();b.set('inputYear',value);assert.match(b.out().result,/2000年/);assert.equal(b.es.copyBtn.disabled,false);b.es.copyBtn.fire('click');assert.match(b.writes[0],/2000年/);}});
test('countdown refers to main yakudoshi rather than preceding year',()=>{const b=boot();assert.match(b.c.api.yakuMessage(23,[25,42,61],'男性'),/あと約2年/);assert.equal(L.nextYakudoshi(17,[19,33,37,61]).yearsLater,2);assert.equal(L.nextYakudoshi(24,[25,42,61]).kind,'前厄');assert.equal(L.nextYakudoshi(25,[25,42,61]).kind,'本厄');assert.equal(L.nextYakudoshi(26,[25,42,61]).kind,'後厄');});
test('old copy resolve after changed year cannot announce success',async()=>{const b=boot();let resolve;b.c.navigator.clipboard.writeText=()=>new Promise(r=>resolve=r);b.set('inputYear',2000);b.es.copyBtn.fire('click');b.set('inputYear',2001);resolve();await new Promise(setImmediate);assert.doesNotMatch(b.es.copyBtn.textContent,/コピーしました/);});
test('old copy rejection after changed year cannot copy fallback',async()=>{const b=boot();let reject,calls=0;b.c.navigator.clipboard.writeText=()=>new Promise((_,r)=>reject=r);b.c.document.execCommand=()=>++calls;b.set('inputYear',2000);b.es.copyBtn.fire('click');b.set('inputYear',2001);reject(Error('old'));await new Promise(setImmediate);assert.equal(calls,0);assert.equal(b.alerts.length,0);});
test('copy on another button resets the preceding success label',async()=>{const b=boot();b.set('inputYear',2000);b.es.copyBtn.fire('click');await new Promise(setImmediate);assert.match(b.es.copyBtn.textContent,/コピーしました/);b.es.copyAllResumeBtn.fire('click');await new Promise(setImmediate);assert.equal(b.es.copyBtn.textContent,'📋 結果をコピー');assert.match(b.es.copyAllResumeBtn.textContent,/コピーしました/);});


test('reference date refresh across years, birthdays and unchanged focus',()=>{
  const b=boot({now:'2026-12-31T12:00:00Z'});b.set('inputYear',2000);b.set('birthMonth',1,'change');b.set('birthDay',1,'change');
  const before=b.es.resultArea.children[0];b.setNow('2026-12-31T13:00:00Z');assert.equal(b.es.resultArea.children[0],before);
  b.setNow('2027-01-01T12:00:00Z');assert.equal(b.es.currentYearText.textContent,'2027');assert.match(b.out().result,/27/);assert.equal(b.out().year,'2000');
  b.es.copyBtn.fire('click');assert.match(b.writes.at(-1),/27/);b.set('inputYear',2027);assert.equal(b.es.copyBtn.disabled,false);
  b.setNow('2027-06-01T12:00:00Z');b.set('inputYear',2000);b.set('birthMonth',6,'change');b.set('birthDay',2,'change');const pre=b.out().result;
  b.setNow('2027-06-02T12:00:00Z','visibilitychange');assert.notEqual(b.out().result,pre);assert.match(b.out().result,/27/);
});
