const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createHash}=require('node:crypto'),os=require('node:os');
const root=path.resolve(__dirname,'..'), config=fs.readFileSync(path.join(root,'vite.config.js'),'utf8');
const c=vm.createContext({fs,path,createHash,__dirname:root});
vm.runInContext(config.slice(config.indexOf('function normalizeHtmlPath'),config.indexOf('export default defineConfig'))+'\nthis.version=versionLessonScripts;this.precache=pwaPrecacheAssets();',c);
const helper='../js/shared-profile-write.js';
const version=(dir,f,deps=[])=>{const h=createHash('sha256').update(fs.readFileSync(path.join(root,dir,f)));for(const d of deps)h.update('\0').update(fs.readFileSync(path.join(root,dir,d)));return h.digest('hex').slice(0,16)};
const scriptUrls=s=>[...s.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/g)].map(m=>m[1]);
const normal=s=>s.replace(/(<script\b[^>]*?\bsrc=)(["'])([^"'?#]+)(?:\?[^"']*)?\2/gi,'$1$2$3$2');
for(const [dir,files,caller,key] of [['eduplay',fs.readdirSync(path.join(root,'eduplay')).filter(f=>f.endsWith('.html')),'common.js','eduplay_rev'],['fraction_lab',['index.html'],'script.js','fraction_rev'],['space_lab',['index.html'],'script.js',null]])for(const f of files)test('shared writer script/version/order '+dir+'/'+f,()=>{
 const file=path.join(root,dir,f),html=fs.readFileSync(file,'utf8'),out=c.version(html,{filename:file}),urls=scriptUrls(out);
 const writer=helper+'?profile_rev='+version(dir,helper);
 const main=key?caller+'?'+key+'='+version(dir,caller,[helper]):caller;
 assert.equal(urls.filter(s=>s===writer).length,1);assert(urls.indexOf(writer)<urls.indexOf(main));assert(urls.includes(main));
 assert.equal(normal(out),normal(html));assert.equal(c.version(out,{filename:file}),out);
});
test('shared script and dependent callers copied to parent precache untouched',()=>{
 const dst=fs.mkdtempSync(path.join(os.tmpdir(),'pika-profile-precache-'));
 try{c.precache.configResolved({root:dst,build:{outDir:'out'}});c.precache.writeBundle();
 for(const f of ['js/shared-profile-write.js','eduplay/common.js','fraction_lab/script.js','science_maker/script.js'])assert.deepEqual(fs.readFileSync(path.join(dst,'out',f)),fs.readFileSync(path.join(root,f)));
 }finally{fs.rmSync(dst,{recursive:true,force:true})}
});
test('profile_rev added without changing other cache revision keys or ignoring generic v',()=>{
 const patterns=vm.runInNewContext(config.match(/ignoreURLParametersMatching:\s*(\[[^\n]*\])/)[1]);
 for(const k of ['profile_rev','eduplay_rev','fraction_rev','science_rev','utm_source','fbclid'])assert(patterns.some(r=>r.test(k)));
 for(const k of ['v','id','profile_rev_extra','profile','foo'])assert(!patterns.some(r=>r.test(k)));
});
