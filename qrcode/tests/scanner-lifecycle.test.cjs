'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(process.env.QR_SOURCE_ROOT||path.resolve(__dirname,'..'),'script.js'),'utf8');
function setup({holdPlay=false,failPlay=false}={}){
 const start=src.includes('  let scannerRevision = 0;')?src.indexOf('  let scannerRevision = 0;'):src.indexOf('  const stopScanner =');
 const end=src.indexOf('  const ',src.indexOf('\n  };',src.indexOf('  const startScanner ='))+6);assert(start>=0&&end>start);
 const requests=[],streams=[],plays=[],detects=[],timers=new Map();let seq=0;const state={scanning:false,scannerTimer:null,scannerStream:null,scanDetector:null};
 const els={scannerVideo:{srcObject:null,play:()=>failPlay?Promise.reject(Error('play')):holdPlay?new Promise((resolve,reject)=>plays.push({resolve,reject})):Promise.resolve()},scannerStatus:{textContent:'scanner.idle'},scannerResult:{textContent:''},text:{value:'expected'}};
 class Detector{detect(){return new Promise((resolve,reject)=>detects.push({resolve,reject}))}}
 const context={state,els,window:{BarcodeDetector:Detector},navigator:{mediaDevices:{getUserMedia:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))}},t:(k,o)=>k+(o?':'+o.value:''),updateScannerUi(){},console:{error(){}},setTimeout(fn){const n=++seq;timers.set(n,fn);return n},clearTimeout(n){timers.delete(n)}};
 vm.createContext(context);vm.runInContext(src.slice(start,end)+'\nglobalThis.api={startScanner,stopScanner};',context);
 const release=i=>{const track={ended:false,stop(){this.ended=true}},stream={getTracks:()=>[track]};streams.push(track);requests[i].resolve(stream);};
 const tick=()=>{const n=timers.keys().next().value,fn=timers.get(n);timers.delete(n);return fn()};return {...context.api,state,els,requests,streams,plays,detects,timers,release,tick};
}
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
test('scanner ignores a repeated start while camera permission is pending',async()=>{const x=setup(),a=x.startScanner(),b=x.startScanner();assert.equal(x.requests.length,1);x.release(0);await Promise.all([a,b]);x.stopScanner();assert(x.streams.every(t=>t.ended));assert.equal(x.els.scannerVideo.srcObject,null)});
test('scanner releases stream returned after stop during permission',async()=>{const x=setup(),a=x.startScanner();x.stopScanner();x.release(0);await a;assert(x.streams[0].ended);assert.equal(x.state.scanning,false);assert.equal(x.els.scannerVideo.srcObject,null)});
test('scanner does not resume after stop during video startup',async()=>{const x=setup({holdPlay:true}),a=x.startScanner();x.release(0);await flush();assert.equal(x.plays.length,1);x.stopScanner();x.plays[0].resolve();await a;assert(x.streams[0].ended);assert.equal(x.state.scanning,false);assert.equal(x.timers.size,0)});
test('camera rejection keeps its failure message',async()=>{const x=setup(),a=x.startScanner();x.requests[0].reject(Error('denied'));await a;assert.equal(x.els.scannerStatus.textContent,'scanner.startFailed');assert.equal(x.state.scanning,false)});
test('video rejection releases its stream and retains failure message',async()=>{const x=setup({failPlay:true}),a=x.startScanner();x.release(0);await a;assert(x.streams[0].ended);assert.equal(x.els.scannerStatus.textContent,'scanner.startFailed');assert.equal(x.els.scannerVideo.srcObject,null)});
test('late detection cannot update a newer session or start its loop',async()=>{const x=setup(),a=x.startScanner();x.release(0);await a;const old=x.tick();x.stopScanner();const b=x.startScanner();x.release(1);await b;x.detects[0].resolve([{rawValue:'old'}]);await old;assert.equal(x.els.scannerResult.textContent,'');assert.equal(x.timers.size,1);assert(x.streams[0].ended);x.stopScanner();assert(x.streams.every(t=>t.ended))});
test('normal scan still matches expected result and stops',async()=>{const x=setup(),a=x.startScanner();x.release(0);await a;const p=x.tick();x.detects[0].resolve([{rawValue:'expected'}]);await p;assert.equal(x.els.scannerStatus.textContent,'scanner.matchedStatus');assert.equal(x.els.scannerResult.textContent,'scanner.match:expected');x.stopScanner();assert(x.streams[0].ended);assert.equal(x.timers.size,0)});
