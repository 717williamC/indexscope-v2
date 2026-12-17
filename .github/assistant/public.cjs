const {chromium}=require('playwright'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
 try{
 for(const width of [1440,390]){
 const p=await b.newPage({viewport:{width,height:820}})
 p.setDefaultTimeout(4000)
 const errors=[],requests=[]
 p.on('pageerror',e=>errors.push(e.message))
 await p.route('**/*',r=>{
 const file=new URL(r.request().url()).pathname.split('/').pop()||'index.html'
 if(!['index.html','app.js','styles.css','favicon.png'].includes(file))return r.abort()
 return r.fulfill({path:'../../'+file})
 })
 await p.goto('https://717williamc.github.io/indexscope-v2/')
 await p.waitForLoadState('networkidle');p.on('request',r=>requests.push(r.url()))
 await p.click('#askLab')
 for(const [q,expected] of [
 ['should I be buying deep cyclical companies like MU when they have a low Pe Ratio or should I buy a deep cyclical like MU when the Pe ratio is high?','normalized earnings'],
 ['what two sectors are the most inversely correlated to each other over the last 3 months','55 pairs'],
 ['Compare Nvidia and AMD','Side by side'],['NVDA','Quality Momentum'],['Explain it Fundamental Value','Points'],['Why does Apple rank poorly in Fundamental Value?','Points'],
 ['What is residual momentum?','Factor Lab'],['Explain Quality Momentum','Top 5'],['Market conditions','Measured'],['Model overlap','multiple top'],['Sector breadth','Measured'],['Find 10 profitable pullbacks','qualifying'],['Profitable stocks with low debt','qualifying'],['Stocks below their 200-day average','Below 200d'],['P/E under 20','qualifying'],['Top 5 Residual Momentum','Score'],['Build a defensive strategy','Defensive Value'],['What is RSI?','Relative strength'],['<img src=x onerror=alert(1)>','fixed rules']]){
 await p.fill('#askText',q);await p.press('#askText','Enter')
 const msg=await p.locator('#messages .answer').last().innerText()
 if(width===1440)console.log(q,msg.slice(0,75))
 assert(msg.includes(expected)&&!msg.includes('could not verify'),msg)
 if(q==='Profitable stocks with low debt')assert.equal(parseInt(msg),await p.evaluate(()=>Object.values(IndexScopeV3.by).filter(r=>r.raw.earnings>0&&Number.isFinite(r.debt)&&r.debt>=0&&r.debt<=1).length))
 }
 assert.deepEqual(requests,[]);assert.deepEqual(errors,[])
 assert(await p.evaluate(()=>document.querySelector('#researchChat').scrollWidth<=document.querySelector('#researchChat').clientWidth+1))
 console.log(width,'passed')
 }
 }finally{await b.close()}
})()
