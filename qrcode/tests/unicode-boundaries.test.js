'use strict';
const test=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../script.js'),'utf8');
function section(name){const start=source.indexOf(`  const ${name} =`),end=source.indexOf('\n  const ',start+1);return source.slice(start,end)}
test('download names include the chosen prefix and extension without copying QR content into filenames', () => {
  const scope = {
    URL, state: { currentDataType: 'plain' },
    els: { text: {}, filePrefix: { value: 'poster' }, exportFormat: { value: 'png' } }
  };
  vm.createContext(scope);
  const names = ['EXT_BY_FORMAT', 'sanitizePrefix', 'sanitizeFileNamePart', 'getEffectiveExtension',
    'getContentSlug', 'generateSmartFileName', 'buildBulkRowFileName'];
  vm.runInContext(names.map(section).join('\n') + '\nglobalThis.files = { generateSmartFileName, buildBulkRowFileName };', scope);
  for (const [type, value, suffix] of [
    ['plain', 'Meeting notes for the art workshop', 'text'],
    ['plain', 'WIFI:T:WPA;S:Demo;P:sample-only;;', 'text'],
    ['wifi', 'WIFI:T:WPA;S:Demo;P:sample-only;;', 'wifi'],
    ['mailto', 'mailto:reader@example.org?subject=Workshop', 'mailto'],
    ['tel', 'tel:+12025550104', 'tel'],
    ['sms', 'SMSTO:+12025550104:Workshop', 'sms'],
    ['vcard', 'BEGIN:VCARD\nFN:Workshop Reader\nEND:VCARD', 'vcard'],
    ['social', 'https://www.example.org/members/reader', 'example-org'],
    ['plain', 'https://demo:sample@www.example.org/workshop?seat=5#reader', 'example-org']
  ]) {
    scope.state.currentDataType = type;
    scope.els.text.value = value;
    assert.equal(scope.files.generateSmartFileName(), 'poster_' + suffix + '.png');
    assert.equal(scope.els.text.value, value);
  }
  scope.els.exportFormat.value = 'pdf';
  assert.equal(scope.files.generateSmartFileName(), 'poster_example-org.pdf');
  assert.equal(scope.files.buildBulkRowFileName({ name: 'chosen-name', value: 'Workshop notes' }, 1, 'poster', 'pdf'), 'poster_chosen-name.pdf');
});
function harness(){const calls=[];const engine={safeMatrixWidth:21,set(options){calls.push(options);Object.assign(this,options)}};const scope={state:{qr:engine},updatePaddingDisplay(){}};vm.createContext(scope);vm.runInContext(section('setQrWithSafePadding')+'\nglobalThis.setQr=setQrWithSafePadding;',scope);return{scope,calls,engine,run(value,level='H',size=250,padding=4){scope.setQr(engine,{value,level,size,padding})}}}
test('shared adapter passes exact UTF-8 bytes without BOM for Japanese, astral, combining and special text',()=>{for(const text of ['ASCII %20 + & ?','日本語😀𝄞 café e\u0301','a\0b\n\t']){const h=harness();h.run(text);assert.equal(Buffer.from(h.calls[0].value,'latin1').toString('hex'),Buffer.from(text).toString('hex'))}});
for(const [level,limit] of Object.entries({L:2953,M:2331,Q:1663,H:1273}))test(`${level} capacity permits exact limit and rejects next UTF-8 byte before engine mutation`,()=>{const h=harness();h.run('a'.repeat(limit),level,1000);assert.equal(h.calls[0].value.length,limit);const bad=harness();assert.throws(()=>bad.run('a'.repeat(limit+1),level,1000),/capacity/);assert.equal(bad.calls.length,0)});
test('all isolated surrogate forms reject before engine mutation',()=>{for(const text of ['\ud800','\udc00','a\ud800b','\ud800\ud800','\udc00\udc00']){const h=harness();assert.throws(()=>h.run(text),{name:'URIError'});assert.equal(h.calls.length,0)}});
test('integer module centering preserves requested and four-module quiet zones',()=>{for(const size of [100,250,512,1000])for(const width of [21,49,57,177])for(const requested of [0,4,20]){const h=harness();h.engine.safeMatrixWidth=width;const minimum=Math.max(requested,Math.ceil(4*size/(width+8)));if(Math.floor((size-2*minimum)/width)<1){assert.throws(()=>h.run('a','H',size,requested),/too small/);continue}h.run('a','H',size,requested);const p=h.engine.padding,m=Math.floor((size-2*p)/width);assert(p>=requested);assert(p>=4*m);assert(Math.abs(size-(2*p+width*m))<=1)}});
test('logo estimate includes backdrop relative to symbol, and warning is always visible with a logo',()=>{const scope={state:{lastQrMatrixWidth:41},els:{size:{value:'250'},logoBackdrop:{checked:true}},hasLogo:()=>true,getLogoPercent:()=>28,getQuietZoneMetrics:()=>({moduleSizePx:4})};vm.createContext(scope);vm.runInContext(section('getLogoCoverageRatio')+'globalThis.r=getLogoCoverageRatio();',scope);assert(Math.abs(scope.r-(89.6/164)**2)<1e-12);assert.match(section('applyLogoOverlay'),/els\.logoWarning\.style\.display = 'flex'/)});
test('quality never grades logo/transparent as A; dense or excessive overlay is C',()=>{for(const item of [{logo:true,transparent:false,pitch:4,coverage:.04,grade:'B'},{logo:false,transparent:true,pitch:4,coverage:0,grade:'B'},{logo:false,transparent:false,pitch:1,coverage:0,grade:'C'},{logo:true,transparent:false,pitch:4,coverage:.2,grade:'C'}]){const scope={state:{lastContrastRatio:10},els:{transparentBg:{checked:item.transparent}},MAX_LOGO_COVERAGE:.18,MIN_RECOMMENDED_QUIET_ZONE_MODULES:4,clamp:(n,a,b)=>Math.max(a,Math.min(b,n)),getQuietZoneMetrics:()=>({measured:true,moduleSizePx:item.pitch,quietZoneModules:4}),getLogoCoverageRatio:()=>item.coverage,getEffectiveEccLevel:()=> 'H',hasLogo:()=>item.logo};vm.createContext(scope);vm.runInContext(section('getQualityReport')+'globalThis.result=getQualityReport();',scope);assert.equal(scope.result.grade,item.grade)}});
