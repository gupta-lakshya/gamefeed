const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const {chromium}=require('playwright-core')
const {model,outcome,recordVisit}=vm.runInNewContext(fs.readFileSync('engine.js','utf8')+'\n;({model,outcome,recordVisit})')
const games=require('../catalog.json')
const history={}
const game=games[0]
function play(ms){
  const result=outcome({load:1,visible:ms,focuses:1,effective:ms*.8-1000})
  assert.equal(result,'Long view')
  recordVisit(history[game.id]??={},result)
  return model(games,history).weights.get('racing')
}
assert.equal(play(1800000),1)
delete history[game.id]
assert.equal(play(30000),1)
assert.equal(play(1800000),3)
for(let i=0;i<20;i++)assert.equal(play(1800000),5)
console.log('30s and 30min first visits both +1. Repeat engagement capped at +5.')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true})
 try{
  const page=await browser.newPage()
  page.setDefaultTimeout(7000)
  const url=process.argv[2]||'http://127.0.0.1:8173/'
  await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
  await page.goto(url)
  await page.waitForSelector('iframe')
  await page.click('#debug')
  await page.click('#heart')
  await page.check('#diverse')
  await page.click('#next')
  await page.locator('.card').nth(1).locator('iframe').waitFor()
  await page.waitForTimeout(1600)
  page.once('dialog',d=>d.dismiss())
  await page.click('#resetFeed')
  assert.match(await page.innerText('#interests'),/racing/)
  page.once('dialog',d=>d.accept())
  await Promise.all([page.waitForEvent('domcontentloaded'),page.click('#resetFeed')])
  await page.locator('.card').first().locator('iframe').waitFor()
  assert.ok(await page.isVisible('#metrics'))
  assert.ok(await page.isChecked('#diverse'))
  assert.equal(await page.innerText('#interests'),'No signals yet')
  assert.equal(await page.locator('#historyRows tr').count(),0)
  assert.equal(await page.evaluate(()=>localStorage.getItem('gamefeed.preferences.v1')),null)
  console.log('Cancel, reset, first card and retained ranking settings passed')
 }finally{await browser.close()}
})()
