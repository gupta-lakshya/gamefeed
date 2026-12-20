const {chromium}=require('playwright-core'), assert=require('node:assert/strict'), games=require('../catalog.json')
;(async()=>{
const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
try{
const p=await browser.newPage()
await p.route('https://**',r=>r.abort())
await p.goto('http://127.0.0.1:8173/')
const order=async()=>{
 await p.locator('.card').nth(71).waitFor({state:'attached'})
 return p.locator('.play').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')))
}
const initial=await order()
assert.deepEqual(initial,games.map(g=>'Start '+g.title+' by '+g.creator))
await p.waitForSelector('iframe')
await p.click('#heart')
const liked=await order()
assert.equal(new Set(liked).size,72)
assert.equal(liked[0],initial[0])
assert.ok(games[initial.indexOf(liked[1])].tags.includes('racing'))
console.log(liked.slice(0,2))
await p.click('#next')
await p.locator('.card').nth(1).locator('iframe').waitFor()
assert.equal(await p.locator('iframe').count(),1)
await Promise.all([p.waitForEvent('domcontentloaded'),p.click('#mode')])
assert.deepEqual(await order(),initial)
assert.equal(await p.innerText('#mode'),'Original')
console.log('Original order restored')
}finally{await browser.close()}
})()
