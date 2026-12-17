const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict')
;(async()=>{let b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
try{let p=await b.newPage(),origin='https://indexscope-ai.717william.workers.dev',site='https://717williamc.github.io',page=require('./render.json'),errors=[],result
p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
p.setDefaultTimeout(5000)
let plan
await p.route('**/*',async r=>{
let u=new URL(r.request().url())
if(u.origin===site){
let file=u.pathname.split('/').pop()||'index.html'
if(!['index.html','app.js','styles.css','favicon.png'].includes(file))return r.abort()
return r.fulfill({path:'../../'+file})}
if(u.origin!==origin)return r.abort()
if(u.pathname==='/')return r.fulfill({headers:page.headers,body:page.html})
let body=r.request().postDataJSON()
if(body.phase==='answer')result=body.context.result
return r.fulfill({json:{remaining:199,text:body.phase==='plan'?JSON.stringify(plan):'mock reply <script>alert(1)</script>'}})})
for(let width of [1440,390]){
await p.setViewportSize({width,height:850});await p.goto(origin)
await p.waitForSelector('#send:enabled')
for(let query of [{action:'compare',tickers:['NVDA','AMD']},{action:'explain',tickers:['MSFT'],model:'Quality Momentum'},{action:'screen',model:'Residual Momentum',filters:{profit:'Yes'}},{action:'history',model:'Momentum Pullback',period:'Monthly',count:10},{action:'market'},{action:'method',factors:['residual']},{action:'strategy',factors:[{id:'residual',direction:'high',weight:100}]}]){
plan=query;result=null;await p.fill('#q','test');await p.click('#send');await p.waitForSelector('#send:enabled')
assert(result&&!result.error,JSON.stringify(query));assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))}
assert.equal(await p.locator('#chat script').count(),0);await p.reload();await p.waitForSelector('#send:enabled')
assert.equal(await p.locator('#chat article').count(),14);await p.click('#clear');assert.equal(await p.locator('#chat article').count(),0)
console.log(width,'seven actions, history, clearing passed')}
assert.deepEqual(errors,[])
}finally{await b.close()}})()
