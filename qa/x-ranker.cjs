const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const src=require('node:fs').readFileSync('engine.js','utf8');
const {model,xValue,xRanker}=require('node:vm').runInNewContext(src+';({model,xValue,xRanker})');
const {summarize}=require('../lib/signals.cjs');
const p={like:.3,play:.5,replay:.2,skip:.5,dwell:.5,negative:0};
const score=xValue(p);
assert.ok(Math.abs(score.value-(4.9*1.4/2.25+.001))<1e-9);
assert.ok(xValue({...p,skip:1}).value<score.value);
assert.ok(xValue({...p,dwell:1}).value>score.value);
assert.ok(xValue({...p,negative:1}).value<.001);
const games=['a','b','c'].map(id=>({id,creator:'same',tags:['racing']}));
const pool=xRanker(model(games,{}),{}).evaluatePool(games);
assert.equal(pool.get(games[1]).creatorFactor,.8);
assert.equal(pool.get(games[2]).creatorFactor,.6799999999999999);
const game=require('../catalog.json')[0].id;
const rows=['a','b','c'].map(player=>({game,player,kind:'Long view',ms:30000,age:1,mode:'x-v1'}));
const stats=summarize([...rows,{...rows[0],kind:'No focus'}],'c');
assert.equal(stats.games[game].rates.n,2);
assert.equal(stats.games[game].rates.dwell,1);
assert.equal(stats.stats['x-v1'].plays,3);
(async()=>{
 const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
 try{
   const page=await browser.newPage();
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   const requests=await require('./mock-community.cjs')(page);
   await page.route('https://**',r=>r.abort());
   page.setDefaultTimeout(6000);
   const url='http://127.0.0.1:8173/';
   await page.addInitScript(()=>{
     if(window===top){
       localStorage.setItem('gamefeed.mode','original');
       localStorage.setItem('gamefeed.community',JSON.stringify({token:'a'.repeat(64),x:false,hybrid:true}));
     }
   });
   await page.goto(url,{waitUntil:'domcontentloaded'});
   const frame=await page.waitForSelector('iframe');
   await page.click('#debug');
   assert.ok(await page.isChecked('#xRank'));
   assert.equal(await page.innerText('#mode'),'For you');
   await page.click('#heart');
   await page.uncheck('#xRank');
   const order=()=>page.locator('#queue td:nth-child(2)').allTextContents();
   const before=await order();
   await page.check('#xRank');
   assert.deepEqual((await order()).slice(0,5),before.slice(0,5));
   assert.match(await page.textContent('#breakdown'),/engagement/);
   assert.ok(await frame.evaluate(f=>f===document.querySelector('iframe')));
   await page.uncheck('#xRank');
   assert.deepEqual(await order(),before);
   await page.goto(url+'playground');
   assert.ok(requests.some(r=>r.event?.kind==='Like'&&r.event.mode==='x-v1'));
   const count=requests.length;
   await page.check('#xRank');
   await page.click('[data-action="like"]');
   await page.click('#list summary');
   assert.match(await page.locator('#list details p').first().textContent(),/creator/);
   await page.click('#reset');
   assert.equal(await page.isChecked('#xRank'),false);
   assert.equal(requests.length,count);
   assert.deepEqual(errors,[]);
   console.log('PASS action scoring, creator decay, aggregates, tracking, playground isolation, iframe, lock, control and playground');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
