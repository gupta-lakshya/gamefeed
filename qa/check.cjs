const {chromium}=require('playwright-core'),fs=require('fs'),games=require('../catalog.json')
const queue=process.argv.length>2?process.argv.slice(2).map(Number):games.map((_,i)=>i+1)
const retry=process.argv.length>2
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true,chromiumSandbox:true,args:['--mute-audio']})
async function test(n){
const page=await browser.newPage({viewport:{width:1100,height:720},acceptDownloads:false})
page.setDefaultTimeout(30000)
const g=games[n-1],r={n,title:g.title,errors:[]}
try{
await page.route('https://fonts.googleapis.com/**',route=>route.request().frame()===page.mainFrame()?route.abort():route.continue())
await require('./mock-community.cjs')(page)
await page.goto('http://127.0.0.1:8173/',{waitUntil:'domcontentloaded'})
await page.locator('.card').nth(n-1).evaluate(el=>el.scrollIntoView({behavior:'instant'}))
page.on('response',x=>{if(x.request().resourceType()==='document'&&x.frame().parentFrame()===page.mainFrame())r.status=x.status()})
page.on('requestfailed',x=>{if(x.resourceType()==='document')r.errors.push(x.failure()?.errorText)})
page.on('pageerror',e=>{if(r.errors.length<6)r.errors.push(e.message.slice(0,140))})
page.on('console',m=>{if(/frame-ancestors|X-Frame-Options|webgl.*fail|refused to frame|sandboxed/i.test(m.text())&&r.errors.length<8)r.errors.push(m.text().slice(0,170))})
const frame=await page.locator('.card').nth(n-1).locator('iframe').elementHandle()
if(await frame.getAttribute('src')!==g.url)throw Error('Wrong game')
await page.waitForTimeout(process.env.LONG?42000:12500)
const f=await frame.contentFrame()
r.url=f.url().split('?')[0]
const read=()=>f.evaluate(()=>({text:document.body?.innerText.trim().replace(/\s+/g,' ').slice(0,320),canvas:[...document.querySelectorAll('canvas')].filter(c=>c.clientWidth>50).length,buttons:[...document.querySelectorAll('button')].filter(b=>b.offsetWidth).map(b=>b.innerText.trim()).filter(Boolean).slice(0,10)}))
Object.assign(r,await read())
const start=f.getByRole('button',{name:/^(play|start|start game|play game|begin|play now|start race|play →|ride|play solo|practice|tutorial|begin game|single player|new game|enter game)$/i}).first()
if(await start.isVisible()){
 r.clicked=(await start.innerText())||'Start'
 await start.click({timeout:9000}).catch(e=>r.problem=e.message.slice(0,75))
 await page.waitForTimeout(6000)
 r.after=await read()
}
await page.screenshot({path:'qa/'+n+'.jpg',quality:45,timeout:15000})
}catch(e){r.problem=e.message.slice(0,160)}
finally{fs.writeFileSync('qa/'+n+'.json',JSON.stringify(r));console.log(n,r.status,r.canvas,r.text?.slice(0,38),r.problem?.slice(0,35));await page.close().catch(()=>{})}
}
async function worker(){while(queue.length)await test(queue.shift())}
try{await Promise.all(Array.from({length:4},worker))}finally{await browser.close()}
})()



