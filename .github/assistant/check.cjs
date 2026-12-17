const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict')
;(async()=>{let b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
try{let p=await b.newPage(),origin='https://indexscope-ai.717william.workers.dev',site='https://717williamc.github.io',page=require('./render.json'),errors=[],result
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
p.setDefaultTimeout(5000)
let plan,view,calls=0
await p.route('**/*',async r=>{
let u=new URL(r.request().url())
if(u.origin===site){
let file=u.pathname.split('/').pop()||'index.html'
if(!['index.html','app.js','styles.css','favicon.png'].includes(file))return r.abort()
return r.fulfill({path:'../../'+file})}
if(u.origin!==origin)return r.abort()
if(u.pathname==='/')return r.fulfill({headers:page.headers,body:page.html})
calls++;let body=r.request().postDataJSON()
if(body.phase==='plan')view=body.context.currentView; if(body.phase==='answer')result=body.context.result
return r.fulfill({json:{remaining:199,text:body.phase==='plan'?JSON.stringify(plan):'## Summary\n| Name | Value |\n|---|---|\n| **Test** | 12 |\n<script>alert(1)</script>'}})})
for(let width of [1440,390]){
await p.setViewportSize({width,height:850});await p.goto(origin)
await p.waitForSelector('#send:enabled')
for(let query of [{action:'compare',tickers:['NVDA','AMD']},{action:'explain',tickers:['MSFT'],model:'Quality Momentum'},{action:'screen',model:'Residual Momentum',filters:{profit:'Yes'}},{action:'history',model:'Momentum Pullback',period:'Monthly',count:10},{action:'market'},{action:'method',factors:['residual']},{action:'strategy',factors:[{id:'residual',direction:'high',weight:100}]}]){
plan=query;result=null;await p.fill('#q','test');await p.click('#send');await p.waitForSelector('#send:enabled')
assert(result&&!result.error,JSON.stringify(query));assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
assert.equal(await p.locator('#chat script').count(),0);await p.reload();await p.waitForSelector('#send:enabled')
assert.equal(await p.locator('#chat article').count(),14);await p.click('#clear');assert.equal(await p.locator('#chat article').count(),0)
console.log(width,'seven actions, history, clearing passed')}
for(const width of [1440,390]){
 await p.setViewportSize({width,height:850})
 await p.goto(site+'/indexscope-v2/#company/NVDA')
 await p.click('#askLab')
 const url=await p.locator('#privateChat').getAttribute('href')
 assert.equal(url,origin+'/?dashboard=1#company/NVDA')
 await p.goto(url)
 await p.waitForSelector('#send:enabled')
 const f=p.frameLocator('#tools')
 assert.match(await p.innerText('#view'),/NVDA/)
 await p.click('#collapse')
 await f.locator('#scheme select').selectOption('dark')
 await f.locator('#scheme select').selectOption('light')
 await p.waitForSelector('html.light')
 await f.locator('#askLab').click()
 plan={action:'compare',tickers:['NVDA','AMD']}
 await p.fill('#q','Compare this to AMD');await p.click('#send')
 await p.waitForSelector('#chat table b')
 assert.match(view,/NVDA/);assert.equal(await p.locator('#chat script').count(),0)
 await p.locator('#chat a').filter({hasText:'AMD'}).last().click()
 await p.waitForFunction(()=>location.hash==='#company/AMD')
 assert.match(await p.innerText('#view'),/AMD/)
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 const before=calls
 if(width<=900)await f.locator('#askLab').click()
 await p.fill('#q','what two sectors are the most inversely correlated to each other over the last 3 months')
 await p.click('#send');await p.waitForSelector('#send:enabled')
 assert.match(await p.innerText('#chat'),/55 pairs/);assert.equal(calls,before)
 await p.fill('#q','should I be buying deep cyclical companies like MU when they have a low Pe Ratio or should I buy a deep cyclical like MU when the Pe ratio is high?');await p.click('#send');await p.waitForSelector('#send:enabled')
 assert.match(await p.innerText('#chat'),/normalized earnings/);assert.equal(calls,before)
 plan={action:'education'}
 await p.fill('#q','Explain duration');await p.click('#send');await p.waitForSelector('#send:enabled')
 assert.match(result.scope,/General education/)
 console.log(width,'owner dashboard, theme, navigation, context and safe formatting passed')
}
assert.deepEqual(errors,[])
}finally{await b.close()}})()
