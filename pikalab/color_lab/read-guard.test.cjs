const test=require('node:test'), assert=require('node:assert/strict');
const {createRuntime}=require('./runtime-fixture.cjs');
const palette=[{r:255,g:0,b:0,name:'R'},{r:0,g:0,b:255,name:'B'},null,null];
function fixture(key, initial, extras={}) {
 let denied=true;
 const h=createRuntime({storage:{color_lab_saved_colors:JSON.stringify(palette),[key]:initial,...extras},storageReadBlocked:k=>denied&&k===key});
 return {h, restore(){denied=false;}, verify(expected){assert.equal(h.storage.get(key),expected, key);}};
}
function blend(h){h.click(h.paletteButton(0));h.click(h.paletteButton(1));h.click('blend-colors-btn');h.advance(1200);}
function start(h,mode){h.click('tab-game');h.click('start-'+mode+'-game');}
function answer(h,exact=true){const rgb=h.byId('game-target-rgb').textContent.match(/\d+/g);['r','g','b'].forEach((c,i)=>h.input('game-'+c,exact?rgb[i]:((Number(rgb[i])+128)%256)));h.click('check-btn');}
function course(h,mode,low){start(h,mode);for(let i=0;i<10;i++){answer(h,!low||i!==0);h.click('next-level-btn');}}
function ta(h,answers){start(h,'timeattack');for(let i=0;i<answers;i++){answer(h);h.click('next-level-btn');}assert.equal(h.state.game.questionsSolved,answers);h.advance((h.state.game.timeLeft+1)*1000);assert.equal(h.state.game.state,'complete');}
const noErrors=h=>assert.deepEqual(h.errors,[]);
test('save count preserves unread prior value and resumes',()=>{const f=fixture('color_lab_save_count','9');f.h.click(f.h.paletteButton(2));f.verify('9');f.restore();f.h.click(f.h.paletteButton(3));f.verify('10');});
test('blend count preserves unread prior value and resumes',()=>{const f=fixture('color_lab_blend_count','9');blend(f.h);f.verify('9');f.restore();blend(f.h);f.verify('10');});
for(const mode of ['normal','challenge'])test(mode+' best and award preserve unread prior values',()=>{const key='color_lab_best_'+mode, medal='color_lab_award_medal_'+mode,title='color_lab_award_title_'+mode;const f=fixture(key,'1000',{[medal]:'prior medal',[title]:'prior title'});course(f.h,mode,true);assert.ok(f.h.state.game.score>0&&f.h.state.game.score<1000);f.verify('1000');assert.equal(f.h.storage.get(medal),'prior medal');assert.equal(f.h.storage.get(title),'prior title');f.restore();f.h.click('exit-game-from-complete');course(f.h,mode,false);f.verify('1000');assert.equal(f.h.storage.get(medal),'prior medal');});
test('timeattack high score preserves unread prior and records later new high',()=>{const f=fixture('color_lab_best_timeattack','10');ta(f.h,1);f.verify('10');f.restore();f.h.click('exit-game-from-complete');ta(f.h,11);f.verify('11');});
test('stamp history preserves unread previous days and resumes',()=>{const key='color_lab_daily_stamps',initial='["2024-02-29","2026-10-01"]';const f=fixture(key,initial);ta(f.h,0);f.verify(initial);f.restore();f.h.click('exit-game-from-complete');ta(f.h,0);const values=JSON.parse(f.h.storage.get(key));assert.deepEqual(values.slice(0,2),JSON.parse(initial));assert.equal(values.length,3);assert.equal(new Set(values).size,3);});