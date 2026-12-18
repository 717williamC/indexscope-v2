const {chromium}=require('playwright'),assert=require('node:assert/strict')
;(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
 try{
 for(const width of [390,1440,768]){
 const p=await b.newPage({viewport:{width,height:840},hasTouch:true})
 p.setDefaultTimeout(3000)
 const errors=[]
 p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
 await p.route('**/*',r=>{
 const file=new URL(r.request().url()).pathname.split('/').pop()||'index.html'
 if(!['index.html','app.js','styles.css','favicon.png'].includes(file))return r.abort()
 return r.fulfill({path:require('path').join(__dirname,'..',file)})
 })
 await p.goto('https://717williamc.github.io/indexscope-v2/#company/MU')
 console.log(width,await p.innerText('#priceQuote'))
 await p.locator('#priceCard').screenshot({path:'/tmp/chart'+width+'.png'})
 const plot=p.locator('#priceCanvas svg')
 assert.equal(await plot.getAttribute('aria-valuemax'),'62')
 await plot.tap({position:{x:8,y:40}})
 assert(+await plot.getAttribute('aria-valuenow')<3)
 await plot.press('Home')
 assert.match(await p.innerText('#priceQuote'),/0.00%/)
 for(const k of ['1M','6M','YTD','1Y','2Y','3Y','3M']){
 await p.locator('#priceWindows').getByText(k,{exact:true}).click()
 assert.equal(await plot.count(),1)
 }
 await p.click('#studies');await p.check('#studyMenu input[value=sma50]')
 for(const k of ['v','rsi','macd'])await p.selectOption('#studyChoice',k)
 assert.match(await p.innerText('#priceQuote'),/signal/)
 await p.click('#overlay');await p.selectOption('#chartPeer','AMD')
 assert.match(await p.innerText('#priceQuote'),/AMD/)
 await p.selectOption('#chartPeer','SPY')
 assert.match(await p.innerText('#priceQuote'),/SPY/)
 await p.locator('#priceWindows').getByText('1Y',{exact:true}).click()
 assert.match(await p.innerText('#priceSource'),/SPY unavailable/)
 await p.locator('#priceWindows').getByText('3M',{exact:true}).click()
 await p.selectOption('#scheme select','dark')
 await p.click('#zoom')
 await p.waitForSelector('#priceZoom[open]')
 await p.keyboard.press('Escape')
 await p.waitForSelector('#priceCard > .pricePane')
 assert(await p.evaluate(()=>document.querySelector('#priceCard').scrollWidth<=document.querySelector('#priceCard').clientWidth+1))
 await p.evaluate(()=>location.hash='company/VYLR')
 await p.waitForSelector('#priceQuote:has-text("VYLR")')
 await p.locator('#priceWindows').getByText('1Y',{exact:true}).click()
 assert.match(await p.innerText('#priceCanvas'),/Insufficient/)
 await p.evaluate(()=>location.hash='compare/MU/AMD')
 await p.waitForSelector('#dailyPlot svg')
 assert.deepEqual(errors,[])
 console.log(width,'passed')
 }
 }finally{await b.close()}
})()
