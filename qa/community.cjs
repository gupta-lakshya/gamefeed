const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const {randomBytes,randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const catalog=require('../catalog.json');
const {summarize}=require('../lib/signals.cjs');
const rows=[1,2].flatMap(player=>[
 {player,game:catalog[0].id,kind:'Like',age:1},
 {player,game:catalog[0].id,kind:'Quick skip',age:28}
]);
assert.ok(summarize(rows,0).games[catalog[0].id].trend>0);
assert.deepEqual(summarize(rows,1).games,{});
const url='http://127.0.0.1:18243/';
const server=spawn(process.execPath,['server.cjs'],{env:{...process.env,PORT:'18243',EMBEDDED_DB:'1',TEST_DB:'memory://'}});
server.stderr.pipe(process.stderr);
const keys=Array.from({length:5},()=>randomBytes(32).toString('hex'));
const event=i=>({id:randomUUID(),game:catalog[i].id,kind:'Like',position:i+1,ms:0,score:0,discovery:false,mode:'personal'});
async function call(i,action='read',event,status=200){
 const res=await fetch(url+'api/community',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:keys[i],action,event})});
 assert.equal(res.status,status);
 return res.json();
}
(async()=>{
 await require('node:events').once(server.stdout,'data');
 await call(0,'save',{...event(1),ms:1800000},400);
 for(let i=0;i<5;i++){
   for(const n of i===0?[0,1]:i===4?[3,4,5]:[0,1,55])await call(i,'save',event(n));
 }
 const data=await call(0);
 assert.equal(data.players,4);
 const target=catalog[55].id;
 assert.ok(data.games[target].peer>0);
 assert.equal(data.games[target].count,3);
 assert.equal((await call(4)).games[target].peer,null);
 assert.equal(data.games[target].trend,null);
 await call(1,'save',event(55));
 assert.deepEqual((await call(0)).games,data.games);
 const sample={...event(8),kind:'Long view',ms:30000};
 await call(1,'save',sample);await call(1,'save',sample);
 assert.equal((await call(0)).stats.personal.plays,1);
 const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
 try{
   const p=await browser.newPage();
   const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('https://**',r=>r.abort());
   await p.addInitScript(token=>{if(window===top&&!sessionStorage.init){localStorage.setItem('gamefeed.community',JSON.stringify({token,enabled:false,hybrid:false}));sessionStorage.init=1}},keys[0]);
   p.setDefaultTimeout(10000);
   await p.goto(url);
   await p.click('#debug');await p.click('#network summary');
   await p.waitForFunction(()=>document.querySelector('#sync').textContent.includes('Connected'));
   const order=()=>p.locator('#queue td:nth-child(2)').allTextContents();
   assert.ok(await p.isChecked('#xRank'));
   await p.uncheck('#xRank');
   const before=await order();
   await p.check('#hybrid');
   const after=await order();
   assert.deepEqual(before.slice(0,5),after.slice(0,5));
   assert.equal(after[5],catalog[55].title);
   assert.match(await p.textContent('#breakdown'),/Peers/);
   await p.uncheck('#hybrid');
   assert.deepEqual(await order(),before);
   await p.check('#xRank');
   assert.match(await p.textContent('#breakdown'),/engagement/);
   await p.check('#hybrid');
   assert.equal(await p.isChecked('#xRank'),false);
   await p.check('#xRank');
   assert.equal(await p.isChecked('#hybrid'),false);
   await p.click('#heart');
   await p.waitForTimeout(500);
   p.on('dialog',d=>d.accept());
   await Promise.all([p.waitForNavigation(),p.click('#resetFeed')]);
   const identity=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('gamefeed.community')).token);
   const afterReset=await identity();
   assert.match(afterReset,/^[a-f0-9]{64}$/);
   assert.notEqual(afterReset,keys[0]);
   await call(0,'save',event(55));
   assert.equal((await call(1)).players,3);
   // New visitors never need to open Dev or interact with a sharing switch.
   const fresh=await browser.newPage();
   fresh.setDefaultTimeout(10000);
   await fresh.route('https://**',r=>r.abort());
   const attempts=[];
   await fresh.route('**/api/community',r=>{
     const body=r.request().postDataJSON();
     if(body.action==='save'){
       attempts.push(body);
       if(attempts.length===1)return r.fulfill({status:503,json:{}});
     }
     return r.continue();
   });
   await fresh.goto(url);
   await fresh.waitForSelector('iframe');
   assert.equal(await fresh.locator('#share').count(),0);
   assert.ok(await fresh.isVisible('#trackingNotice'));
   await fresh.click('#hideNotice');
   const saved=()=>fresh.waitForResponse(r=>r.url().endsWith('/api/community')&&r.ok()&&r.request().postDataJSON().action==='save');
   await Promise.all([saved(),fresh.click('#heart')]);
   assert.equal(attempts.length,2);
   assert.equal(attempts[0].event.id,attempts[1].event.id);
   assert.equal(attempts[1].event.mode,'x-v1');
   assert.equal((await call(1)).players,4);
   await fresh.click('#debug');
   await Promise.all([fresh.waitForNavigation(),fresh.click('#chooseOriginal')]);
   await fresh.click('#dismiss');
   await fresh.waitForSelector('iframe');
   assert.equal(await fresh.textContent('#mode'),'Original');
   assert.equal(await fresh.isVisible('#trackingNotice'),false);
   await fresh.waitForTimeout(1800);
   const original=fresh.waitForResponse(r=>r.url().endsWith('/api/community')&&r.ok()&&r.request().postDataJSON().event?.mode==='original');
   await Promise.all([original,fresh.click('#next')]);
   const last=attempts.at(-1);
   assert.equal(last.token,attempts[0].token);
   assert.equal(last.event.mode,'original');
   assert.equal(last.event.kind,'Quick skip');
   assert.equal((await call(1)).stats.original.visits,1);
   console.log('PASS automatic tracking, retry, token persistence, Original mode and opt-out migration');
   assert.deepEqual(errors,[]);
   console.log('PASS five profiles, personalized peers, caps, deduplication, lock, comparison, reset and stale writes');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>server.kill());
