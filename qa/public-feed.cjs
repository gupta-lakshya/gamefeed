// Exercise a non-loopback origin. Always intercept community writes.
const assert=require('node:assert/strict');
const {chromium}=require('playwright-core');
const origin=process.argv[2]||'https://feed.test';
(async()=>{
  const browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
  try{
    const page=await browser.newPage({serviceWorkers:'block'});
    page.setDefaultTimeout(15000);
    await page.route('**/*',route=>{
      const u=new URL(route.request().url());
      if(u.origin!==origin || route.request().method()!=='GET')return route.abort();
      if(process.argv[2])return route.continue();
      const file=u.pathname==='/'?'index.html':u.pathname.slice(1);
      return route.fulfill({path:'dist/'+file});
    });
    const requests=await require('./mock-community.cjs')(page);
    await page.addInitScript(()=>{
      if(window!==top)return;
      localStorage.setItem('gamefeed.mode','original');
      localStorage.setItem('gamefeed.community',JSON.stringify({token:'b'.repeat(64),x:false,hybrid:true}));
      localStorage.setItem('gamefeed.preferences.v1',JSON.stringify({awardsracing:{liked:true}}));
      sessionStorage.setItem('gamefeed.testRanker','personal');
      sessionStorage.setItem('gamefeed.testOrder','original');
    });
    await page.goto(origin,{waitUntil:'domcontentloaded'});
    await page.waitForSelector('iframe');
    await page.click('#debug');
    for(const id of ['testModes','testRankers'])assert.ok(await page.isHidden('#'+id));
    assert.match(await page.innerText('#rankerName'),/X-style/);
    assert.match(await page.textContent('#breakdown'),/engagement/);
    assert.match(await page.innerText('#interests'),/racing/);
    const save=page.waitForRequest(r=>r.url().endsWith('/api/community')&&r.postDataJSON().action==='save');
    await page.click('#heart');
    const {token,event}=(await save).postDataJSON();
    assert.equal(token,'b'.repeat(64));
    assert.equal(event.mode,'x-v1');
    assert.ok(requests.some(r=>r.action==='read'));
    console.log('PASS public default, legacy settings ignored, profile preserved, comparison controls hidden and x-v1 event intercepted');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
